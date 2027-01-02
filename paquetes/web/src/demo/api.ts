import {
  aplicarCambio,
  type ContenidoDiagrama,
  cambioDiagrama,
  cambioVersion,
  contenidoInicial,
  crearMiniatura,
  type Diagrama,
  datosDiagrama,
  datosProyecto,
  diferencia,
  type EstadoSesion,
  envioCambio,
  estaVacio,
  esVacio,
  type FotoBase,
  fotoBase,
  type Motor,
  type Proyecto,
  type PuestaAlDia,
  type ResumenProyecto,
  type ResumenVersion,
  seJuntaCon,
  tr,
} from '@esquemia/nucleo';
import { ErrorPeticion, type Metodo } from '../api.ts';
import {
  borrarDiagrama,
  enTransaccion,
  type FilaDiagrama,
  type FilaProyecto,
  type Operaciones,
  usarEjemplo,
} from './base.ts';
import { CAMBIO, empezarMarca } from './copia.ts';
import { CUENTAS } from './cuentas.ts';
import { estaEnCuenta, recogerLlevados } from './llevar.ts';

/** Versiones sin nombre que se conservan de cada diagrama. */
const VERSIONES = 50;

const SESION: EstadoSesion = {
  usuario: {
    id: 1,
    nombre: '',
    correo: '',
    esAdministrador: false,
    conectaBases: false,
    conContrasena: false,
    enDirectorio: false,
  },
  registroAbierto: false,
  hayCuentas: true,
  hayServidorCorreo: false,
  hayDirectorio: false,
  porPreparar: false,
  motoresDePrueba: [],
  sinLugar: false,
  conexiones: false,
  turnstile: null,
  sinCuenta: null,
  privacidad: null,
};

interface Esquema<T> {
  safeParse(
    x: unknown,
  ):
    | { success: true; data: T }
    | { success: false; error: { issues: { message: string; path: PropertyKey[] }[] } };
}

function leer<T>(esquema: Esquema<T>, datos: unknown): T {
  const r = esquema.safeParse(datos ?? {});
  if (r.success) return r.data;
  const [problema] = r.error.issues;
  throw new ErrorPeticion(
    400,
    problema?.message ?? tr('Datos no válidos.'),
    problema?.path.join('.'),
  );
}

function existe<T>(fila: T | undefined): T {
  if (!fila) throw new ErrorPeticion(404, tr('No encontrado.'));
  return fila;
}

const ahora = () => new Date().toISOString();
const recientes = <T extends { id: number; fecha: string }>(filas: T[]) =>
  filas.sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id);

/** Lo que solo tiene sentido entre cuentas. */
const PROPIO = { rol: 'dueno', dueno: '', miembros: 0 } as const;

const resumen = ({ id, nombre, descripcion, fecha }: FilaProyecto) => ({
  id,
  nombre,
  descripcion,
  fechaModificacion: fecha,
  // Sin servidor no hay conexiones.
  bases: [],
  propuestas: { abiertas: 0, teTocan: 0 },
  ...PROPIO,
});

async function tocar(op: Operaciones, proyecto: number, fecha: string) {
  await op.guardar('proyecto', { ...existe(await op.leer('proyecto', proyecto)), fecha });
}

async function crearDiagrama(
  op: Operaciones,
  datos: Pick<FilaDiagrama, 'proyecto' | 'nombre' | 'motor'> & {
    plantilla: string;
    contenido?: ContenidoDiagrama | undefined;
  },
) {
  const { proyecto, nombre, motor } = datos;
  const contenido = contenidoInicial(datos);
  const fecha = ahora();
  const diagrama = await op.crear('diagrama', {
    proyecto,
    nombre,
    motor,
    fecha,
    revision: 0,
    contenido,
  });
  if (!esVacio(contenido)) {
    await op.crear('version', { diagrama, nombre: null, inicio: fecha, fecha, contenido });
  }
  return diagrama;
}

