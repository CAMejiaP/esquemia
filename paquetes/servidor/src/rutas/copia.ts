import { Readable } from 'node:stream';
import { type Espacio, VERSION_COPIA } from '@esquemia/nucleo';
import type { FastifyInstance } from 'fastify';
import type { Contexto } from '../app.ts';
import type { Base } from '../base.ts';
import { MINUTO } from '../seguridad.ts';

export function rutasCopia(
  app: FastifyInstance,
  { base, sesiones, cupos, credenciales }: Contexto,
) {
  app.get('/api/cuenta/espacio', async (peticion): Promise<Espacio> => {
    const usuario = await sesiones.exigir(peticion);
    return cupos.espacio(usuario.id);
  });

  /** Todos sus proyectos, con la misma forma que la copia de la versión sin cuenta. */
  app.get('/api/cuenta/copia', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    credenciales.limitar(`copia|${usuario.id}`, 20, 10 * MINUTO);
    return respuesta
      .type('application/json; charset=utf-8')
      .send(Readable.from(escribirCopia(base, usuario.id), { objectMode: false }));
  });
}

/** De a un diagrama: una cuenta llena no pasa entera por la memoria. */
async function* escribirCopia(base: Base, usuarioId: number): AsyncGenerator<string> {
  const fecha = new Date().toISOString();
  yield `{"esquemiaCopia":${VERSION_COPIA},"fecha":${JSON.stringify(fecha)},"proyectos":[`;
  const proyectos = await base
    .selectFrom('proyecto')
    .select(['id', 'nombre', 'descripcion'])
    .where('usuario_id', '=', usuarioId)
    .orderBy('id')
    .execute();
  let coma = '';
  for (const { id, nombre, descripcion } of proyectos) {
    const datos = JSON.stringify({ nombre, descripcion: descripcion ?? '' });
    yield `${coma}${datos.slice(0, -1)},"diagramas":[`;
    coma = ',';
    const diagramas = await base
      .selectFrom('diagrama')
      .select('id')
      .where('proyecto_id', '=', id)
      .where('propuesta_de', 'is', null)
      .orderBy('id')
      .execute();
    let otra = '';
    for (const d of diagramas) {
      const fila = await base
        .selectFrom('diagrama')
        .leftJoin('foto_base', 'foto_base.diagrama_id', 'diagrama.id')
        .select(['nombre', 'motor', 'diagrama.contenido', 'foto_base.contenido as foto'])
        .where('diagrama.id', '=', d.id)
        .executeTakeFirst();
      // Se pudo borrar mientras tanto.
      if (!fila) continue;
      const { contenido, foto, ...resto } = fila;
      const suyos = JSON.stringify(resto).slice(0, -1);
      yield `${otra}${suyos},"contenido":${contenido}${foto ? `,"foto":${foto}` : ''}}`;
      otra = ',';
    }
    yield ']}';
  }
  yield ']}';
}
