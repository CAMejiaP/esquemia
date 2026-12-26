import {
  type ContenidoDiagrama,
  contenidoDiagrama,
  diferencias,
  type EnPropuesta,
  type FotoBase,
  type Motor,
  mismaEstructura,
  tr,
  VERSION_FORMATO,
} from '@esquemia/nucleo';
import { aLaVista, exigirDiagrama } from './acceso.ts';
import type { Base } from './base.ts';
import type { Documentos } from './documentos.ts';
import { ErrorApi } from './errores.ts';
import { anotarVersion } from './versiones.ts';

const ABIERTAS = ['borrador', 'revision', 'cambios'] as const;
/** De cada persona en un diagrama: las que otra todavía no envía no se ven, y no deben estorbar. */
const MAXIMO_ABIERTAS = 50;

export const SIN_PROPUESTAS = { abiertas: 0, teTocan: 0 };

/** Las propuestas abiertas de cada proyecto al que llega una cuenta, y cuántas la esperan. */
export async function contarPropuestas(base: Base, usuarioId: number, proyecto?: number) {
  const filas = await base
    .selectFrom('propuesta')
    .innerJoin('diagrama', 'diagrama.id', 'propuesta.diagrama_id')
    .innerJoin('proyecto', 'proyecto.id', 'diagrama.proyecto_id')
    .leftJoin('miembro', (j) =>
      j.onRef('miembro.proyecto_id', '=', 'proyecto.id').on('miembro.usuario_id', '=', usuarioId),
    )
    .leftJoin('propuesta_revisor as r', (j) =>
      j.onRef('r.propuesta_id', '=', 'propuesta.diagrama_id').on('r.usuario_id', '=', usuarioId),
    )
    .select(['proyecto.id', 'proyecto.usuario_id as dueno', 'miembro.rol', 'miembro.aprueba'])
    .select(['propuesta.estado', 'propuesta.autor_id', 'r.usuario_id as revisor'])
    .where('propuesta.estado', 'in', ABIERTAS)
    .where(aLaVista(usuarioId))
    .where((e) =>
      e.or([e('proyecto.usuario_id', '=', usuarioId), e('miembro.usuario_id', 'is not', null)]),
    )
    .$if(proyecto !== undefined, (q) => q.where('proyecto.id', '=', proyecto as number))
    .execute();
  const cuentas = new Map<number, { abiertas: number; teTocan: number }>();
  for (const f of filas) {
    const cuenta = cuentas.get(f.id) ?? { ...SIN_PROPUESTAS };
    cuenta.abiertas += 1;
    const aprueba = f.dueno === usuarioId || (f.rol === 'editor' && !!f.aprueba);
    if (leToca(f, usuarioId, aprueba && f.revisor !== null, f.rol !== 'lector')) {
      cuenta.teTocan += 1;
    }
    cuentas.set(f.id, cuenta);
  }
  return cuentas;
}

/** Comprueba lo que se va a guardar en un diagrama de ese motor. */
export function comprobar(motor: Motor, c: ContenidoDiagrama): ContenidoDiagrama {
  const leido = contenidoDiagrama.safeParse(c);
  if (!leido.success) {
    throw new ErrorApi(
      422,
      leido.error.issues[0]?.message ?? tr('Ese cambio no se puede aplicar.'),
    );
  }
  if (leido.data.motor && leido.data.motor !== motor) {
    throw new ErrorApi(422, tr('El motor de un diagrama no se puede cambiar.'));
  }
  return leido.data;
}

/** Lo que trae una propuesta que empieza ya hecha, por MCP. */
interface PorMcp {
  clave: string;
  titulo: string;
  motivo: string;
  cambiar: (c: ContenidoDiagrama) => ContenidoDiagrama;
}