/** En la primera visita ya hay algo que abrir: la misma tienda en cada motor. */
async function crearEjemplo(op: Operaciones) {
  const proyecto = await op.crear('proyecto', {
    nombre: tr('Proyecto de ejemplo'),
    descripcion: tr('La misma tienda en cada motor. Cámbiala o bórrala sin miedo.'),
    fecha: ahora(),
  });
  // El último que se crea queda primero.
  const tiendas: [Motor, string, string][] = [
    ['mongodb', 'mongo-tienda', tr('Tienda en MongoDB')],
    ['sqlite', 'sqlite-tienda', tr('Tienda en SQLite')],
    ['oracle', 'oracle-tienda', tr('Tienda en Oracle')],
    ['sqlserver', 'sqlserver-tienda', tr('Tienda en SQL Server')],
    ['postgresql', 'postgres-tienda', tr('Tienda en PostgreSQL')],
    ['mariadb', 'mariadb-tienda', tr('Tienda en MariaDB')],
    ['mysql', 'tienda', tr('Tienda en MySQL')],
  ];
  for (const [motor, plantilla, nombre] of tiendas) {
    await crearDiagrama(op, { proyecto, nombre, motor, plantilla });
  }
  empezarMarca();
}

usarEjemplo(crearEjemplo);

/** Igual que en el servidor, la última versión siempre es la actual. */
async function anotarVersion(
  op: Operaciones,
  diagrama: number,
  contenido: ContenidoDiagrama,
  fecha: string,
  aparte: boolean,
) {
  const versiones = await op.de('version', diagrama);
  const ultima = versiones.at(-1);
  if (ultima && !aparte && seJuntaCon(ultima, contenido, fecha)) {
    await op.guardar('version', { ...ultima, contenido, fecha });
    return;
  }
  await op.crear('version', { diagrama, nombre: null, inicio: fecha, fecha, contenido });
  const sobran = versiones.filter((v) => v.nombre === null).slice(0, 1 - VERSIONES);
  for (const v of sobran) await op.borrar('version', v.id);
}

type Accion = (op: Operaciones, ids: number[], datos: unknown) => Promise<unknown>;

