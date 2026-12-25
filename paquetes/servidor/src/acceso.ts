import type { RolMiembro, RolProyecto } from '@esquemia/nucleo';
import { type Frase, tr } from '@esquemia/nucleo';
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
    .select(['dueno.nombre as dueno', 'miembro.rol as rol_miembro'])
    .where('proyecto.id', '=', id)
    .executeTakeFirst();
  if (!fila) throw noEncontrado();
  const rol = rolDe(fila.rol_miembro);
  exigirRol(rol, minimo);
  return { ...fila, rol };
}

export async function exigirDiagrama(
  base: Base,
  id: number,
  usuarioId: number,
  minimo: RolProyecto,
) {
  const fila = await alAlcance(base, usuarioId)
    .innerJoin('diagrama', 'diagrama.proyecto_id', 'proyecto.id')
    // Sin el contenido, que puede ser grande y casi nunca hace falta.
    .select(['diagrama.id', 'diagrama.nombre', 'diagrama.motor', 'diagrama.proyecto_id'])
    .select(['diagrama.revision'])
    .select(['proyecto.nombre as proyecto_nombre', 'miembro.rol as rol_miembro'])
    .where('diagrama.id', '=', id)
    .executeTakeFirst();
  if (!fila) throw noEncontrado();
  const rol = rolDe(fila.rol_miembro);
  exigirRol(rol, minimo);
  return { ...fila, rol };
}

export const marcarModificado = (base: Base, proyectoId: number, fecha: string) =>
  base
    .updateTable('proyecto')
    .set({ fecha_modificacion: fecha })
    .where('id', '=', proyectoId)
    .execute();
