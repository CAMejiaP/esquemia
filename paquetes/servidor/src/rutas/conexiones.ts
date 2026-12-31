import {
  avisoDe,
  avisoParaLector,
  type Conexion,
  conexionNueva,
  type EstadoRevision,
  type FotoBase,
  fotoBase,
  type Lectura,
  type ListaConexiones,
  type MotorConConexion,
  mudanzaConexion,
  pedidoLectura,
  pedidoRevision,
  tr,
  type Usuario,
} from '@esquemia/nucleo';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Selectable } from 'kysely';
import { exigirDiagrama, exigirOriginal, exigirProyecto } from '../acceso.ts';
import { type Contexto, idDe } from '../app.ts';
import type { Tablas } from '../base.ts';
import { ErrorApi, leer, noEncontrado } from '../errores.ts';
import { atadura } from '../lecturas.ts';
import { MINUTO } from '../seguridad.ts';

type Fila = Selectable<Tablas['conexion']>;

const MAXIMO_CONEXIONES = 200;
const MAXIMO_FOTO = 25 * 1024 * 1024;

export function rutasConexiones(
  app: FastifyInstance,
  { base, sesiones, llavero, lecturas, revisor, documentos, publica }: Contexto,
) {
  const contar = (c: Fila): Conexion => {
    const {
      proyecto_id: _,
      usuario_id: __,
      contrasena: ___,
      fecha_modificacion: ____,
      ...datos
    } = c;
    return { ...datos, guardada: lecturas.abrir(c) !== null };
  };

  const exigirConecta = (usuario: Usuario) => {
    if (!usuario.conectaBases) {
      throw new ErrorApi(
        403,
        tr(
          'Tu cuenta no puede crear ni cambiar conexiones. Pídele a quien administra Esquemia que te deje conectar bases.',
        ),
      );
    }
  };

  /** Una conexión de un proyecto al que no se llega responde 404, igual que una que no existe. */
  const exigirConexion = async (id: number, usuario: Usuario) => {
    const fila = await base
      .selectFrom('conexion')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();
    if (!fila) throw noEncontrado();
    if (fila.proyecto_id === null) {
      if (fila.usuario_id !== usuario.id) throw noEncontrado();
      return { ...fila, rol: 'dueno' as const };
    }
    const { rol } = await exigirProyecto(base, fila.proyecto_id, usuario.id, 'editor');
    return { ...fila, rol };
  };

  const exigirSitio = async (proyecto: number) => {
    const { cuantas } = await base
      .selectFrom('conexion')
      .select((e) => e.fn.countAll<number>().as('cuantas'))
      .where('proyecto_id', '=', proyecto)
      .executeTakeFirstOrThrow();
    if (cuantas >= MAXIMO_CONEXIONES) {
      throw new ErrorApi(409, tr('Este proyecto ya tiene demasiadas conexiones. Borra alguna.'));
    }
  };

  app.get('/api/proyectos/:id/conexiones', async (peticion): Promise<ListaConexiones> => {
    const usuario = await sesiones.exigir(peticion);
    const { id, rol } = await exigirProyecto(base, idDe(peticion), usuario.id, 'lector');
    const filas = await base
      .selectFrom('conexion')
      .selectAll()
      .where('proyecto_id', '=', id)
      .orderBy('nombre')
      .orderBy('id')
      .execute();
    if (rol === 'lector') {
      return {
        puede: 'ver',
        conexiones: filas.map(({ id, nombre, motor }) => ({ id, nombre, motor })),
      };
    }
    return { puede: usuario.conectaBases ? 'crear' : 'usar', conexiones: filas.map(contar) };
  });

  app.post('/api/proyectos/:id/conexiones', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const proyecto = await exigirProyecto(base, idDe(peticion), usuario.id, 'editor');
    exigirConecta(usuario);
    const { contrasena, ...escrito } = leer(conexionNueva, peticion.body);
    await exigirSitio(proyecto.id);
    const datos = { ...escrito, proyecto_id: proyecto.id, usuario_id: usuario.id };
    const { id } = await base
      .insertInto('conexion')
      .values({
        ...datos,
        contrasena: contrasena === null ? null : llavero.cifrar(contrasena, atadura(datos)),
        fecha_modificacion: new Date().toISOString(),
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return respuesta.code(201).send({ id });
  });

  /** Las que cada quien creó antes de que fueran del proyecto, y todavía no pasa a ninguno. */
  app.get('/api/conexiones', async (peticion): Promise<Conexion[]> => {
    const usuario = await sesiones.exigir(peticion);
    const filas = await base
      .selectFrom('conexion')
      .selectAll()
      .where('usuario_id', '=', usuario.id)
      .where('proyecto_id', 'is', null)
      .orderBy('nombre')
      .execute();
    return filas.map(contar);
  });

  app.put('/api/conexiones/:id/proyecto', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const { proyecto, conContrasena } = leer(mudanzaConexion, peticion.body);
    const { rol: _, ...fila } = await exigirConexion(idDe(peticion), usuario);
    const { id } = await exigirProyecto(base, proyecto, usuario.id, 'editor');
    exigirConecta(usuario);
    if (fila.proyecto_id !== null) {
      throw new ErrorApi(409, tr('Esa conexión ya está en un proyecto.'));
    }
    await exigirSitio(id);
    const contrasena = conContrasena ? lecturas.abrir(fila) : null;
    await base
      .updateTable('conexion')
      .set({
        proyecto_id: id,
        contrasena:
          contrasena === null
            ? null
            : llavero.cifrar(contrasena, atadura({ ...fila, proyecto_id: id })),
        fecha_modificacion: new Date().toISOString(),
      })
      .where('id', '=', fila.id)
      .where('proyecto_id', 'is', null)
      .execute();
    return respuesta.code(204).send();
  });

  app.put('/api/conexiones/:id', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const antes = await exigirConexion(idDe(peticion), usuario);
    exigirConecta(usuario);
    const { contrasena, ...datos } = leer(conexionNueva, peticion.body);
    const nuevo = atadura({ ...antes, ...datos });
    await base
      .updateTable('conexion')
      .set({
        ...datos,
        contrasena:
          contrasena !== null
            ? llavero.cifrar(contrasena, nuevo)
            : nuevo === atadura(antes)
              ? antes.contrasena
              : null,
        fecha_modificacion: new Date().toISOString(),
      })
      .where('id', '=', antes.id)
      .execute();
    return respuesta.code(204).send();
  });

  /** Quien es dueño del proyecto puede quitarla aunque su cuenta no pueda crearlas. */
  const exigirQuitar = async (peticion: FastifyRequest) => {
    const usuario = await sesiones.exigir(peticion);
    const { id, rol } = await exigirConexion(idDe(peticion), usuario);
    if (rol !== 'dueno') exigirConecta(usuario);
    return id;
  };

  app.delete('/api/conexiones/:id', async (peticion, respuesta) => {
    const id = await exigirQuitar(peticion);
    await base.deleteFrom('conexion').where('id', '=', id).execute();
    return respuesta.code(204).send();
  });

  app.delete('/api/conexiones/:id/contrasena', async (peticion, respuesta) => {
    const id = await exigirQuitar(peticion);
    await base.updateTable('conexion').set({ contrasena: null }).where('id', '=', id).execute();
    return respuesta.code(204).send();
  });

  /** Lee la estructura de la base. No guarda nada: eso lo decide quien la pidió. */
  app.post('/api/conexiones/:id/leer', async (peticion, respuesta): Promise<Lectura> => {
    const usuario = await sesiones.exigir(peticion);
    const pedido = leer(pedidoLectura, peticion.body);
    const c = await exigirConexion(idDe(peticion), usuario);
    if (c.proyecto_id === null) {
      throw new ErrorApi(409, tr('Pasa primero esa conexión a un proyecto.'));
    }
    return lecturas.pedir(usuario.id, c, pedido.contrasena, (alIrse) =>
      respuesta.raw.once('close', alIrse),
    );
  });

  app.get('/api/diagramas/:id/foto', async (peticion): Promise<{ foto: FotoBase | null }> => {
    const usuario = await sesiones.exigir(peticion);
    const d = await exigirDiagrama(base, idDe(peticion), usuario.id, 'lector');
    const fila = await base
      .selectFrom('foto_base')
      .select('contenido')
      // Una propuesta se compara con la base del diagrama de donde salió.
      .where('diagrama_id', '=', d.propuesta_de ?? d.id)
      .executeTakeFirst();
    return { foto: fila ? JSON.parse(fila.contenido) : null };
  });

  /** Con `conexion`, el diagrama recuerda de cuál salió, para volver a compararlo. */
  app.put('/api/diagramas/:id/foto', { bodyLimit: MAXIMO_FOTO }, async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const d = await exigirOriginal(base, idDe(peticion), usuario.id, 'editor');
    const foto = leer(fotoBase, peticion.body);
    const pedida = Number((peticion.query as { conexion?: string }).conexion);
    const conexion = Number.isSafeInteger(pedida)
      ? await base
          .selectFrom('conexion')
          .select('id')
          .where('id', '=', pedida)
          .where('proyecto_id', '=', d.proyecto_id)
          .where('motor', '=', d.motor as MotorConConexion)
          .executeTakeFirst()
      : undefined;
    await revisor.anotarVista(d.id, foto, conexion?.id ?? null);
    // Desde ahora pide aprobación: quienes lo tienen abierto tienen que verlo.
    if (!d.de_base) documentos.salas.avisar(d.id);
    return respuesta.code(204).send();
  });

  app.delete('/api/diagramas/:id/foto', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const { id, protegido, aprueba } = await exigirOriginal(
      base,
      idDe(peticion),
      usuario.id,
      'editor',
    );
    // Sin conexión, olvidarla haría que el diagrama ya no pidiera aprobación.
    if (!protegido && !aprueba && !(await revisor.sigueDeBase(id))) {
      throw new ErrorApi(403, tr('Solo puede olvidarla quien aprueba los cambios.'));
    }
    await revisor.olvidar(id);
    documentos.salas.avisar(id);
    return respuesta.code(204).send();
  });

  app.get('/api/diagramas/:id/revision', async (peticion): Promise<EstadoRevision> => {
    const usuario = await sesiones.exigir(peticion);
    const { id, rol } = await exigirDiagrama(base, idDe(peticion), usuario.id, 'lector');
    const revision = (await revisor.ver([id])).get(id) ?? null;
    const aviso = revision && avisoDe(revision);
    return rol === 'lector'
      ? { revision: null, aviso: avisoParaLector(aviso) }
      : { revision, aviso };
  });

  /** Lo último que se leyó de la base, aunque todavía nadie lo haya comparado. */
  app.get('/api/diagramas/:id/revision/foto', async (peticion): Promise<{ foto: FotoBase }> => {
    const usuario = await sesiones.exigir(peticion);
    const { id } = await exigirOriginal(base, idDe(peticion), usuario.id, 'editor');
    const foto = await revisor.foto(id);
    if (!foto) throw noEncontrado();
    return { foto };
  });

  /** Revisar ahora: lee la base otra vez y la compara con el diagrama guardado. */
  app.post('/api/diagramas/:id/revision', async (peticion, respuesta): Promise<EstadoRevision> => {
    const usuario = await sesiones.exigir(peticion);
    const { contrasena } = leer(pedidoLectura, peticion.body);
    const { id } = await exigirOriginal(base, idDe(peticion), usuario.id, 'editor');
    const c = await revisor.conexionDe(id);
    if (!c) throw new ErrorApi(409, tr('Este diagrama no tiene conexión. Elige una para leerla.'));
    const lectura = await lecturas.pedir(usuario.id, c, contrasena, (alIrse) =>
      respuesta.raw.once('close', alIrse),
    );
    await revisor.anotarLectura(id, c, lectura);
    const revision = (await revisor.ver([id])).get(id) ?? null;
    return { revision, aviso: revision && avisoDe(revision) };
  });

  app.put('/api/diagramas/:id/revision', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const { diaria } = leer(pedidoRevision, peticion.body);
    const { id } = await exigirOriginal(base, idDe(peticion), usuario.id, 'editor');
    if (diaria) {
      // Desde ahí el servidor se conecta solo: lo decide quien puede conectar bases.
      exigirConecta(usuario);
      const c = await revisor.conexionDe(id);
      if (!c) {
        throw new ErrorApi(409, tr('Este diagrama no tiene conexión. Elige una para leerla.'));
      }
      if (lecturas.abrir(c) === null) {
        throw new ErrorApi(
          409,
          tr('Para revisarla cada día, guarda la contraseña de la conexión.'),
        );
      }
    }
    await revisor.cadaDia(id, diaria);
    return respuesta.code(204).send();
  });

  const reloj = setInterval(() => {
    if (!publica.conexiones) return;
    revisor
      .revisarPendientes()
      .catch((error) => app.log.error(error, tr('No se pudieron revisar las bases')));
  }, MINUTO);
  app.addHook('onClose', async () => {
    clearInterval(reloj);
    await revisor.detener();
  });
}
