import { type ContenidoDiagrama, VERSION_FORMATO } from '@esquemia/nucleo';
import { sql } from 'kysely';
import type { Base } from './base.ts';
import { DIA } from './seguridad.ts';

/** Los guardados seguidos se juntan en una versión que dura esto. */
const JUNTAR = 5 * 60_000;
const MAXIMO = 200;

/**
 * Anota el contenido recién guardado en el historial, donde la última versión siempre es la actual.
 * Con `aparte`, la anterior se conserva aunque sea de hace un momento.
 */
export async function anotarVersion(
  base: Base,
  diagramaId: number,
  contenido: ContenidoDiagrama,
  fecha: string,
  aparte = false,
) {
  const texto = JSON.stringify(contenido);
  const ultima = await base
    .selectFrom('version_diagrama')
    .select(['id', 'nombre', 'contenido', 'fecha_inicio'])
    .where('diagrama_id', '=', diagramaId)
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirst();
  if (ultima?.contenido === texto) return;

  if (
    ultima &&
    !aparte &&
    ultima.nombre === null &&
    Date.parse(fecha) - Date.parse(ultima.fecha_inicio) < JUNTAR &&
    !vacia(ultima.contenido, contenido)
  ) {
    await base
      .updateTable('version_diagrama')
      .set({ contenido: texto, version_formato: VERSION_FORMATO, fecha })
      .where('id', '=', ultima.id)
      .execute();
    return;
  }

  await base
    .insertInto('version_diagrama')
    .values({
      diagrama_id: diagramaId,
      nombre: null,
      contenido: texto,
      version_formato: VERSION_FORMATO,
      fecha_inicio: fecha,
      fecha,
    })
    .execute();
  await aligerar(base, diagramaId, fecha);
}

/** Borrar más de la mitad de las tablas suele ser justo lo que después se quiere recuperar. */
function vacia(antes: string, ahora: ContenidoDiagrama): boolean {
  const { tablas }: ContenidoDiagrama = JSON.parse(antes);
  return ahora.tablas.length * 2 < tablas.length;
}

/** De las que no tienen nombre deja todas las del último día y, de antes, la última de cada día. */
async function aligerar(base: Base, diagramaId: number, fecha: string) {
  const ayer = new Date(Date.parse(fecha) - DIA).toISOString();
  await sql`
    DELETE FROM version_diagrama
    WHERE diagrama_id = ${diagramaId} AND nombre IS NULL AND (
      (fecha < ${ayer} AND EXISTS (
        SELECT 1 FROM version_diagrama AS v
        WHERE v.diagrama_id = ${diagramaId} AND v.nombre IS NULL
          AND v.id > version_diagrama.id
          AND substr(v.fecha, 1, 10) = substr(version_diagrama.fecha, 1, 10)
      ))
      OR id NOT IN (
        SELECT id FROM version_diagrama
        WHERE diagrama_id = ${diagramaId} AND nombre IS NULL
        ORDER BY id DESC LIMIT ${MAXIMO}
      )
    )`.execute(base);
}
