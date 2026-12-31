import {
  type ContenidoDiagrama,
  contar,
  type FotoBase,
  fotoDe,
  type Lectura,
  type Revision,
  tr,
} from '@esquemia/nucleo';
import type { Transaction } from 'kysely';
import type { Base, Tablas } from './base.ts';
import type { Cupos } from './cupos.ts';
import { ErrorApi, noEncontrado } from './errores.ts';
import type { FilaConexion, Lecturas } from './lecturas.ts';
import { DIA } from './seguridad.ts';

/** SQLite admite bastantes más, pero así una consulta nunca crece sin medida. */
const DE_A = 500;

/** La próxima vez a la misma hora, saltándose los días en que Esquemia estuvo apagado. */
export const siguiente = (tocaba: string, ahora: number) => {
  const antes = Date.parse(tocaba);
  const dias = Math.max(1, Math.floor((ahora - antes) / DIA) + 1);
  return new Date(antes + dias * DIA).toISOString();
};

const tieneTablas = (lectura: Lectura) =>
  'script' in lectura
    ? /\bCREATE\s+TABLE\b/i.test(lectura.script)
    : 'colecciones' in lectura && lectura.colecciones.length > 0;

/** Recuerda de qué base salió cada diagrama, y compara los dos cada día donde alguien lo pidió. */
export class Revisor {
  readonly #base: Base;
  readonly #lecturas: Pick<Lecturas, 'abrir' | 'leer'>;
  readonly #cupos: Cupos;
  #enMarcha: Promise<void> | null = null;
  #cortar: () => void = () => {};
  #detenido = false;

  constructor(base: Base, lecturas: Pick<Lecturas, 'abrir' | 'leer'>, cupos: Cupos) {
    this.#base = base;
    this.#lecturas = lecturas;
    this.#cupos = cupos;
  }

  conexionDe(diagrama: number): Promise<FilaConexion | undefined> {
    return this.#base
      .selectFrom('revision_base')
      .innerJoin('conexion', 'conexion.id', 'revision_base.conexion_id')
      .selectAll('conexion')
      .where('diagrama_id', '=', diagrama)
      .executeTakeFirst();
  }

  /** Si, aun sin la última lectura, se sabe que el diagrama viene de una base. */
  async sigueDeBase(diagrama: number) {
    const fila = await this.#base
      .selectFrom('revision_base')
      .select('diagrama_id')
      .where('diagrama_id', '=', diagrama)
      .executeTakeFirst();
    return !!fila;
  }

  async foto(diagrama: number): Promise<FotoBase | null> {
    const fila = await this.#base
      .selectFrom('revision_base')
      .select('foto')
      .where('diagrama_id', '=', diagrama)
      .executeTakeFirst();
    return fila?.foto ? JSON.parse(fila.foto) : null;
  }

