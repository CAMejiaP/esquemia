import { type ContenidoDiagrama, type FotoBase, type Motor, tr } from '@esquemia/nucleo';
import { ErrorPeticion } from '../api.ts';

export interface FilaProyecto {
  id: number;
  nombre: string;
  descripcion: string;
  fecha: string;
  /** Se llevó a una cuenta cuando su fecha era esa. `id` es su número allá, si se sabe. */
  enCuenta?: { id: number | null; fecha: string };
}

export interface FilaDiagrama {
  id: number;
  proyecto: number;
  nombre: string;
  motor: Motor;
  fecha: string;
  revision: number;
  contenido: ContenidoDiagrama;
}

export interface FilaVersion {
  id: number;
  diagrama: number;
  /** Nulo si se guardó sola. */
  nombre: string | null;
  /** Cuándo empezó: los guardados seguidos se juntan en una sola. */
  inicio: string;
  fecha: string;
  contenido: ContenidoDiagrama;
}

/** Lo que se leyó de una base, por el id de su diagrama. */
export interface FilaFoto {
  id: number;
  foto: FotoBase;
}

interface Filas {
  proyecto: FilaProyecto;
  diagrama: FilaDiagrama;
  version: FilaVersion;
  foto: FilaFoto;
}
type Almacen = keyof Filas;
const ALMACENES: Almacen[] = ['proyecto', 'diagrama', 'version', 'foto'];

const esperar = <T>(peticion: IDBRequest<T>) =>
  new Promise<T>((resolver, rechazar) => {
    peticion.onsuccess = () => resolver(peticion.result);
    peticion.onerror = () => rechazar(peticion.error);
  });

/** Lo que se puede hacer dentro de una transacción. Solo se espera a la base: si no, se cierra. */
export class Operaciones {
  readonly #tx: IDBTransaction;

  constructor(tx: IDBTransaction) {
    this.#tx = tx;
  }

  leer<A extends Almacen>(almacen: A, id: number): Promise<Filas[A] | undefined> {
    return esperar(this.#tx.objectStore(almacen).get(id));
  }

  todas<A extends Almacen>(almacen: A): Promise<Filas[A][]> {
    return esperar(this.#tx.objectStore(almacen).getAll());
  }

  /** Los diagramas de un proyecto o las versiones de un diagrama, por orden de creación. */
  de<A extends 'diagrama' | 'version'>(almacen: A, padre: number): Promise<Filas[A][]> {
    return esperar(this.#tx.objectStore(almacen).index('padre').getAll(padre));
  }

  async crear<A extends Almacen>(almacen: A, fila: Omit<Filas[A], 'id'>): Promise<number> {
    return Number(await esperar(this.#tx.objectStore(almacen).add(fila)));
  }

  async guardar<A extends Almacen>(almacen: A, fila: Filas[A]) {
    await esperar(this.#tx.objectStore(almacen).put(fila));
  }

  async borrar(almacen: Almacen, id: number) {
    await esperar(this.#tx.objectStore(almacen).delete(id));
  }
}

export async function borrarDiagrama(op: Operaciones, id: number) {
  for (const v of await op.de('version', id)) await op.borrar('version', v.id);
  await op.borrar('foto', id);
  await op.borrar('diagrama', id);
}

let abierta: Promise<IDBDatabase> | undefined;

/** Lo que hay en la primera visita. Lo pone `api.ts`, que sabe crearlo. */
let ejemplo: (op: Operaciones) => void = () => {};
export const usarEjemplo = (crear: typeof ejemplo) => {
  ejemplo = crear;
};

function abrir(alCrear: (op: Operaciones) => void): Promise<IDBDatabase> {
  abierta ??= (async () => {
    const peticion = indexedDB.open('esquemia-demo', 2);
    peticion.onupgradeneeded = ({ oldVersion }) => {
      const base = peticion.result;
      base.createObjectStore('foto', { keyPath: 'id' });
      if (oldVersion) return;
      const llave = { keyPath: 'id', autoIncrement: true };
      base.createObjectStore('proyecto', llave);
      base.createObjectStore('diagrama', llave).createIndex('padre', 'proyecto');
      base.createObjectStore('version', llave).createIndex('padre', 'diagrama');
      if (peticion.transaction) alCrear(new Operaciones(peticion.transaction));
    };
    const base = await esperar(peticion);
    // El navegador puede cerrarla, por ejemplo al borrar los datos del sitio.
    base.onclose = () => {
      abierta = undefined;
    };
    // Otra pestaña trae una versión más nueva de la demo: sin cerrar esta, se quedaría esperando.
    base.onversionchange = () => {
      base.close();
      abierta = undefined;
    };
    return base;
  })();
  abierta.catch(() => {
    abierta = undefined;
  });
  return abierta;
}

/** Hace un trabajo entero, o nada si algo falla. `alCrear` pone lo que hay en la primera visita. */
export async function enTransaccion<T>(
  modo: 'readonly' | 'readwrite',
  alCrear: ((op: Operaciones) => void) | undefined,
  trabajo: (op: Operaciones) => Promise<T>,
): Promise<T> {
  try {
    const tx = (await abrir(alCrear ?? ejemplo)).transaction(ALMACENES, modo);
    const fin = new Promise<void>((resolver, rechazar) => {
      tx.oncomplete = () => resolver();
      tx.onabort = () => rechazar(tx.error);
    });
    // Si el trabajo falla se avisa de ese fallo, no de que se canceló.
    fin.catch(() => {});
    let resultado: T;
    try {
      resultado = await trabajo(new Operaciones(tx));
    } catch (e) {
      try {
        tx.abort();
      } catch {
        // Ya se había cancelado sola: el motivo lo tiene ella.
        throw tx.error ?? e;
      }
      throw e;
    }
    await fin;
    return resultado;
  } catch (e) {
    if (e instanceof ErrorPeticion) throw e;
    throw new ErrorPeticion(
      0,
      (e as Error | null)?.name === 'QuotaExceededError'
        ? tr('No queda espacio en este navegador. Borra algún diagrama y vuelve a intentarlo.')
        : tr(
            'Este navegador no deja guardar datos. Si es una ventana privada, prueba en una normal.',
          ),
    );
  }
}
