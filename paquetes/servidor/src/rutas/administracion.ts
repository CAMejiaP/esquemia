import { ajustes, type EstadoAdministracion, rol } from '@esquemia/nucleo';
import type { FastifyInstance } from 'fastify';
import { guardarAjustes, leerAjustes } from '../ajustes.ts';
import { type Contexto, idDe } from '../app.ts';
import { ErrorApi, leer, noEncontrado } from '../errores.ts';
import { DIA } from '../seguridad.ts';
import { aUsuario } from '../sesiones.ts';
import { emitirToken } from '../tokens.ts';

export function rutasAdministracion(app: FastifyInstance, { base, sesiones, enviar }: Contexto) {
  app.get('/api/administracion', async (peticion): Promise<EstadoAdministracion> => {
    await sesiones.exigirAdministrador(peticion);
    const filas = await base
      .selectFrom('usuario')
      .select(['id', 'nombre', 'correo', 'es_administrador', 'correo_verificado', 'fecha_creacion'])
      .select((e) =>
        e
          .selectFrom('proyecto')
          .whereRef('proyecto.usuario_id', '=', 'usuario.id')
          .select((p) => p.fn.countAll<number>().as('n'))
          .as('proyectos'),
      )
      .orderBy('id')
      .execute();
    return {
      cuentas: filas.map((f) => ({
        ...aUsuario(f),
        correoVerificado: f.correo_verificado === 1,
        fechaCreacion: f.fecha_creacion,
        proyectos: f.proyectos ?? 0,
      })),
      ajustes: await leerAjustes(base),
      hayServidorCorreo: enviar !== null,
    };
  });

  app.put('/api/administracion/ajustes', async (peticion, respuesta) => {
    await sesiones.exigirAdministrador(peticion);
    await guardarAjustes(base, leer(ajustes, peticion.body));
    return respuesta.code(204).send();
  });

  app.patch('/api/administracion/cuentas/:id', async (peticion, respuesta) => {
    await sesiones.exigirAdministrador(peticion);
    const id = idDe(peticion);
    const { esAdministrador } = leer(rol, peticion.body);
    await base.transaction().execute(async (tx) => {
      const cambio = await tx
        .updateTable('usuario')
        .set({ es_administrador: esAdministrador ? 1 : 0 })
        .where('id', '=', id)
        .executeTakeFirst();
      if (!cambio.numUpdatedRows) throw noEncontrado();
      const queda = await tx
        .selectFrom('usuario')
        .select('id')
        .where('es_administrador', '=', 1)
        .limit(1)
        .executeTakeFirst();
      if (!queda) throw new ErrorApi(409, 'Debe quedar al menos una cuenta administradora.');
    });
    return respuesta.code(204).send();
  });

  /** Para instalaciones sin correo: quien administra copia el enlace y lo entrega por su cuenta. */
  app.post('/api/administracion/cuentas/:id/enlace', async (peticion) => {
    await sesiones.exigirAdministrador(peticion);
    const id = idDe(peticion);
    const cuenta = await base
      .selectFrom('usuario')
      .select('id')
      .where('id', '=', id)
      .executeTakeFirst();
    if (!cuenta) throw noEncontrado();
    const token = await emitirToken(base, id, 'recuperar', DIA);
    return { ruta: `/restablecer#token=${token}` };
  });
}