  /** Alguien comparó esta foto con el diagrama: desde aquí se cuentan los cambios. */
  async anotarVista(diagrama: number, foto: FotoBase, conexion: number | null) {
    const contenido = JSON.stringify(foto);
    const nueva = { foto: contenido, fecha: foto.fecha, revision_diagrama: null };
    await this.#conCupo(diagrama, async (tx) => {
      await tx
        .insertInto('foto_base')
        .values({ diagrama_id: diagrama, contenido })
        .onConflict((o) => o.column('diagrama_id').doUpdateSet({ contenido }))
        .execute();
      if (conexion === null) {
        // Vino de un script: la conexión que ya tuviera sigue siendo la suya.
        await tx
          .updateTable('revision_base')
          .set(nueva)
          .where('diagrama_id', '=', diagrama)
          .execute();
        return;
      }
      const cambio = { ...nueva, conexion_id: conexion, fallo: null, fecha_fallo: null };
      await tx
        .insertInto('revision_base')
        .values({ diagrama_id: diagrama, ...cambio })
        .onConflict((o) => o.column('diagrama_id').doUpdateSet(cambio))
        .execute();
    });
  }

  /** Olvida cómo era la base, no de qué conexión salió. */
  async olvidar(diagrama: number) {
    await this.#base.transaction().execute(async (tx) => {
      await tx.deleteFrom('foto_base').where('diagrama_id', '=', diagrama).execute();
      await tx
        .updateTable('revision_base')
        .set({ foto: null, fecha: null, en_base: 0, pendientes: 0, pendientes_desde: null })
        .where('diagrama_id', '=', diagrama)
        .execute();
    });
  }

  async cadaDia(diagrama: number, diaria: boolean) {
    await this.#base
      .updateTable('revision_base')
      .set({
        diaria: Number(diaria),
        // La hora en que se activa es la suya: así no se leen todas juntas.
        proxima: diaria ? new Date(Date.now() + DIA).toISOString() : null,
        ...(!diaria && { fallo: null, fecha_fallo: null }),
      })
      .where('diagrama_id', '=', diagrama)
      .execute();
  }

  /** Guarda lo que se acaba de leer de la base, si el diagrama todavía sale de esa conexión. */
  async anotarLectura(diagrama: number, c: FilaConexion, lectura: Lectura) {
    const d = await this.#base
      .selectFrom('diagrama')
      .leftJoin('foto_base', 'foto_base.diagrama_id', 'diagrama.id')
      .select(['diagrama.motor', 'diagrama.contenido', 'foto_base.contenido as anterior'])
      .where('diagrama.id', '=', diagrama)
      .executeTakeFirst();
    if (!d) return;
    const contenido: ContenidoDiagrama = JSON.parse(d.contenido);
    const anterior: FotoBase | null = d.anterior ? JSON.parse(d.anterior) : null;
    let foto: FotoBase;
    try {
      foto = fotoDe(d.motor, lectura, c.nombre, contenido, anterior);
    } catch (error) {
      throw new ErrorApi(422, (error as Error).message);
    }
    // Si pasa de lo que admite un diagrama no se trae nada: eso no es una base que quedó vacía.
    const [aviso] = foto.avisos;
    if (aviso && !foto.contenido.tablas.length && tieneTablas(lectura)) {
      throw new ErrorApi(422, aviso.mensaje);
    }
    const { enBase, pendientes } = contar(d.motor, foto, contenido, anterior);
    if (!enBase && !pendientes) {
      // Son iguales: lo que cambie después se cuenta desde aquí, no desde la última comparación.
      return this.#siSigue(diagrama, c.id, () => this.anotarVista(diagrama, foto, c.id));
    }
    await this.#conCupo(diagrama, async (tx) => {
      await tx
        .updateTable('revision_base')
        .set({
          foto: JSON.stringify(foto),
          fecha: foto.fecha,
          fallo: null,
          fecha_fallo: null,
          revision_diagrama: null,
        })
        .where('diagrama_id', '=', diagrama)
        .where('conexion_id', '=', c.id)
        .execute();
    });
  }

  #conCupo(diagrama: number, cambiar: (tx: Transaction<Tablas>) => Promise<void>) {
    return this.#base.transaction().execute(async (tx) => {
      const d = await tx
        .selectFrom('diagrama')
        .select('proyecto_id')
        .where('id', '=', diagrama)
        .executeTakeFirst();
      if (!d) throw noEncontrado();
      await this.#cupos.cuidar(tx, d.proyecto_id, () => cambiar(tx));
    });
  }

  async #siSigue(diagrama: number, conexion: number, hacer: () => Promise<void>) {
    if ((await this.conexionDe(diagrama))?.id === conexion) await hacer();
  }

  /** Lo que se sabe de cada diagrama que salió de una base. Cuenta otra vez los que cambiaron. */
  async ver(diagramas: number[]): Promise<Map<number, Revision>> {
    const vistas = new Map<number, Revision>();
    for (let i = 0; i < diagramas.length; i += DE_A) {
      const grupo = diagramas.slice(i, i + DE_A);
      const filas = await this.#base
        .selectFrom('revision_base as r')
        .innerJoin('diagrama', 'diagrama.id', 'r.diagrama_id')
        .select(['diagrama.id', 'diagrama.revision'])
        .select(['r.conexion_id', 'r.diaria', 'r.fecha', 'r.fallo', 'r.fecha_fallo'])
        .select(['r.en_base', 'r.pendientes', 'r.pendientes_desde', 'r.revision_diagrama'])
        .where('r.diagrama_id', 'in', grupo)
        .execute();
      const suyas = filas.flatMap((f) => f.conexion_id ?? []);
      const conexiones = suyas.length
        ? await this.#base.selectFrom('conexion').selectAll().where('id', 'in', suyas).execute()
        : [];
      const porId = new Map(
        conexiones.map((c) => [
          c.id,
          { id: c.id, nombre: c.nombre, guardada: this.#lecturas.abrir(c) !== null },
        ]),
      );
      for (const f of filas) {
        const alDia = !f.fecha || f.revision_diagrama === f.revision;
        const cuenta = alDia
          ? { enBase: f.en_base, pendientes: f.pendientes, pendientesDesde: f.pendientes_desde }
          : await this.#contar(f.id);
        vistas.set(f.id, {
          ...cuenta,
          conexion: porId.get(f.conexion_id ?? 0) ?? null,
          diaria: !!f.diaria,
          fecha: f.fecha,
          fallo: f.fallo && f.fecha_fallo ? { fecha: f.fecha_fallo, motivo: f.fallo } : null,
        });
      }
    }
    return vistas;
  }

  async #contar(diagrama: number) {
    const f = await this.#base
      .selectFrom('revision_base as r')
      .innerJoin('diagrama as d', 'd.id', 'r.diagrama_id')
      .leftJoin('foto_base', 'foto_base.diagrama_id', 'd.id')
      .select(['d.motor', 'd.contenido', 'd.revision', 'd.fecha_modificacion'])
      .select(['r.foto', 'r.fecha', 'r.pendientes_desde', 'foto_base.contenido as anterior'])
      .where('r.diagrama_id', '=', diagrama)
      .executeTakeFirst();
    if (!f?.foto) return { enBase: 0, pendientes: 0, pendientesDesde: null };
    let { enBase, pendientes } = { enBase: 0, pendientes: 0 };
    try {
      ({ enBase, pendientes } = contar(
        f.motor,
        JSON.parse(f.foto),
        JSON.parse(f.contenido),
        f.anterior ? JSON.parse(f.anterior) : null,
      ));
    } catch {
      // La foto la envía el navegador: una sin sentido no puede dejar sin abrir el proyecto entero.
    }
    const pendientesDesde = pendientes ? (f.pendientes_desde ?? f.fecha_modificacion) : null;
    await this.#base
      .updateTable('revision_base')
      .set({
        en_base: enBase,
        pendientes,
        pendientes_desde: pendientesDesde,
        revision_diagrama: f.revision,
      })
      .where('diagrama_id', '=', diagrama)
      // Si mientras tanto se leyó otra vez, esta cuenta ya no vale.
      .where('fecha', '=', f.fecha)
      .execute();
    return { enBase, pendientes, pendientesDesde };
  }

  /** Revisa las que ya tocan, una detrás de otra. Si la vuelta anterior sigue, no empieza otra. */
  async revisarPendientes(ahora = Date.now) {
    if (this.#enMarcha || this.#detenido) return;
    this.#enMarcha = this.#vuelta(ahora);
    try {
      await this.#enMarcha;
    } finally {
      this.#enMarcha = null;
    }
  }

  async #vuelta(ahora: () => number) {
    while (!this.#detenido) {
      const toca = await this.#base
        .selectFrom('revision_base')
        .select(['diagrama_id', 'proxima'])
        .where('diaria', '=', 1)
        .where('proxima', '<=', new Date(ahora()).toISOString())
        .orderBy('proxima')
        .limit(1)
        .executeTakeFirst();
      if (!toca?.proxima) return;
      // Antes de leer: si algo se cae a la mitad, no se repite hasta mañana.
      await this.#base
        .updateTable('revision_base')
        .set({ proxima: siguiente(toca.proxima, ahora()) })
        .where('diagrama_id', '=', toca.diagrama_id)
        .execute();
      await this.#revisar(toca.diagrama_id);
    }
  }

  async #revisar(diagrama: number) {
    const c = await this.conexionDe(diagrama);
    const contrasena = c ? this.#lecturas.abrir(c) : null;
    // Sin conexión o sin contraseña no se intenta, y el diagrama lo dice.
    if (!c || contrasena === null) return;
    try {
      const lectura = await this.#lecturas.leer(c, contrasena, (cortar) => {
        this.#cortar = cortar;
        // Pudo apagarse mientras se buscaba el servidor.
        if (this.#detenido) cortar();
      });
      await this.anotarLectura(diagrama, c, lectura);
    } catch (error) {
      if (this.#detenido) return;
      await this.#base
        .updateTable('revision_base')
        .set({
          fallo:
            error instanceof ErrorApi
              ? error.message
              : tr('Algo falló en el servidor. Vuelve a intentarlo.'),
          fecha_fallo: new Date().toISOString(),
        })
        .where('diagrama_id', '=', diagrama)
        .where('conexion_id', '=', c.id)
        .execute();
      // Lo que nadie esperaba queda además en el registro.
      if (!(error instanceof ErrorApi)) throw error;
    }
  }

  /** Al apagar no se deja una lectura a medias. */
  async detener() {
    this.#detenido = true;
    this.#cortar();
    await this.#enMarcha?.catch(() => {});
  }
}
