import {
  type ContenidoDiagrama,
  cambioDiagrama,
  cambioVersion,
  crearMiniatura,
  type Diagrama,
  datosDiagrama,
  datosProyecto,
  diagramaVacio,
  guardadoDiagrama,
  PLANTILLAS,
  type Proyecto,
  type ResumenProyecto,
  type ResumenVersion,
  VERSION_FORMATO,
} from '@esquemia/nucleo';
import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import { type Contexto, idDe } from '../app.ts';
import { ErrorApi, leer, noEncontrado } from '../errores.ts';
import { anotarVersion } from '../versiones.ts';

/** Un proyecto ajeno responde 404, igual que uno que no existe. */
export function rutasProyectos(app: FastifyInstance, { base, sesiones }: Contexto) {
  const exigirProyecto = async (id: number, usuarioId: number) => {
    const fila = await base
      .selectFrom('proyecto')
      .selectAll()
      .where('id', '=', id)
      .where('usuario_id', '=', usuarioId)
      .executeTakeFirst();
    if (!fila) throw noEncontrado();
    return fila;
  };

  const exigirDiagrama = async (id: number, usuarioId: number) => {
    const fila = await base
      .selectFrom('diagrama')
      .innerJoin('proyecto', 'proyecto.id', 'diagrama.proyecto_id')
      .select([
        'diagrama.id',
        'diagrama.nombre',
        'diagrama.motor',
        'diagrama.revision',
        'diagrama.contenido',
        'diagrama.proyecto_id',
        'proyecto.nombre as proyecto_nombre',
      ])
      .where('diagrama.id', '=', id)
      .where('proyecto.usuario_id', '=', usuarioId)
      .executeTakeFirst();
    if (!fila) throw noEncontrado();
    return fila;
  };

  const tocarProyecto = (id: number, fecha: string) =>
    base.updateTable('proyecto').set({ fecha_modificacion: fecha }).where('id', '=', id).execute();

  app.get('/api/proyectos', async (peticion): Promise<ResumenProyecto[]> => {
    const usuario = await sesiones.exigir(peticion);
    const proyectos = await base
      .selectFrom('proyecto')
      .select(['id', 'nombre', 'descripcion', 'fecha_modificacion'])
      .where('usuario_id', '=', usuario.id)
      .orderBy('fecha_modificacion', 'desc')
      .execute();
    const diagramas = await base
      .selectFrom('diagrama')
      .innerJoin('proyecto', 'proyecto.id', 'diagrama.proyecto_id')
      .select(['diagrama.id', 'diagrama.nombre', 'diagrama.motor', 'diagrama.proyecto_id'])
      .where('proyecto.usuario_id', '=', usuario.id)
      .orderBy('diagrama.fecha_modificacion', 'desc')
      .execute();
    const porProyecto = Map.groupBy(diagramas, (d) => d.proyecto_id);
    return proyectos.map((p) => ({
      id: p.id,
      nombre: p.nombre,
      descripcion: p.descripcion ?? '',
      fechaModificacion: p.fecha_modificacion,
      diagramas: (porProyecto.get(p.id) ?? []).map(({ id, nombre, motor }) => ({
        id,
        nombre,
        motor,
      })),
    }));
  });

  app.post('/api/proyectos', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const datos = leer(datosProyecto, peticion.body);
    const ahora = new Date().toISOString();
    const { id } = await base
      .insertInto('proyecto')
      .values({
        usuario_id: usuario.id,
        nombre: datos.nombre,
        descripcion: datos.descripcion || null,
        fecha_creacion: ahora,
        fecha_modificacion: ahora,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return respuesta.code(201).send({ id });
  });

  app.get('/api/proyectos/:id', async (peticion): Promise<Proyecto> => {
    const usuario = await sesiones.exigir(peticion);
    const proyecto = await exigirProyecto(idDe(peticion), usuario.id);
    const diagramas = await base
      .selectFrom('diagrama')
      .select(['id', 'nombre', 'motor', 'contenido', 'fecha_modificacion as fechaModificacion'])
      .where('proyecto_id', '=', proyecto.id)
      .orderBy('fecha_modificacion', 'desc')
      .execute();
    return {
      id: proyecto.id,
      nombre: proyecto.nombre,
      descripcion: proyecto.descripcion ?? '',
      fechaModificacion: proyecto.fecha_modificacion,
      diagramas: diagramas.map(({ contenido: texto, ...d }) => {
        const contenido: ContenidoDiagrama = JSON.parse(texto);
        return { ...d, tablas: contenido.tablas.length, miniatura: crearMiniatura(contenido) };
      }),
    };
  });

  app.put('/api/proyectos/:id', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const { id } = await exigirProyecto(idDe(peticion), usuario.id);
    const datos = leer(datosProyecto, peticion.body);
    await base
      .updateTable('proyecto')
      .set({
        nombre: datos.nombre,
        descripcion: datos.descripcion || null,
        fecha_modificacion: new Date().toISOString(),
      })
      .where('id', '=', id)
      .execute();
    return respuesta.code(204).send();
  });

  app.delete('/api/proyectos/:id', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const { id } = await exigirProyecto(idDe(peticion), usuario.id);
    await base.deleteFrom('proyecto').where('id', '=', id).execute();
    return respuesta.code(204).send();
  });

  app.post('/api/proyectos/:id/diagramas', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const proyecto = await exigirProyecto(idDe(peticion), usuario.id);
    const datos = leer(datosDiagrama, peticion.body);
    const plantilla = PLANTILLAS.find((p) => p.id === datos.plantilla && p.motor === datos.motor);
    const contenido = plantilla ? plantilla.crear() : diagramaVacio();
    const ahora = new Date().toISOString();
    const { id } = await base
      .insertInto('diagrama')
      .values({
        proyecto_id: proyecto.id,
        nombre: datos.nombre,
        motor: datos.motor,
        contenido: JSON.stringify(contenido),
        version_formato: VERSION_FORMATO,
        fecha_modificacion: ahora,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    if (plantilla) await anotarVersion(base, id, contenido, ahora);
    await tocarProyecto(proyecto.id, ahora);
    return respuesta.code(201).send({ id });
  });

  app.get('/api/diagramas/:id', async (peticion): Promise<Diagrama> => {
    const usuario = await sesiones.exigir(peticion);
    const d = await exigirDiagrama(idDe(peticion), usuario.id);
    return {
      id: d.id,
      nombre: d.nombre,
      motor: d.motor,
      proyecto: { id: d.proyecto_id, nombre: d.proyecto_nombre },
      revision: d.revision,
      contenido: JSON.parse(d.contenido),
    };
  });

  app.put(
    '/api/diagramas/:id/contenido',
    { bodyLimit: 10 * 1024 * 1024 },
    async (peticion): Promise<{ revision: number }> => {
      const usuario = await sesiones.exigir(peticion);
      const diagrama = await exigirDiagrama(idDe(peticion), usuario.id);
      const { revision, contenido, aparte } = leer(guardadoDiagrama, peticion.body);
      const ahora = new Date().toISOString();
      await base.transaction().execute(async (base) => {
        const { numUpdatedRows } = await base
          .updateTable('diagrama')
          .set({
            contenido: JSON.stringify(contenido),
            version_formato: VERSION_FORMATO,
            revision: revision + 1,
            fecha_modificacion: ahora,
          })
          .where('id', '=', diagrama.id)
          .where('revision', '=', revision)
          .executeTakeFirst();
        if (!numUpdatedRows) {
          throw new ErrorApi(409, 'Este diagrama cambió en otra pestaña o dispositivo.');
        }
        await anotarVersion(base, diagrama.id, contenido, ahora, aparte);
      });
      await tocarProyecto(diagrama.proyecto_id, ahora);
      return { revision: revision + 1 };
    },
  );

  /** De la más reciente, que es el diagrama tal como está, a la más antigua. */
  app.get('/api/diagramas/:id/versiones', async (peticion): Promise<ResumenVersion[]> => {
    const usuario = await sesiones.exigir(peticion);
    const { id } = await exigirDiagrama(idDe(peticion), usuario.id);
    const versiones = await base
      .selectFrom('version_diagrama')
      .select(['id', 'nombre', 'fecha'])
      .select(sql<number>`json_array_length(contenido, '$.tablas')`.as('tablas'))
      .where('diagrama_id', '=', id)
      .orderBy('id', 'desc')
      .execute();
    return versiones.map((v) => ({ ...v, nombre: v.nombre ?? '' }));
  });

  app.get('/api/diagramas/:id/versiones/:version', async (peticion): Promise<ContenidoDiagrama> => {
    const usuario = await sesiones.exigir(peticion);
    const { id } = await exigirDiagrama(idDe(peticion), usuario.id);
    const version = await base
      .selectFrom('version_diagrama')
      .select('contenido')
      .where('id', '=', idDe(peticion, 'version'))
      .where('diagrama_id', '=', id)
      .executeTakeFirst();
    if (!version) throw noEncontrado();
    return JSON.parse(version.contenido);
  });

  app.put('/api/diagramas/:id/versiones/:version', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const { id } = await exigirDiagrama(idDe(peticion), usuario.id);
    const { nombre } = leer(cambioVersion, peticion.body);
    const { numUpdatedRows } = await base
      .updateTable('version_diagrama')
      .set({ nombre: nombre || null })
      .where('id', '=', idDe(peticion, 'version'))
      .where('diagrama_id', '=', id)
      .executeTakeFirst();
    if (!numUpdatedRows) throw noEncontrado();
    return respuesta.code(204).send();
  });

  app.put('/api/diagramas/:id', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const diagrama = await exigirDiagrama(idDe(peticion), usuario.id);
    const { nombre } = leer(cambioDiagrama, peticion.body);
    const ahora = new Date().toISOString();
    await base
      .updateTable('diagrama')
      .set({ nombre, fecha_modificacion: ahora })
      .where('id', '=', diagrama.id)
      .execute();
    await tocarProyecto(diagrama.proyecto_id, ahora);
    return respuesta.code(204).send();
  });

  app.delete('/api/diagramas/:id', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const diagrama = await exigirDiagrama(idDe(peticion), usuario.id);
    await base.deleteFrom('diagrama').where('id', '=', diagrama.id).execute();
    await tocarProyecto(diagrama.proyecto_id, new Date().toISOString());
    return respuesta.code(204).send();
  });
}
