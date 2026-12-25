import {
  type Conexion,
  conexionNueva,
  type FotoBase,
  fotoBase,
  type Lectura,
  type ListaConexiones,
  mudanzaConexion,
  pedidoLectura,
  tr,
  type Usuario,
} from '@esquemia/nucleo';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Selectable } from 'kysely';
import { exigirDiagrama, exigirProyecto } from '../acceso.ts';
import { type Contexto, idDe } from '../app.ts';
import type { Tablas } from '../base.ts';
import { ErrorApi, leer, noEncontrado } from '../errores.ts';
import type { Destino } from '../lectores/comun.ts';
import { LECTORES } from '../lectores/index.ts';
import { motivo } from '../lectores/motivos.ts';
import { direccionPermitida } from '../permitidos.ts';
import { Limitador, MINUTO } from '../seguridad.ts';

type Fila = Selectable<Tablas['conexion']>;
type Datos = Pick<Fila, 'motor' | 'servidor' | 'puerto' | 'usuario' | 'cifrado' | 'ca'>;

const MAXIMO_CONEXIONES = 200;
/** Lo que puede tardar una lectura entera. */
const ESPERA_LECTURA = MINUTO;
/** Una base grande ocupa bastante memoria mientras se lee. */
const LECTURAS_A_LA_VEZ = 4;
const MAXIMO_FOTO = 25 * 1024 * 1024;

export function rutasConexiones(
  app: FastifyInstance,
  { base, sesiones, llavero, servidoresPermitidos }: Contexto,
) {
  const limitador = new Limitador();
  const leyendo = new Set<number>();

  /**
   * La contraseña queda atada a su proyecto y a su servidor. Si alguien cambia la conexión para
   * enviarla a otro lado, ya no se puede descifrar.
   */
  const uso = (c: Datos & Pick<Fila, 'proyecto_id' | 'usuario_id'>) =>
    JSON.stringify([
      // Las que no tienen proyecto están atadas a su cuenta, igual que en la 1.4.0.
      c.proyecto_id === null ? c.usuario_id : `proyecto ${c.proyecto_id}`,
      c.motor,
      c.servidor.toLowerCase(),
      c.puerto,
      c.usuario,
      c.cifrado,
      c.ca,
    ]);

  const abrir = (c: Fila) => c.contrasena && llavero.descifrar(c.contrasena, uso(c));

  const contar = (c: Fila): Conexion => {
    const {
      proyecto_id: _,
      usuario_id: __,
      contrasena: ___,
      fecha_modificacion: ____,
      ...datos
    } = c;
    return { ...datos, guardada: abrir(c) !== null };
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
        contrasena: contrasena === null ? null : llavero.cifrar(contrasena, uso(datos)),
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
    const contrasena = conContrasena ? abrir(fila) : null;
    await base
      .updateTable('conexion')
      .set({
        proyecto_id: id,
        contrasena:
          contrasena === null
            ? null
            : llavero.cifrar(contrasena, uso({ ...fila, proyecto_id: id })),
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
    const nuevo = uso({ ...antes, ...datos });
    await base
      .updateTable('conexion')
      .set({
        ...datos,
        contrasena:
          contrasena !== null
            ? llavero.cifrar(contrasena, nuevo)
            : nuevo === uso(antes)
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
    const contrasena = pedido.contrasena ?? abrir(c);
    if (contrasena === null) {
      throw new ErrorApi(400, tr('Escribe la contraseña de la base.'), 'contrasena');
    }
    if (!limitador.intentar(`leer|${usuario.id}`, 30, 10 * MINUTO)) {
      throw new ErrorApi(429, tr('Demasiados intentos. Espera unos minutos y vuelve a probar.'));
    }
    if (leyendo.has(usuario.id)) {
      throw new ErrorApi(409, tr('Ya se está leyendo una base. Espera a que termine.'));
    }
    if (leyendo.size >= LECTURAS_A_LA_VEZ) {
      throw new ErrorApi(503, tr('Hay varias bases leyéndose. Vuelve a intentarlo en un momento.'));
    }
    leyendo.add(usuario.id);
    try {
      const ip = await direccionPermitida(c.servidor, c.puerto, servidoresPermitidos);
      const destino: Destino = { ...c, ip, contrasena, ca: c.ca || null };
      return await conLimite(destino, (alCortar) => respuesta.raw.once('close', alCortar));
    } finally {
      leyendo.delete(usuario.id);
    }
  });

  app.get('/api/diagramas/:id/foto', async (peticion): Promise<{ foto: FotoBase | null }> => {
    const usuario = await sesiones.exigir(peticion);
    const { id } = await exigirDiagrama(base, idDe(peticion), usuario.id, 'lector');
    const fila = await base
      .selectFrom('foto_base')
      .select('contenido')
      .where('diagrama_id', '=', id)
      .executeTakeFirst();
    return { foto: fila ? JSON.parse(fila.contenido) : null };
  });

  app.put('/api/diagramas/:id/foto', { bodyLimit: MAXIMO_FOTO }, async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const { id } = await exigirDiagrama(base, idDe(peticion), usuario.id, 'editor');
    const contenido = JSON.stringify(leer(fotoBase, peticion.body));
    await base
      .insertInto('foto_base')
      .values({ diagrama_id: id, contenido })
      .onConflict((o) => o.column('diagrama_id').doUpdateSet({ contenido }))
      .execute();
    return respuesta.code(204).send();
  });

  app.delete('/api/diagramas/:id/foto', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const { id } = await exigirDiagrama(base, idDe(peticion), usuario.id, 'editor');
    await base.deleteFrom('foto_base').where('diagrama_id', '=', id).execute();
    return respuesta.code(204).send();
  });
}

/** Lee la base, y corta la conexión si tarda demasiado o si quien la pidió se fue. */
async function conLimite(d: Destino, alIrse: (cortar: () => void) => void): Promise<Lectura> {
  let cerrar: () => unknown = () => {};
  let cortada = false;
  const cortes = Promise.withResolvers<never>();
  const cortar = () => {
    cortada = true;
    cortes.reject(
      new ErrorApi(504, tr('La base tardó demasiado en contestar. Vuelve a intentarlo.')),
    );
    Promise.resolve()
      .then(() => cerrar())
      .catch(() => {});
  };
  const reloj = setTimeout(cortar, ESPERA_LECTURA);
  alIrse(cortar);
  cortes.promise.catch(() => {});
  try {
    const leer = await LECTORES[d.motor]();
    const lectura = leer(d, (c) => {
      cerrar = c;
      // Algunos drivers solo se pueden cerrar cuando terminan de conectarse.
      if (cortada) c();
    });
    return await Promise.race([lectura, cortes.promise]);
  } catch (error) {
    // Un intento que falló a medias podría dejar la conexión abierta.
    Promise.resolve()
      .then(() => cerrar())
      .catch(() => {});
    if (error instanceof ErrorApi) throw error;
    throw new ErrorApi(422, motivo(error, d));
  } finally {
    clearTimeout(reloj);
  }
}
