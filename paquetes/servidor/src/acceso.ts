import type { RolMiembro, RolProyecto } from '@esquemia/nucleo';
import { estaAbierta, type Frase, pideAprobacion, tr } from '@esquemia/nucleo';
import { sql } from 'kysely';
import type { Base } from './base.ts';
import { ErrorApi, noEncontrado } from './errores.ts';

/** Proyectos que una cuenta puede abrir: los suyos y los que comparten con ella. */
export const alAlcance = (base: Base, usuarioId: number) =>
  base
    .selectFrom('proyecto')
    .innerJoin('usuario as dueno', 'dueno.id', 'proyecto.usuario_id')
    .leftJoin('miembro', (j) =>
      j.onRef('miembro.proyecto_id', '=', 'proyecto.id').on('miembro.usuario_id', '=', usuarioId),
    )
    .where((e) =>
      e.or([e('proyecto.usuario_id', '=', usuarioId), e('miembro.usuario_id', 'is not', null)]),
    );

/** Si una cuenta tiene proyectos, propios o compartidos con ella. */
export const tieneProyectos = async (base: Base, usuarioId: number) =>
  (await alAlcance(base, usuarioId).select('proyecto.id').limit(1).executeTakeFirst()) !==
  undefined;

/** Sin fila de miembro, solo se llega a un proyecto por ser su dueño. */
export const rolDe = (miembro: RolMiembro | null): RolProyecto => miembro ?? 'dueno';

const NIVEL: Record<RolProyecto, number> = { lector: 0, editor: 1, dueno: 2 };

const FALTA: Record<Exclude<RolProyecto, 'lector'>, Frase> = {
  editor: 'Solo puedes ver este proyecto.',
  dueno: 'Solo puede hacerlo quien es dueño del proyecto.',
};

/** Quién aprueba propuestas: el dueño, y los editores a quienes les dio ese permiso. */
export const puedeAprobar = (rol: RolProyecto, aprueba: number | null) =>
  rol === 'dueno' || (rol === 'editor' && !!aprueba);

export function exigirRol(rol: RolProyecto, minimo: RolProyecto) {
  if (minimo !== 'lector' && NIVEL[rol] < NIVEL[minimo]) {
    throw new ErrorApi(403, tr(FALTA[minimo]));
  }
}

/** Un proyecto al que no se tiene acceso responde 404, igual que uno que no existe. */
export async function exigirProyecto(
  base: Base,
  id: number,
  usuarioId: number,
  minimo: RolProyecto,
) {
  const fila = await alAlcance(base, usuarioId)
    .selectAll('proyecto')
    .select(['dueno.nombre as dueno', 'miembro.rol as rol_miembro', 'miembro.aprueba'])
    .where('proyecto.id', '=', id)
    .executeTakeFirst();
  if (!fila) throw noEncontrado();
  const rol = rolDe(fila.rol_miembro);
  exigirRol(rol, minimo);
  return { ...fila, rol, aprueba: puedeAprobar(rol, fila.aprueba) };
}

/**
 * Un borrador solo lo ve quien lo hace, hasta que lo envía. Si ya no tiene cuenta, lo ve el dueño, para
 * que pueda cerrarlo.
 */
export const aLaVista = (usuarioId: number) => sql<boolean>`(
  propuesta.estado IS NULL OR propuesta.estado <> 'borrador' OR propuesta.autor_id = ${usuarioId}
  OR (propuesta.autor_id IS NULL AND proyecto.usuario_id = ${usuarioId})
)`;

/** Si el diagrama se leyó de una base real, o se comparó con ella. */
export const vieneDeBase = sql<number>`(
  EXISTS (SELECT 1 FROM foto_base WHERE foto_base.diagrama_id = diagrama.id)
  OR EXISTS (SELECT 1 FROM revision_base WHERE revision_base.diagrama_id = diagrama.id)
)`;

/**
 * En la copia de una propuesta, el rol es el que se tiene ahí: solo la cambia quien propone, y
 * mientras siga abierta.
 */
export async function exigirDiagrama(
  base: Base,
  id: number,
  usuarioId: number,
  minimo: RolProyecto,
) {
  const fila = await alAlcance(base, usuarioId)
    .innerJoin('diagrama', 'diagrama.proyecto_id', 'proyecto.id')
    .leftJoin('propuesta', 'propuesta.diagrama_id', 'diagrama.id')
    // Sin el contenido, que puede ser grande y casi nunca hace falta.
    .select(['diagrama.id', 'diagrama.nombre', 'diagrama.motor', 'diagrama.proyecto_id'])
    .select(['diagrama.revision', 'diagrama.protegido', 'diagrama.propuesta_de'])
    .select(['propuesta.autor_id', 'propuesta.estado', 'propuesta.titulo', 'propuesta.clave_mcp'])
    .select(['proyecto.nombre as proyecto_nombre', 'miembro.rol as rol_miembro'])
    .select(['miembro.aprueba', vieneDeBase.as('de_base')])
    .where('diagrama.id', '=', id)
    .where(aLaVista(usuarioId))
    .executeTakeFirst();
  if (!fila) throw noEncontrado();
  const suyo = rolDe(fila.rol_miembro);
  const comun = {
    ...fila,
    /** El rol en el proyecto, que en una copia no es el mismo. */
    suyo,
    aprueba: puedeAprobar(suyo, fila.aprueba),
    // Una copia se cambia libremente: lo que se aprueba es ella.
    pideAprobacion:
      !fila.estado && pideAprobacion({ escudo: !!fila.protegido, deBase: !!fila.de_base }),
  };
  if (!fila.estado) {
    exigirRol(suyo, minimo);
    return { ...comun, rol: suyo };
  }
  const escribe = fila.autor_id === usuarioId && suyo !== 'lector' && estaAbierta(fila.estado);
  const rol: RolProyecto = escribe ? 'editor' : 'lector';
  if (minimo !== 'lector' && !escribe) {
    throw new ErrorApi(
      403,
      tr('Una propuesta solo la cambia quien la hizo, y mientras esté abierta.'),
    );
  }
  return { ...comun, rol };
}

/** Un diagrama del proyecto, y no la copia de una propuesta. */
export async function exigirOriginal(
  base: Base,
  id: number,
  usuarioId: number,
  minimo: RolProyecto,
) {
  const d = await exigirDiagrama(base, id, usuarioId, 'lector');
  if (d.propuesta_de !== null) {
    throw new ErrorApi(409, tr('Eso se hace en el diagrama, no en una propuesta.'));
  }
  exigirRol(d.rol, minimo);
  return d;
}

export const marcarModificado = (base: Base, proyectoId: number, fecha: string) =>
  base
    .updateTable('proyecto')
    .set({ fecha_modificacion: fecha })
    .where('id', '=', proyectoId)
    .execute();
