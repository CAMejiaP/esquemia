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
import { alAlcance, exigirDiagrama, exigirProyecto, rolDe } from '../acceso.ts';
import { type Contexto, idDe } from '../app.ts';
import { ErrorApi, leer, noEncontrado } from '../errores.ts';
import { anotarVersion } from '../versiones.ts';

export function rutasProyectos(app: FastifyInstance, { base, sesiones }: Contexto) {
  const tocarProyecto = (id: number, fecha: string) =>
    base.updateTable('proyecto').set({ fecha_modificacion: fecha }).where('id', '=', id).execute();

  app.get('/api/proyectos', async (peticion): Promise<ResumenProyecto[]> => {
    const usuario = await sesiones.exigir(peticion);
    const proyectos = await alAlcance(base, usuario.id)
      .selectAll('proyecto')
      .select(['dueno.nombre as dueno', 'miembro.rol as rol_miembro'])
      .select((e) =>
        e
          .selectFrom('miembro as otro')
          .whereRef('otro.proyecto_id', '=', 'proyecto.id')
          .select((m) => m.fn.countAll<number>().as('n'))
          .as('miembros'),
      )
      .orderBy('proyecto.fecha_modificacion', 'desc')
      .execute();
    const diagramas = await alAlcance(base, usuario.id)
      .innerJoin('diagrama', 'diagrama.proyecto_id', 'proyecto.id')
      .select(['diagrama.id', 'diagrama.nombre', 'diagrama.motor', 'diagrama.proyecto_id'])
      .orderBy('diagrama.fecha_modificacion', 'desc')
      .execute();
    const porProyecto = Map.groupBy(diagramas, (d) => d.proyecto_id);
    return proyectos.map((p) => ({
      id: p.id,
      nombre: p.nombre,
      descripcion: p.descripcion ?? '',
      fechaModificacion: p.fecha_modificacion,
      rol: rolDe(p.rol_miembro),
      dueno: p.dueno,
      miembros: p.miembros ?? 0,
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
    const proyecto = await exigirProyecto(base, idDe(peticion), usuario.id, 'lector');
    const diagramas = await base
      .selectFrom('diagrama')
      .select(['id', 'nombre', 'motor', 'contenido', 'fecha_modificacion as fechaModificacion'])
      .where('proyecto_id', '=', proyecto.id)
      .orderBy('fecha_modificacion', 'desc')
      .execute();
    const { miembros } = await base
      .selectFrom('miembro')
      .select((e) => e.fn.countAll<number>().as('miembros'))
      .where('proyecto_id', '=', proyecto.id)
      .executeTakeFirstOrThrow();
    return {
      id: proyecto.id,
      nombre: proyecto.nombre,
      descripcion: proyecto.descripcion ?? '',
      fechaModificacion: proyecto.fecha_modificacion,
      rol: proyecto.rol,
      dueno: proyecto.dueno,
      miembros: Number(miembros),
      diagramas: diagramas.map(({ contenido: texto, ...d }) => {
        const contenido: ContenidoDiagrama = JSON.parse(texto);
        return { ...d, tablas: contenido.tablas.length, miniatura: crearMiniatura(contenido) };
      }),
    };
  });

  app.put('/api/proyectos/:id', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const { id } = await exigirProyecto(base, idDe(peticion), usuario.id, 'dueno');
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
    const { id } = await exigirProyecto(base, idDe(peticion), usuario.id, 'dueno');
    await base.deleteFrom('proyecto').where('id', '=', id).execute();
    return respuesta.code(204).send();
  });

  app.post('/api/proyectos/:id/diagramas', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const proyecto = await exigirProyecto(base, idDe(peticion), usuario.id, 'editor');
    const datos = leer(datosDiagrama, peticion.body);
    const plantilla = PLANTILLAS.find((p) => p.id === datos.plantilla && p.motor === datos.motor);
    const contenido = plantilla ? plantilla.crear() : diagramaVacio(datos.motor);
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
    const d = await exigirDiagrama(base, idDe(peticion), usuario.id, 'lector');
    return {
      id: d.id,
      nombre: d.nombre,
      motor: d.motor,
      proyecto: { id: d.proyecto_id, nombre: d.proyecto_nombre },
      rol: d.rol,
      revision: d.revision,
      contenido: JSON.parse(d.contenido),
    };
  });

  app.put(
    '/api/diagramas/:id/contenido',
    { bodyLimit: 10 * 1024 * 1024 },
    async (peticion): Promise<{ revision: number }> => {
      const usuario = await sesiones.exigir(peticion);
      const diagrama = await exigirDiagrama(base, idDe(peticion), usuario.id, 'editor');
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
          throw new ErrorApi(409, 'Este diagrama cambió en otro lugar mientras lo editabas.');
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
    const { id } = await exigirDiagrama(base, idDe(peticion), usuario.id, 'lector');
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
    const { id } = await exigirDiagrama(base, idDe(peticion), usuario.id, 'lector');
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
    const { id } = await exigirDiagrama(base, idDe(peticion), usuario.id, 'editor');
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
    const diagrama = await exigirDiagrama(base, idDe(peticion), usuario.id, 'editor');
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
    const diagrama = await exigirDiagrama(base, idDe(peticion), usuario.id, 'dueno');
    await base.deleteFrom('diagrama').where('id', '=', diagrama.id).execute();
    await tocarProyecto(diagrama.proyecto_id, new Date().toISOString());
    return respuesta.code(204).send();
  });
}
