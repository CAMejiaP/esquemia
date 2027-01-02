import {
  ajustes,
  cambioNivel,
  datosCorreo,
  type EstadoAdministracion,
  type EstadoServicios,
  guardarCorreo,
  guardarDirectorio,
  type PruebaDirectorio,
  probarDirectorio,
  quitarServicio,
  tr,
} from '@esquemia/nucleo';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { guardarAjustes, leerAjustes } from '../ajustes.ts';
import { type Contexto, idDe } from '../app.ts';
import { ErrorApi, leer, noEncontrado } from '../errores.ts';
import { DIA, MINUTO } from '../seguridad.ts';
import { porPreparar, terminarDePreparar } from '../servicios.ts';
import { aUsuario } from '../sesiones.ts';
import { emitirToken } from '../tokens.ts';

export function rutasAdministracion(
  app: FastifyInstance,
  { base, sesiones, servicios, credenciales, cupos, publica, apartada }: Contexto,
) {
  app.get('/api/administracion', async (peticion): Promise<EstadoAdministracion> => {
    await sesiones.exigirAdministrador(peticion);
    const { directorio, enviar } = servicios;
    const filas = await base
      .selectFrom('usuario')
      .selectAll()
      .select((e) =>
        e
          .selectFrom('proyecto')
          .whereRef('proyecto.usuario_id', '=', 'usuario.id')
          .select((p) => p.fn.countAll<number>().as('n'))
          .as('proyectos'),
      )
      .select((e) =>
        e
          .selectFrom('conexion')
          .whereRef('conexion.usuario_id', '=', 'usuario.id')
          .select((c) => c.fn.countAll<number>().as('n'))
          .as('conexiones'),
      )
      .orderBy('id')
      .execute();
    // Las que administran por su grupo no cuentan: el directorio puede quitarles el nivel.
    const fijas = filas.filter((f) => f.es_administrador && !f.ldap_administra);
    return {
      cuentas: filas.map((f) => ({
        ...aUsuario(f),
        correoVerificado: f.correo_verificado === 1,
        fechaCreacion: f.fecha_creacion,
        proyectos: f.proyectos ?? 0,
        administraPorGrupo: directorio !== null && f.ldap_administra === 1,
        conectaPorGrupo: directorio !== null && f.ldap_conecta === 1,
        unicaAdministradora: f.es_administrador === 1 && !fijas.some((o) => o.id !== f.id),
        conexiones: f.conexiones ?? 0,
      })),
      ajustes: await leerAjustes(base),
      hayServidorCorreo: enviar !== null,
      maximoCuentas: publica.maximoCuentas,
      sinLugar: !(await cupos.hayLugar(await servicios.seVerifica())),
    };
  });

  app.put('/api/administracion/ajustes', async (peticion, respuesta) => {
    await sesiones.exigirAdministrador(peticion);
    await guardarAjustes(base, leer(ajustes, peticion.body));
    return respuesta.code(204).send();
  });

  /**
   * El directorio recibe las contraseñas de todo el mundo, y el correo, los enlaces para cambiarlas.
   * Por eso no basta con una sesión abierta, salvo al preparar una instalación nueva.
   */
  const confirmar = async (peticion: FastifyRequest, contrasena: string) => {
    const usuario = await sesiones.exigirAdministrador(peticion);
    if (await porPreparar(base)) return;
    await credenciales.exigir(peticion.ip, usuario.id, contrasena, 'contrasena');
  };

  app.delete('/api/administracion/preparar', async (peticion, respuesta) => {
    await sesiones.exigirAdministrador(peticion);
    await terminarDePreparar(base);
    return respuesta.code(204).send();
  });

  app.get('/api/administracion/servicios', async (peticion): Promise<EstadoServicios> => {
    await sesiones.exigirAdministrador(peticion);
    return servicios.estado();
  });

  app.put('/api/administracion/directorio', async (peticion, respuesta) => {
    await sesiones.exigirAdministrador(peticion);
    const { contrasena, ...datos } = leer(guardarDirectorio, peticion.body);
    await confirmar(peticion, contrasena);
    await servicios.guardarDirectorio(datos);
    return respuesta.code(204).send();
  });

  app.put('/api/administracion/correo', async (peticion, respuesta) => {
    await sesiones.exigirAdministrador(peticion);
    const { contrasena, verificarCorreo, ...datos } = leer(guardarCorreo, peticion.body);
    await confirmar(peticion, contrasena);
    await servicios.guardarCorreo(datos);
    await guardarAjustes(base, { ...(await leerAjustes(base)), verificarCorreo });
    return respuesta.code(204).send();
  });

  for (const cual of ['directorio', 'correo'] as const) {
    app.post(`/api/administracion/${cual}/quitar`, async (peticion, respuesta) => {
      await sesiones.exigirAdministrador(peticion);
      const { contrasena } = leer(quitarServicio, peticion.body);
      await confirmar(peticion, contrasena);
      await servicios.quitar(cual);
      return respuesta.code(204).send();
    });
  }

  app.post('/api/administracion/directorio/probar', async (peticion): Promise<PruebaDirectorio> => {
    const usuario = await sesiones.exigirAdministrador(peticion);
    const { persona, ...datos } = leer(probarDirectorio, peticion.body);
    credenciales.limitar(`probar|${usuario.id}`, 30, 15 * MINUTO);
    return { persona: await servicios.probarDirectorio(datos, persona) };
  });

  /** Siempre al correo de quien la pide. */
  app.post('/api/administracion/correo/probar', async (peticion, respuesta) => {
    const usuario = await sesiones.exigirAdministrador(peticion);
    const datos = leer(datosCorreo, peticion.body);
    credenciales.limitar(`probar|${usuario.id}`, 30, 15 * MINUTO);
    await servicios.probarCorreo(datos, {
      para: usuario.correo,
      asunto: tr('Prueba de correo de Esquemia'),
      texto: tr('Si lees esto, Esquemia ya puede enviar correos.'),
    });
    return respuesta.code(204).send();
  });

  app.patch('/api/administracion/cuentas/:id', async (peticion, respuesta) => {
    await sesiones.exigirAdministrador(peticion);
    const id = idDe(peticion);
    const { directorio } = servicios;
    const { nivel, borrarConexiones } = leer(cambioNivel, peticion.body);
    await base.transaction().execute(async (tx) => {
      const cuenta = await tx
        .selectFrom('usuario')
        .select(['ldap_administra', 'ldap_conecta'])
        .where('id', '=', id)
        .executeTakeFirst();
      if (!cuenta) throw noEncontrado();
      if (directorio && cuenta.ldap_administra) {
        throw new ErrorApi(409, tr('Administra por su grupo del directorio. Cámbialo allá.'));
      }
      if (directorio && cuenta.ldap_conecta && nivel === 'usuario') {
        throw new ErrorApi(409, tr('Conecta bases por su grupo del directorio. Cámbialo allá.'));
      }
      await tx
        .updateTable('usuario')
        .set({
          es_administrador: nivel === 'administra' ? 1 : 0,
          ldap_administra: 0,
          conecta_bases: nivel === 'conecta' || (directorio && cuenta.ldap_conecta) ? 1 : 0,
          ...(!directorio && { ldap_conecta: 0 }),
        })
        .where('id', '=', id)
        .execute();
      if (nivel === 'usuario' && borrarConexiones) {
        await tx.deleteFrom('conexion').where('usuario_id', '=', id).execute();
      }
      const queda = await tx
        .selectFrom('usuario')
        .select('id')
        .where('es_administrador', '=', 1)
        // Las que administran por su grupo no cuentan: el directorio puede quitarles el nivel.
        .where('ldap_administra', '=', 0)
        .limit(1)
        .executeTakeFirst();
      if (!queda) {
        throw new ErrorApi(
          409,
          tr('Debe quedar al menos una cuenta administradora que no dependa del directorio.'),
        );
      }
    });
    return respuesta.code(204).send();
  });

  /** Para instalaciones sin correo: quien administra copia el enlace y lo entrega por su cuenta. */
  app.post('/api/administracion/cuentas/:id/enlace', async (peticion) => {
    await sesiones.exigirAdministrador(peticion);
    const id = idDe(peticion);
    const cuenta = await base
      .selectFrom('usuario')
      .select(['hash_contrasena', 'ldap_id'])
      .where('id', '=', id)
      .executeTakeFirst();
    if (!cuenta) throw noEncontrado();
    if (servicios.directorio && cuenta.hash_contrasena === null && cuenta.ldap_id !== null) {
      throw new ErrorApi(409, tr('Esta cuenta entra con la contraseña de su organización.'));
    }
    const token = await emitirToken(base, id, 'recuperar', DIA);
    // Quien administra está en otra dirección, a la que esa persona no llega.
    const direccion = apartada ? servicios.direccion : null;
    return { ruta: `/restablecer#token=${token}`, direccion };
  });
}
