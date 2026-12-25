import {
  type Conexion,
  conexionNueva,
  type DatosConexion,
  type FotoBase,
  fotoBase,
  type Lectura,
  type ListaConexiones,
  pedidoLectura,
  tr,
} from '@esquemia/nucleo';
import type { FastifyInstance } from 'fastify';
import { exigirDiagrama } from '../acceso.ts';
import { leerAjustesConexiones } from '../ajustes.ts';
import { type Contexto, idDe } from '../app.ts';
import { ErrorApi, leer, noEncontrado } from '../errores.ts';
import type { Destino } from '../lectores/comun.ts';
import { LECTORES } from '../lectores/index.ts';
import { motivo } from '../lectores/motivos.ts';
import { direccionPermitida } from '../permitidos.ts';
import { Limitador, MINUTO } from '../seguridad.ts';

const MAXIMO_CONEXIONES = 200;
/** Lo que puede tardar una lectura entera. */
const ESPERA_LECTURA = MINUTO;
/** Una base grande ocupa bastante memoria mientras se lee. */
const LECTURAS_A_LA_VEZ = 4;
const MAXIMO_FOTO = 25 * 1024 * 1024;

export function rutasConexiones(app: FastifyInstance, { base, sesiones, llavero }: Contexto) {
  const limitador = new Limitador();
  const leyendo = new Set<number>();

  /**
   * La contraseña queda atada a su dueño y a su servidor. Si alguien cambia la conexión para
   * enviarla a otro lado, ya no se puede descifrar.
   */
  const uso = (
    usuarioId: number,
    c: Pick<DatosConexion, 'motor' | 'servidor' | 'puerto' | 'usuario' | 'cifrado' | 'ca'>,
  ) =>
    JSON.stringify([
      usuarioId,
      c.motor,
      c.servidor.toLowerCase(),
      c.puerto,
      c.usuario,
      c.cifrado,
      c.ca,
    ]);

  const exigirConexion = async (id: number, usuarioId: number) => {
    const fila = await base
      .selectFrom('conexion')
      .selectAll()
      .where('id', '=', id)
      .where('usuario_id', '=', usuarioId)
      .executeTakeFirst();
    if (!fila) throw noEncontrado();
    return fila;
  };

  const exigirActivas = async () => {
    const ajustes = await leerAjustesConexiones(base);
    if (!ajustes.activas) {
      throw new ErrorApi(403, tr('Quien administra Esquemia no ha activado las conexiones.'));
    }
    return ajustes;
  };

  app.get('/api/conexiones', async (peticion): Promise<ListaConexiones> => {
    const usuario = await sesiones.exigir(peticion);
    const { activas } = await leerAjustesConexiones(base);
    const filas = await base
      .selectFrom('conexion')
      .selectAll()
      .where('usuario_id', '=', usuario.id)
      .orderBy('nombre')
      .execute();
    return {
      activas,
      conexiones: filas.map(
        ({ usuario_id, contrasena, fecha_modificacion, ...datos }): Conexion => ({
          ...datos,
          guardada:
            contrasena !== null && llavero.descifrar(contrasena, uso(usuario_id, datos)) !== null,
        }),
      ),
    };
  });

  app.post('/api/conexiones', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    await exigirActivas();
    const { contrasena, ...datos } = leer(conexionNueva, peticion.body);
    const { cuantas } = await base
      .selectFrom('conexion')
      .select((e) => e.fn.countAll<number>().as('cuantas'))
      .where('usuario_id', '=', usuario.id)
      .executeTakeFirstOrThrow();
    if (cuantas >= MAXIMO_CONEXIONES) {
      throw new ErrorApi(409, tr('Ya tienes demasiadas conexiones. Borra alguna.'));
    }
    const { id } = await base
      .insertInto('conexion')
      .values({
        ...datos,
        usuario_id: usuario.id,
        contrasena: contrasena === null ? null : llavero.cifrar(contrasena, uso(usuario.id, datos)),
        fecha_modificacion: new Date().toISOString(),
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return respuesta.code(201).send({ id });
  });

  app.put('/api/conexiones/:id', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    await exigirActivas();
    const antes = await exigirConexion(idDe(peticion), usuario.id);
    const { contrasena, ...datos } = leer(conexionNueva, peticion.body);
    const nuevo = uso(usuario.id, datos);
    await base
      .updateTable('conexion')
      .set({
        ...datos,
        contrasena:
          contrasena !== null
            ? llavero.cifrar(contrasena, nuevo)
            : nuevo === uso(usuario.id, antes)
              ? antes.contrasena
              : null,
        fecha_modificacion: new Date().toISOString(),
      })
      .where('id', '=', antes.id)
      .execute();
    return respuesta.code(204).send();
  });

  app.delete('/api/conexiones/:id', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const { id } = await exigirConexion(idDe(peticion), usuario.id);
    await base.deleteFrom('conexion').where('id', '=', id).execute();
    return respuesta.code(204).send();
  });

  app.delete('/api/conexiones/:id/contrasena', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const { id } = await exigirConexion(idDe(peticion), usuario.id);
    await base.updateTable('conexion').set({ contrasena: null }).where('id', '=', id).execute();
    return respuesta.code(204).send();
  });

  /** Lee la estructura de la base. No guarda nada: eso lo decide quien está en el diagrama. */
  app.post('/api/diagramas/:id/leer-base', async (peticion, respuesta): Promise<Lectura> => {
    const usuario = await sesiones.exigir(peticion);
    const diagrama = await exigirDiagrama(base, idDe(peticion), usuario.id, 'editor');
    const { servidores } = await exigirActivas();
    const pedido = leer(pedidoLectura, peticion.body);
    const c = await exigirConexion(pedido.conexion, usuario.id);
    if (c.motor !== diagrama.motor) {
      throw new ErrorApi(409, tr('Esa conexión es de otro motor que el diagrama.'));
    }
    const contrasena =
      pedido.contrasena ??
      (c.contrasena === null ? null : llavero.descifrar(c.contrasena, uso(usuario.id, c)));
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
      const ip = await direccionPermitida(c.servidor, c.puerto, servidores);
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