/** Copia un diagrama para proponer cambios en él. Va en el turno del diagrama. */
export async function empezarPropuesta(
  base: Base,
  documentos: Documentos,
  d: { id: number; proyecto_id: number; nombre: string; motor: Motor },
  usuarioId: number,
  mcp?: PorMcp,
): Promise<number> {
  const { cuantas } = await base
    .selectFrom('propuesta')
    .innerJoin('diagrama', 'diagrama.id', 'propuesta.diagrama_id')
    .select((e) => e.fn.countAll<number>().as('cuantas'))
    .where('diagrama.propuesta_de', '=', d.id)
    .where('propuesta.autor_id', '=', usuarioId)
    .where('propuesta.estado', 'in', ABIERTAS)
    .executeTakeFirstOrThrow();
  if (cuantas >= MAXIMO_ABIERTAS) {
    throw new ErrorApi(
      409,
      tr('Ya tienes demasiadas propuestas abiertas en este diagrama. Cierra alguna.'),
    );
  }
  const { contenido: partida } = await documentos.leer(d.id);
  const contenido = mcp ? mcp.cambiar(partida) : partida;
  const ahora = new Date().toISOString();
  return base.transaction().execute(async (tx) => {
    const { id } = await tx
      .insertInto('diagrama')
      .values({
        proyecto_id: d.proyecto_id,
        nombre: d.nombre,
        motor: d.motor,
        contenido: JSON.stringify(contenido),
        version_formato: VERSION_FORMATO,
        fecha_modificacion: ahora,
        propuesta_de: d.id,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await tx
      .insertInto('propuesta')
      .values({
        diagrama_id: id,
        autor_id: usuarioId,
        partida: JSON.stringify(partida),
        fecha_modificacion: ahora,
        ...(mcp && { titulo: mcp.titulo, motivo: mcp.motivo, clave_mcp: mcp.clave }),
      })
      .execute();
    await anotarVersion(tx, id, partida, ahora);
    if (mcp) await anotarVersion(tx, id, contenido, ahora, true);
    return id;
  });
}

/**
 * La propuesta que una cuenta tiene abierta sobre un diagrama. Si son varias, la última que tocó. Las
 * que llegaron por MCP no cuentan: esa persona no las empezó, y no debe mezclar ahí lo suyo sin querer.
 */
export async function miAbierta(base: Base, diagrama: number, usuarioId: number) {
  const fila = await base
    .selectFrom('propuesta')
    .innerJoin('diagrama', 'diagrama.id', 'propuesta.diagrama_id')
    .select('propuesta.diagrama_id')
    .where('diagrama.propuesta_de', '=', diagrama)
    .where('propuesta.autor_id', '=', usuarioId)
    .where('propuesta.clave_mcp', 'is', null)
    .where('propuesta.estado', 'in', ABIERTAS)
    .orderBy('diagrama.fecha_modificacion', 'desc')
    .orderBy('diagrama.id', 'desc')
    .executeTakeFirst();
  return fila?.diagrama_id ?? null;
}

/** Lo que el editor necesita saber de la propuesta que tiene abierta. */
export async function enPropuesta(
  base: Base,
  d: Awaited<ReturnType<typeof exigirDiagrama>>,
  usuarioId: number,
): Promise<EnPropuesta> {
  const diagrama = d.propuesta_de ?? d.id;
  const p = await base
    .selectFrom('propuesta')
    .leftJoin('usuario as quien', 'quien.id', 'propuesta.aprobada_por')
    .select(['titulo', 'estado', 'partida', 'en_base', 'aprobada_por', 'quien.nombre'])
    .where('diagrama_id', '=', d.id)
    .executeTakeFirstOrThrow();
  const comun = { titulo: p.titulo, estado: p.estado, diagrama };
  if (d.rol === 'lector') {
    return {
      ...comun,
      original: null,
      aplica: false,
      revisores: [],
      corregir: null,
      aprobada:
        p.estado === 'aprobada'
          ? { nombre: p.nombre ?? '', esMia: p.aprobada_por === usuarioId, enBase: !!p.en_base }
          : null,
    };
  }
  const original = await exigirDiagrama(base, diagrama, usuarioId, 'lector');
  const { contenido: texto } = await base
    .selectFrom('diagrama')
    .select('contenido')
    .where('id', '=', diagrama)
    .executeTakeFirstOrThrow();
  const contenido: ContenidoDiagrama = JSON.parse(texto);
  const partida: ContenidoDiagrama = JSON.parse(p.partida);
  const revisores = await base
    .selectFrom('propuesta_revisor')
    .innerJoin('usuario', 'usuario.id', 'propuesta_revisor.usuario_id')
    .select('usuario.nombre')
    .where('propuesta_id', '=', d.id)
    .orderBy('usuario.nombre')
    .execute();
  const corregir =
    p.estado === 'cambios'
      ? await base
          .selectFrom('propuesta_comentario as c')
          .leftJoin('usuario', 'usuario.id', 'c.usuario_id')
          .select(['c.texto', 'usuario.nombre'])
          .where('c.propuesta_id', '=', d.id)
          .where('c.clase', '=', 'corregir')
          .orderBy('c.id', 'desc')
          .executeTakeFirst()
      : undefined;
  return {
    ...comun,
    original: {
      rol: original.rol,
      protegido: original.pideAprobacion,
      deBase: !!original.de_base,
      revision: original.revision,
      contenido,
      partida: mismaEstructura(partida, contenido) ? null : partida,
    },
    aplica: d.aprueba,
    revisores: revisores.map((r) => r.nombre),
    corregir: corregir ? { nombre: corregir.nombre ?? '', texto: corregir.texto } : null,
    aprobada: null,
  };
}

/** Le toca a quien se le pidió revisarla, o a quien la hizo si hay algo que corregir. */
export const leToca = (
  p: { estado: string; autor_id: number | null },
  usuarioId: number,
  revisa: boolean,
  edita: boolean,
) =>
  (p.estado === 'revision' && revisa) ||
  (p.estado === 'cambios' && p.autor_id === usuarioId && edita);

interface Visto {
  fecha: string;
  sinRutinas: boolean;
  /** Lo que no está igual en la base, por clase e id. */
  faltan: Set<string>;
}
export type Vistos = Map<number, Visto | null>;

/** El diagrama contra lo último que se leyó de su base. Nulo si no se ha leído. */
async function compararConBase(base: Base, diagrama: number): Promise<Visto | null> {
  const d = await base
    .selectFrom('diagrama')
    .leftJoin('foto_base', 'foto_base.diagrama_id', 'diagrama.id')
    .leftJoin('revision_base', 'revision_base.diagrama_id', 'diagrama.id')
    .select(['diagrama.motor', 'diagrama.contenido', 'foto_base.contenido as vista'])
    .select('revision_base.foto as leida')
    .where('diagrama.id', '=', diagrama)
    .executeTakeFirst();
  const fotos = [d?.vista, d?.leida].flatMap((x): FotoBase[] => (x ? [JSON.parse(x)] : []));
  const foto = fotos.sort((a, b) => a.fecha.localeCompare(b.fecha)).at(-1);
  if (!d || !foto) return null;
  try {
    const contenido: ContenidoDiagrama = JSON.parse(d.contenido);
    const faltan = diferencias(d.motor, foto, contenido).flatMap((x) => {
      if (x.clase !== 'tabla' || x.estado !== 'diagrama') return [x.id];
      // De una tabla que falta entera no se dicen sus partes, y faltan igual.
      const suya = contenido.tablas.find((t) => t.id === x.tabla);
      return [
        x.id,
        ...(suya?.campos ?? []).map((y) => `campo:${y.id}`),
        ...(suya?.indices ?? []).map((y) => `indice:${y.id}`),
        ...(suya?.restricciones ?? []).map((y) => `condicion:${y.id}`),
        ...contenido.relaciones
          .filter((r) => r.origen === x.tabla || r.destino === x.tabla)
          .map((r) => `relacion:${r.id}`),
      ];
    });
    return { fecha: foto.fecha, sinRutinas: !!foto.sinRutinas, faltan: new Set(faltan) };
  } catch {
    // La foto la envía el navegador: puede no tener sentido.
    return null;
  }
}

const faltaAlgo = (visto: Visto, elementos: string[]) => elementos.some((x) => visto.faltan.has(x));
/** Una cuenta que no ve las funciones no puede decir si ya están. */
const noSeSabe = (visto: Visto, elementos: string[]) =>
  visto.sinRutinas && elementos.some((x) => x.startsWith('objeto:'));

/** Si lo que se acaba de aprobar ya estaba en la base: se trajo de ella, y no hay nada que ejecutar. */
export async function yaEstabaEnLaBase(base: Base, diagrama: number, elementos: string[]) {
  const visto = elementos.length ? await compararConBase(base, diagrama) : null;
  return !!visto && !noSeSabe(visto, elementos) && !faltaAlgo(visto, elementos);
}

/**
 * Si lo aprobado ya está en la base real, según la última vez que se leyó. Nulo si no se sabe.
 * Una vez que llegó, se recuerda: lo que cambie después ya no es de esa propuesta.
 */
export async function llegoALaBase(
  base: Base,
  p: {
    diagrama_id: number;
    propuesta_de: number | null;
    estado: string;
    en_base: number;
    elementos: string;
    fecha_fin: string | null;
  },
  /** Lo que ya se comparó de cada diagrama, para no repetirlo con cada propuesta de una lista. */
  vistos: Vistos = new Map(),
): Promise<boolean | null> {
  if (p.estado !== 'aprobada' || !p.fecha_fin || !p.propuesta_de) return null;
  if (p.en_base) return true;
  const elementos: string[] = JSON.parse(p.elementos);
  if (!elementos.length) return null;
  let visto = vistos.get(p.propuesta_de);
  if (visto === undefined) {
    visto = await compararConBase(base, p.propuesta_de);
    vistos.set(p.propuesta_de, visto);
  }
  if (!visto) return null;
  if (visto.fecha <= p.fecha_fin) return false;
  if (noSeSabe(visto, elementos)) return null;
  if (faltaAlgo(visto, elementos)) return false;
  await base
    .updateTable('propuesta')
    .set({ en_base: 1 })
    .where('diagrama_id', '=', p.diagrama_id)
    .execute();
  return true;
}
