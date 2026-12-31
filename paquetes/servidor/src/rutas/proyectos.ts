import {
  avisoDe,
  avisoParaLector,
  type ContenidoDiagrama,
  cambioDiagrama,
  cambioVersion,
  contenidoDiagrama,
  contenidoInicial,
  crearMiniatura,
  type Diagrama,
  datosDiagrama,
  datosProyecto,
  esVacio,
  MAXIMO_ARCHIVO_MB,
  type Proyecto,
  pideAprobacion,
  type ResumenProyecto,
  type ResumenVersion,
  VERSION_FORMATO,
} from '@esquemia/nucleo';
import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import {
  alAlcance,
  exigirDiagrama,
  exigirOriginal,
  exigirProyecto,
  marcarModificado,
  rolDe,
  vieneDeBase,
} from '../acceso.ts';
import { type Contexto, idDe } from '../app.ts';
import type { Base } from '../base.ts';
import { leer, noEncontrado } from '../errores.ts';
import { contarPropuestas, enPropuesta, miAbierta, SIN_PROPUESTAS } from '../propuestas.ts';
import { anotarVersion } from '../versiones.ts';

/** Al importar un archivo llega con todo lo que lleva. */
const MAXIMO_DIAGRAMA = MAXIMO_ARCHIVO_MB * 1024 * 1024;

