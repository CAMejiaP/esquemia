import {
  type CambioDiagrama,
  type ContenidoDiagrama,
  diferencia,
  estaVacio,
  VERSION_FORMATO,
} from '@esquemia/nucleo';
import type { Transaction } from 'kysely';
import { marcarModificado } from './acceso.ts';
import type { Base, Tablas } from './base.ts';
import type { Cupos } from './cupos.ts';
import { noEncontrado } from './errores.ts';
import { Salas } from './salas.ts';
import { anotarVersion } from './versiones.ts';

export interface Guardado {
  revision: number;
  contenido: ContenidoDiagrama;
}

interface Opciones {
  envio: string;
  /** Conserva en el historial lo que había, aunque sea de hace un momento. */
  aparte: boolean;
  /** Le pone nombre a la versión que queda en el historial. */
  nombre?: string;
  /** Lo que se guarda en la misma transacción: o queda todo, o nada. */
  ademas?: (tx: Transaction<Tablas>, ahora: string) => Promise<void>;
}

/** El contenido de los diagramas: todo lo que lo cambia pasa por aquí, y así los demás lo ven. */
export class Documentos {
  readonly salas = new Salas();
  readonly #base: Base;
  readonly #cupos: Cupos;

  constructor(base: Base, cupos: Cupos) {
    this.#base = base;
    this.#cupos = cupos;
  }

  async leer(id: number): Promise<Guardado> {
    const fila = await this.#base
      .selectFrom('diagrama')
      .select(['revision', 'contenido'])
      .where('id', '=', id)
      .executeTakeFirst();
    if (!fila) throw noEncontrado();
    const { revision } = fila;
    const contenido: ContenidoDiagrama =
      this.salas.contenido(id, revision) ?? JSON.parse(fila.contenido);
    return { revision, contenido };
  }

  /** Dentro del turno del diagrama, y con lo que se leyó en ese turno. Nulo si no cambia nada. */
  async guardar(
    id: number,
    proyecto: number,
    antes: Guardado,
    contenido: ContenidoDiagrama,
    { envio, aparte, nombre, ademas }: Opciones,
  ): Promise<CambioDiagrama | null> {
    const cambio = {
      revision: antes.revision + 1,
      envio,
      // Lo que de verdad cambió: con esto todos llegan exactamente a lo guardado.
      parche: diferencia(antes.contenido, contenido),
    };
    if (estaVacio(cambio.parche)) return null;
    const ahora = new Date().toISOString();
    const texto = JSON.stringify(contenido);
    const escribir = async (tx: Transaction<Tablas>) => {
      await tx
        .updateTable('diagrama')
        .set({
          contenido: texto,
          version_formato: VERSION_FORMATO,
          revision: cambio.revision,
          fecha_modificacion: ahora,
        })
        .where('id', '=', id)
        .execute();
      await anotarVersion(tx, id, contenido, ahora, aparte, nombre);
      await marcarModificado(tx, proyecto, ahora);
      await ademas?.(tx, ahora);
    };
    await this.#base
      .transaction()
      .execute((tx) => this.#cupos.cuidar(tx, proyecto, () => escribir(tx)));
    this.salas.anotar(id, cambio, contenido, texto.length);
    return cambio;
  }
}
