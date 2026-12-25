import { ajustes, cambioNivel, type EstadoAdministracion, tr } from '@esquemia/nucleo';
import type { FastifyInstance } from 'fastify';
import { guardarAjustes, leerAjustes } from '../ajustes.ts';
import { type Contexto, idDe } from '../app.ts';
import { ErrorApi, leer, noEncontrado } from '../errores.ts';
import { DIA } from '../seguridad.ts';
import { aUsuario } from '../sesiones.ts';
import { emitirToken } from '../tokens.ts';

export function rutasAdministracion(
  app: FastifyInstance,
  { base, sesiones, enviar, directorio }: Contexto,
) {
  app.get('/api/administracion', async (peticion): Promise<EstadoAdministracion> => {
    await sesiones.exigirAdministrador(peticion);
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
      .select('hash_contrasena')
      .where('id', '=', id)
      .executeTakeFirst();
    if (!cuenta) throw noEncontrado();
    if (directorio && cuenta.hash_contrasena === null) {
      throw new ErrorApi(409, tr('Esta cuenta entra con la contraseña de su organización.'));
    }
    const token = await emitirToken(base, id, 'recuperar', DIA);
    return { ruta: `/restablecer#token=${token}` };
  });
}