export function rutasProyectos(app: FastifyInstance, { base, sesiones, revisor, cupos }: Contexto) {
  const tocarProyecto = (id: number, fecha: string) => marcarModificado(base, id, fecha);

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
      .where('diagrama.propuesta_de', 'is', null)
      .orderBy('diagrama.fecha_modificacion', 'desc')
      .execute();
    const bases = await alAlcance(base, usuario.id)
      .innerJoin('conexion', 'conexion.proyecto_id', 'proyecto.id')
      .select(['conexion.nombre', 'conexion.motor', 'proyecto.id as proyecto_id'])
      .orderBy('conexion.nombre')
      .execute();
    const propuestas = await contarPropuestas(base, usuario.id);
    const porProyecto = Map.groupBy(diagramas, (d) => d.proyecto_id);
    const basesDe = Map.groupBy(bases, (b) => b.proyecto_id);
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
      bases: (basesDe.get(p.id) ?? []).map(({ nombre, motor }) => ({ nombre, motor })),
      propuestas: propuestas.get(p.id) ?? SIN_PROPUESTAS,
    }));
  });

  app.post('/api/proyectos', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const datos = leer(datosProyecto, peticion.body);
    const ahora = new Date().toISOString();
    const { id } = await base.transaction().execute((tx) =>
      cupos.cuidarCuenta(tx, usuario.id, () =>
        tx
          .insertInto('proyecto')
          .values({
            usuario_id: usuario.id,
            nombre: datos.nombre,
            descripcion: datos.descripcion || null,
            fecha_creacion: ahora,
            fecha_modificacion: ahora,
          })
          .returning('id')
          .executeTakeFirstOrThrow(),
      ),
    );
    return respuesta.code(201).send({ id });
  });

  app.get('/api/proyectos/:id', async (peticion): Promise<Proyecto> => {
    const usuario = await sesiones.exigir(peticion);
    const proyecto = await exigirProyecto(base, idDe(peticion), usuario.id, 'lector');
    const diagramas = await base
      .selectFrom('diagrama')
      .select(['id', 'nombre', 'motor', 'contenido', 'fecha_modificacion as fechaModificacion'])
      .select(['protegido', vieneDeBase.as('de_base')])
      .where('proyecto_id', '=', proyecto.id)
      .where('propuesta_de', 'is', null)
      .orderBy('fecha_modificacion', 'desc')
      .execute();
    const bases = await base
      .selectFrom('conexion')
      .select(['nombre', 'motor'])
      .where('proyecto_id', '=', proyecto.id)
      .orderBy('nombre')
      .execute();
    const { miembros } = await base
      .selectFrom('miembro')
      .select((e) => e.fn.countAll<number>().as('miembros'))
      .where('proyecto_id', '=', proyecto.id)
      .executeTakeFirstOrThrow();
    const revisiones = await revisor.ver(diagramas.map((d) => d.id));
    const avisar = (id: number) => {
      const revision = revisiones.get(id);
      const aviso = revision ? avisoDe(revision) : null;
      return proyecto.rol === 'lector' ? avisoParaLector(aviso) : aviso;
    };
    return {
      id: proyecto.id,
      nombre: proyecto.nombre,
      descripcion: proyecto.descripcion ?? '',
      fechaModificacion: proyecto.fecha_modificacion,
      rol: proyecto.rol,
      dueno: proyecto.dueno,
      miembros: Number(miembros),
      bases,
      propuestas:
        (await contarPropuestas(base, usuario.id, proyecto.id)).get(proyecto.id) ?? SIN_PROPUESTAS,
      diagramas: diagramas.map(({ contenido: texto, protegido, de_base, ...d }) => {
        const contenido: ContenidoDiagrama = JSON.parse(texto);
        return {
          ...d,
          tablas: contenido.tablas.length,
          miniatura: crearMiniatura(contenido),
          aviso: avisar(d.id),
          protegido: pideAprobacion({ escudo: !!protegido, deBase: !!de_base }),
        };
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

  app.post(
    '/api/proyectos/:id/diagramas',
    { bodyLimit: MAXIMO_DIAGRAMA },
    async (peticion, respuesta) => {
      const usuario = await sesiones.exigir(peticion);
      const proyecto = await exigirProyecto(base, idDe(peticion), usuario.id, 'editor');
      const datos = leer(datosDiagrama, peticion.body);
      const inicial = contenidoInicial(datos);
      // Al ponerlo en orden puede crecer, con lo que se hereda.
      const contenido = datos.contenido ? leer(contenidoDiagrama, inicial) : inicial;
      const ahora = new Date().toISOString();
      const crear = async (tx: Base) => {
        const { id } = await tx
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
        if (!esVacio(contenido)) await anotarVersion(tx, id, contenido, ahora);
        await marcarModificado(tx, proyecto.id, ahora);
        return id;
      };
      const id = await base
        .transaction()
        .execute((tx) => cupos.cuidar(tx, proyecto.id, () => crear(tx)));
      return respuesta.code(201).send({ id });
    },
  );

  app.get('/api/diagramas/:id', async (peticion): Promise<Diagrama> => {
    const usuario = await sesiones.exigir(peticion);
    const d = await exigirDiagrama(base, idDe(peticion), usuario.id, 'lector');
    const { revision, contenido } = await base
      .selectFrom('diagrama')
      .select(['revision', 'contenido'])
      .where('id', '=', d.id)
      .executeTakeFirstOrThrow();
    return {
      id: d.id,
      nombre: d.nombre,
      motor: d.motor,
      proyecto: { id: d.proyecto_id, nombre: d.proyecto_nombre },
      rol: d.rol,
      revision,
      protegido: d.pideAprobacion,
      deBase: !!d.de_base,
      miPropuesta: d.pideAprobacion ? await miAbierta(base, d.id, usuario.id) : null,
      propuesta: d.estado ? await enPropuesta(base, d, usuario.id) : null,
      contenido: JSON.parse(contenido),
    };
  });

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
    const diagrama = await exigirOriginal(base, idDe(peticion), usuario.id, 'editor');
    const { nombre } = leer(cambioDiagrama, peticion.body);
    const ahora = new Date().toISOString();
    await base
      .updateTable('diagrama')
      .set({ nombre, fecha_modificacion: ahora })
      .where('id', '=', diagrama.id)
      .execute();
    // Sus propuestas se abren con el nombre del diagrama.
    await base
      .updateTable('diagrama')
      .set({ nombre })
      .where('propuesta_de', '=', diagrama.id)
      .execute();
    await tocarProyecto(diagrama.proyecto_id, ahora);
    return respuesta.code(204).send();
  });

  app.delete('/api/diagramas/:id', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const diagrama = await exigirOriginal(base, idDe(peticion), usuario.id, 'dueno');
    await base.deleteFrom('diagrama').where('id', '=', diagrama.id).execute();
    await tocarProyecto(diagrama.proyecto_id, new Date().toISOString());
    return respuesta.code(204).send();
  });
}