const RUTAS: Record<string, Accion> = {
  'GET /proyectos': async (op): Promise<ResumenProyecto[]> => {
    const proyectos = recientes(await op.todas('proyecto'));
    const diagramas = Map.groupBy(recientes(await op.todas('diagrama')), (d) => d.proyecto);
    return proyectos.map((p) => ({
      ...resumen(p),
      ...(CUENTAS && p.enCuenta && estaEnCuenta(p) && { enCuenta: { id: p.enCuenta.id } }),
      diagramas: (diagramas.get(p.id) ?? []).map(({ id, nombre, motor }) => ({
        id,
        nombre,
        motor,
      })),
    }));
  },

  'POST /proyectos': async (op, _ids, datos) => ({
    id: await op.crear('proyecto', { ...leer(datosProyecto, datos), fecha: ahora() }),
  }),

  'GET /proyectos/:id': async (op, [id = 0]): Promise<Proyecto> => {
    const proyecto = existe(await op.leer('proyecto', id));
    return {
      ...resumen(proyecto),
      diagramas: recientes(await op.de('diagrama', id)).map((d) => ({
        id: d.id,
        nombre: d.nombre,
        motor: d.motor,
        fechaModificacion: d.fecha,
        tablas: d.contenido.tablas.length,
        miniatura: crearMiniatura(d.contenido),
        aviso: null,
        protegido: false,
      })),
    };
  },

  'PUT /proyectos/:id': async (op, [id = 0], datos) => {
    const proyecto = existe(await op.leer('proyecto', id));
    await op.guardar('proyecto', { ...proyecto, ...leer(datosProyecto, datos), fecha: ahora() });
  },

  'DELETE /proyectos/:id': async (op, [id = 0]) => {
    existe(await op.leer('proyecto', id));
    for (const d of await op.de('diagrama', id)) await borrarDiagrama(op, d.id);
    await op.borrar('proyecto', id);
  },

  'POST /proyectos/:id/diagramas': async (op, [proyecto = 0], datos) => {
    existe(await op.leer('proyecto', proyecto));
    const id = await crearDiagrama(op, { proyecto, ...leer(datosDiagrama, datos) });
    await tocar(op, proyecto, ahora());
    return { id };
  },

  'GET /diagramas/:id': async (op, [id = 0]): Promise<Diagrama> => {
    const { nombre, motor, revision, contenido, ...d } = existe(await op.leer('diagrama', id));
    const proyecto = existe(await op.leer('proyecto', d.proyecto));
    return {
      id,
      nombre,
      motor,
      proyecto: { id: proyecto.id, nombre: proyecto.nombre },
      rol: PROPIO.rol,
      revision,
      contenido,
      protegido: false,
      deBase: false,
      miPropuesta: null,
      propuesta: null,
    };
  },

  'PUT /diagramas/:id': async (op, [id = 0], datos) => {
    const diagrama = existe(await op.leer('diagrama', id));
    const fecha = ahora();
    await op.guardar('diagrama', { ...diagrama, ...leer(cambioDiagrama, datos), fecha });
    await tocar(op, diagrama.proyecto, fecha);
  },

  'DELETE /diagramas/:id': async (op, [id = 0]) => {
    const { proyecto } = existe(await op.leer('diagrama', id));
    await borrarDiagrama(op, id);
    await tocar(op, proyecto, ahora());
  },

  'GET /diagramas/:id/cambios': async (op, [id = 0]): Promise<PuestaAlDia> => {
    const { revision, contenido } = existe(await op.leer('diagrama', id));
    return { revision, contenido };
  },

  'POST /diagramas/:id/cambios': async (op, [id = 0], datos): Promise<PuestaAlDia> => {
    const diagrama = existe(await op.leer('diagrama', id));
    const { desde, envio, parche, aparte } = leer(envioCambio, datos);
    const aplicado = aplicarCambio(diagrama.contenido, parche);
    if ('motivo' in aplicado) throw new ErrorPeticion(422, aplicado.motivo);
    const { contenido } = aplicado;
    const cambio = diferencia(diagrama.contenido, contenido);
    if (estaVacio(cambio)) return { revision: diagrama.revision, contenido: diagrama.contenido };
    const fecha = ahora();
    const revision = diagrama.revision + 1;
    await op.guardar('diagrama', { ...diagrama, contenido, revision, fecha });
    await anotarVersion(op, id, contenido, fecha, aparte);
    await tocar(op, diagrama.proyecto, fecha);
    return desde === diagrama.revision
      ? { cambios: [{ revision, envio, parche: cambio }] }
      : { revision, contenido };
  },

  'GET /diagramas/:id/foto': async (op, [id = 0]): Promise<{ foto: FotoBase | null }> => {
    existe(await op.leer('diagrama', id));
    return { foto: (await op.leer('foto', id))?.foto ?? null };
  },

  'PUT /diagramas/:id/foto': async (op, [id = 0], datos) => {
    existe(await op.leer('diagrama', id));
    await op.guardar('foto', { id, foto: leer(fotoBase, datos) });
  },

  'DELETE /diagramas/:id/foto': async (op, [id = 0]) => {
    existe(await op.leer('diagrama', id));
    await op.borrar('foto', id);
  },

  'GET /diagramas/:id/versiones': async (op, [id = 0]): Promise<ResumenVersion[]> => {
    existe(await op.leer('diagrama', id));
    return (await op.de('version', id)).reverse().map((v) => ({
      id: v.id,
      nombre: v.nombre ?? '',
      fecha: v.fecha,
      tablas: v.contenido.tablas.length,
    }));
  },

  'GET /diagramas/:id/versiones/:id': async (op, [, version = 0]) =>
    existe(await op.leer('version', version)).contenido,

  'PUT /diagramas/:id/versiones/:id': async (op, [, id = 0], datos) => {
    const version = existe(await op.leer('version', id));
    await op.guardar('version', { ...version, nombre: leer(cambioVersion, datos).nombre || null });
  },
};

/** Contesta lo mismo que el servidor, con lo guardado en este navegador. */
export async function responder(metodo: Metodo, ruta: string, datos?: unknown): Promise<unknown> {
  if (ruta === '/sesion') return SESION;
  const [camino = ''] = ruta.split('?');
  const ids: number[] = [];
  const patron = camino.replace(/\/([^/]+)/g, (parte, texto: string) => {
    if (!/^\d+$/.test(texto)) return parte;
    ids.push(Number(texto));
    return '/:id';
  });
  const accion = existe(RUTAS[`${metodo} ${patron}`]);
  await recogerLlevados();
  const resultado = await enTransaccion(
    metodo === 'GET' ? 'readonly' : 'readwrite',
    crearEjemplo,
    (op) => accion(op, ids, datos),
  );
  if (metodo !== 'GET') dispatchEvent(new Event(CAMBIO));
  return resultado;
}
