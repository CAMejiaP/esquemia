import {
  type AntesDeBorrar,
  borradoCuenta,
  cambioContrasena,
  cambioCorreo,
  type EstadoSesion,
  entrada,
  entradaDirectorio,
  type ProyectoCompartido,
  perfil,
  registro,
  restablecer,
  soloCorreo,
  soloToken,
  tr,
  type Usuario,
  union,
} from '@esquemia/nucleo';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { tieneProyectos } from '../acceso.ts';
import { leerAjustes } from '../ajustes.ts';
import type { Contexto } from '../app.ts';
import type { Base } from '../base.ts';
import { entrarConDirectorio, unirADirectorio } from '../cuentas-directorio.ts';
import { ErrorApi, leer } from '../errores.ts';
import { contrasenaCorrecta, crearHashContrasena, DIA, HORA, MINUTO, red } from '../seguridad.ts';
import { empezarAPreparar, porPreparar } from '../servicios.ts';
import { consumirToken, emitirToken } from '../tokens.ts';

const CORREO_OCUPADO = 'Ya hay una cuenta con ese correo.';
const DE_LA_ORGANIZACION =
  'Entras con el usuario de tu organización. El correo y la contraseña se cambian allá.';

export function rutasCuentas(
  app: FastifyInstance,
  {
    base,
    sesiones,
    servicios,
    credenciales,
    laboratorio,
    cupos,
    publica,
    esPublica,
    apartada,
    comprobarRobot,
  }: Contexto,
) {
  const { limitador } = credenciales;
  const limitar = credenciales.limitar.bind(credenciales);

  /** No se espera al servidor de correo: la demora revelaría si la cuenta existe. */
  const mandar = (para: string, asunto: string, parrafos: string[]) => {
    const { enviar } = servicios;
    if (!enviar || !limitador.intentar(`correo|${para}`, 5, HORA)) return;
    enviar({ para, asunto, texto: parrafos.join('\n\n') }).catch((error) =>
      app.log.error(error, tr('No se pudo enviar un correo')),
    );
  };
  const enlace = (ruta: string, token: string) => `${servicios.direccion}${ruta}#token=${token}`;

  const seVerifica = () => servicios.seVerifica();
  /** Donde solo se administra no hay que comprobarlo: ahí no llega cualquiera. */
  const hayFreno = (peticion: FastifyRequest) =>
    comprobarRobot !== null && (!apartada || esPublica(peticion));
  const frenarRobots = async (peticion: FastifyRequest) => {
    if (hayFreno(peticion)) await comprobarRobot?.(peticion.body, peticion.ip);
  };

  const mandarVerificacion = async (usuarioId: number, correo: string) => {
    const token = await emitirToken(base, usuarioId, 'verificar', DIA);
    mandar(correo, tr('Confirma tu correo en Esquemia'), [
      tr('Para terminar de crear tu cuenta, abre este enlace. Vence en 24 horas:'),
      enlace('/confirmar', token),
      tr('Si no creaste una cuenta, ignora este mensaje.'),
    ]);
  };

  const avisarCuentaExistente = (correo: string) =>
    mandar(correo, tr('Ya tienes una cuenta en Esquemia'), [
      tr('Alguien intentó usar este correo para una cuenta nueva, pero ya tienes una.'),
      tr('Si fuiste tú y no recuerdas la contraseña, recupérala aquí: {urlPublica}/recuperar', {
        urlPublica: servicios.direccion,
      }),
      tr('Si no fuiste tú, no tienes que hacer nada.'),
    ]);

  /**
   * Quien conocía la contraseña anterior queda fuera: se cierran las sesiones y se anulan los
   * enlaces, también el que pondría otro correo en la cuenta.
   */
  const guardarContrasena = (usuarioId: number, hash: string) =>
    base.transaction().execute(async (tx) => {
      await tx
        .updateTable('usuario')
        .set({ hash_contrasena: hash })
        .where('id', '=', usuarioId)
        .execute();
      await tx
        .deleteFrom('token_correo')
        .where('usuario_id', '=', usuarioId)
        .where('uso', 'in', ['recuperar', 'cambiar'])
        .execute();
      await tx.deleteFrom('sesion').where('usuario_id', '=', usuarioId).execute();
    });

  app.get('/api/sesion', async (peticion, respuesta): Promise<EstadoSesion> => {
    const alguna = await base.selectFrom('usuario').select('id').limit(1).executeTakeFirst();
    const { registroAbierto } = await leerAjustes(base);
    const usuario = await sesiones.usuario(peticion);
    sesiones.ajustarAviso(peticion, respuesta, usuario !== null);
    const lleno = !(await cupos.hayLugar(await seVerifica()));
    return {
      usuario,
      hayCuentas: alguna !== undefined,
      registroAbierto: alguna ? registroAbierto && !lleno : !esPublica(peticion),
      sinLugar: alguna !== undefined && registroAbierto && lleno,
      hayServidorCorreo: servicios.enviar !== null,
      hayDirectorio: servicios.directorio !== null,
      porPreparar: usuario?.esAdministrador === true && (await porPreparar(base)),
      // Qué hay encendido solo le sirve a quien ya entró.
      motoresDePrueba: usuario ? laboratorio.motores : [],
      conexiones: publica.conexiones,
      turnstile: hayFreno(peticion) ? (publica.turnstile?.sitio ?? null) : null,
      sinCuenta: publica.sinCuenta,
      privacidad: publica.privacidad && {
        ...publica.privacidad,
        turnstile: publica.turnstile !== null,
      },
    };
  });

  app.post('/api/cuenta', async (peticion, respuesta) => {
    const datos = leer(registro, peticion.body);
    limitar(`registro|${red(peticion.ip)}`, 20, HORA);
    await frenarRobots(peticion);
    const verificar = await seVerifica();
    const hash = await crearHashContrasena(datos.contrasena);
    // Se mira antes, y siempre: comparar es lento, y la demora diría si alguien ya lo intentó.
    const previa = await base
      .selectFrom('usuario')
      .select('hash_contrasena')
      .where('correo', '=', datos.correo)
      .executeTakeFirst();
    const laMisma = await contrasenaCorrecta(previa?.hash_contrasena, datos.contrasena);

    const resultado = await base.transaction().execute(async (tx) => {
      const primera = !(await tx.selectFrom('usuario').select('id').limit(1).executeTakeFirst());
      // Aquí adentro: otra cuenta pudo ser la primera, y cerrar el registro, un momento antes.
      // La primera administra, así que en internet no puede ser de quien llegue antes.
      if (primera ? esPublica(peticion) : !(await leerAjustes(tx)).registroAbierto) {
        throw new ErrorApi(
          403,
          tr('El registro está cerrado. Pide acceso a quien administra Esquemia.'),
        );
      }
      await cupos.exigirLugar(tx, verificar);
      const existente = await tx
        .selectFrom('usuario')
        .select([
          'usuario.id',
          'usuario.correo_verificado',
          'usuario.es_administrador',
          'usuario.conecta_bases',
          'usuario.ldap_id',
          'usuario.hash_contrasena',
        ])
        .where('usuario.correo', '=', datos.correo)
        .executeTakeFirst();

      if (existente) {
        // Un registro sin confirmar ni usar no reserva el correo. Si se repite con otra contraseña,
        // no se sabe cuál es de la persona dueña: no vale ninguna, y la elige al confirmar.
        const enUso =
          existente.correo_verificado ||
          existente.es_administrador ||
          existente.conecta_bases ||
          existente.ldap_id !== null ||
          (await tieneProyectos(tx, existente.id));
        if (!verificar || enUso) {
          return { tipo: 'existente' as const };
        }
        await tx
          .updateTable('usuario')
          .set({
            nombre: datos.nombre,
            hash_contrasena:
              laMisma && existente.hash_contrasena === previa?.hash_contrasena ? hash : null,
          })
          .where('id', '=', existente.id)
          .execute();
        await tx.deleteFrom('sesion').where('usuario_id', '=', existente.id).execute();
        return { tipo: 'pendiente' as const, id: existente.id };
      }

      const { id } = await tx
        .insertInto('usuario')
        .values({
          nombre: datos.nombre,
          correo: datos.correo,
          hash_contrasena: hash,
          // La primera cuenta entra sin confirmar, por si el servidor de correo está mal configurado.
          correo_verificado: primera ? 1 : 0,
          es_administrador: primera ? 1 : 0,
          fecha_creacion: new Date().toISOString(),
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      if (primera) await empezarAPreparar(tx);
      return { tipo: primera || !verificar ? ('lista' as const) : ('pendiente' as const), id };
    });

    if (resultado.tipo === 'lista') {
      await sesiones.abrir(respuesta, resultado.id);
      return respuesta.code(201).send({ porConfirmar: false });
    }
    if (resultado.tipo === 'existente') {
      if (!verificar) throw new ErrorApi(409, tr(CORREO_OCUPADO), 'correo');
      avisarCuentaExistente(datos.correo);
    } else {
      await mandarVerificacion(resultado.id, datos.correo);
    }
    return respuesta.code(202).send({ porConfirmar: true });
  });

  app.post('/api/sesion', async (peticion, respuesta) => {
    const { directorio } = servicios;
    const datos = leer(directorio ? entradaDirectorio : entrada, peticion.body);
    const clave = `entrar|${red(peticion.ip)}|${datos.correo}`;
    limitar(`entrar|${red(peticion.ip)}`, 100, 15 * MINUTO);
    limitar(clave, 5, 15 * MINUTO);

    const fila = await base
      .selectFrom('usuario')
      .selectAll()
      .where('correo', '=', datos.correo)
      .executeTakeFirst();
    if (!(await contrasenaCorrecta(fila?.hash_contrasena, datos.contrasena)) || !fila) {
      const persona = await credenciales.identificar(
        peticion.ip,
        { nombre: datos.correo },
        datos.contrasena,
      );
      if (!persona) {
        throw new ErrorApi(
          401,
          directorio
            ? tr('El usuario o la contraseña no son correctos.')
            : tr('El correo o la contraseña no son correctos.'),
        );
      }
      limitador.olvidar(clave);
      const usuario = await entrarConDirectorio(base, persona, await seVerifica(), cupos);
      await sesiones.abrir(respuesta, usuario.id);
      return sesiones.aUsuario(peticion, usuario);
    }
    limitador.olvidar(clave);
    if (!fila.correo_verificado && (await seVerifica())) {
      await mandarVerificacion(fila.id, fila.correo);
      throw new ErrorApi(
        403,
        tr(
          'Falta confirmar tu correo. Te enviamos un enlace nuevo; revisa también el correo no deseado.',
        ),
      );
    }
    await sesiones.abrir(respuesta, fila.id);
    return sesiones.aUsuario(peticion, fila);
  });

  app.delete('/api/sesion', async (peticion, respuesta) => {
    await sesiones.cerrar(peticion, respuesta);
    return respuesta.code(204).send();
  });

  app.delete('/api/sesiones', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    await sesiones.cerrarTodas(usuario.id);
    await sesiones.cerrar(peticion, respuesta);
    return respuesta.code(204).send();
  });

  app.post('/api/cuenta/confirmar', async (peticion) => {
    const { token } = leer(soloToken, peticion.body);
    const verificar = await seVerifica();
    // Si ya no hay lugar, el enlace sigue sirviendo para cuando lo haya.
    const { usuario_id, uso, correo_nuevo, sinContrasena } = await base
      .transaction()
      .execute(async (tx) => {
        const leido = await consumirToken(tx, token, ['verificar', 'cambiar']);
        if (leido.uso !== 'verificar') return { ...leido, sinContrasena: false };
        // Con la verificación apagada ya ocupaba su lugar.
        if (verificar) await cupos.exigirLugar(tx, true);
        const cuenta = await tx
          .updateTable('usuario')
          .set({ correo_verificado: 1 })
          .where('id', '=', leido.usuario_id)
          .returning(['hash_contrasena', 'ldap_id'])
          .executeTakeFirstOrThrow();
        return {
          ...leido,
          sinContrasena: cuenta.hash_contrasena === null && cuenta.ldap_id === null,
        };
      });
    if (uso === 'cambiar' && correo_nuevo) {
      await cambiarCorreo(usuario_id, correo_nuevo, true);
    }
    // Se intentó crear más de una vez, con contraseñas distintas: la elige quien abrió el correo.
    const elegir = sinContrasena ? await emitirToken(base, usuario_id, 'recuperar', HORA) : null;
    return { elegir };
  });

  app.post('/api/cuenta/recuperar', async (peticion, respuesta) => {
    const { correo } = leer(soloCorreo, peticion.body);
    limitar(`recuperar|${red(peticion.ip)}`, 20, HORA);
    await frenarRobots(peticion);
    if (!servicios.enviar) {
      throw new ErrorApi(
        409,
        tr('Esta instalación no envía correos. Pide un enlace a quien administra Esquemia.'),
      );
    }
    const fila = await base
      .selectFrom('usuario')
      .select(['id', 'hash_contrasena', 'ldap_id'])
      .where('correo', '=', correo)
      .executeTakeFirst();
    if (fila && servicios.directorio && fila.hash_contrasena === null && fila.ldap_id !== null) {
      mandar(correo, tr('Tu contraseña de Esquemia es la de tu organización'), [
        tr('Alguien pidió recuperar la contraseña de tu cuenta de Esquemia.'),
        tr(DE_LA_ORGANIZACION),
      ]);
    } else if (fila) {
      const token = await emitirToken(base, fila.id, 'recuperar', HORA);
      mandar(correo, tr('Recupera tu contraseña de Esquemia'), [
        tr('Para elegir una contraseña nueva, abre este enlace. Vence en una hora:'),
        enlace('/restablecer', token),
        tr('Si no lo pediste, ignora este mensaje: tu contraseña sigue igual.'),
      ]);
    }
    return respuesta.code(202).send();
  });

  app.post('/api/cuenta/restablecer', async (peticion, respuesta) => {
    const datos = leer(restablecer, peticion.body);
    limitar(`restablecer|${red(peticion.ip)}`, 20, HORA);
    const hash = await crearHashContrasena(datos.contrasena);
    const { usuario_id } = await consumirToken(base, datos.token, ['recuperar']);
    await guardarContrasena(usuario_id, hash);
    return respuesta.code(204).send();
  });

  app.patch('/api/cuenta', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const { nombre } = leer(perfil, peticion.body);
    await base.updateTable('usuario').set({ nombre }).where('id', '=', usuario.id).execute();
    return respuesta.code(204).send();
  });

  app.post('/api/cuenta/contrasena', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const datos = leer(cambioContrasena, peticion.body);
    if (!usuario.conContrasena) throw new ErrorApi(409, tr(DE_LA_ORGANIZACION));
    await credenciales.exigir(peticion.ip, usuario.id, datos.actual, 'actual');
    await guardarContrasena(usuario.id, await crearHashContrasena(datos.nueva));
    await sesiones.abrir(respuesta, usuario.id);
    return respuesta.code(204).send();
  });

  /** Desde entonces se entra a la cuenta con cualquiera de las dos contraseñas. */
  app.post('/api/cuenta/directorio', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const datos = leer(union, peticion.body);
    if (!servicios.directorio)
      throw new ErrorApi(409, tr('Esta instalación no usa un directorio.'));
    if (!usuario.conContrasena) throw new ErrorApi(409, tr(DE_LA_ORGANIZACION));
    await credenciales.exigir(peticion.ip, usuario.id, datos.contrasena, 'contrasena');
    limitar(`unir|${usuario.id}`, 10, 15 * MINUTO);
    const persona = await credenciales.identificar(
      peticion.ip,
      { nombre: datos.usuario },
      datos.contrasenaDirectorio,
    );
    if (!persona) {
      throw new ErrorApi(
        400,
        tr('El usuario o la contraseña de tu organización no son correctos.'),
        'usuario',
      );
    }
    await unirADirectorio(base, usuario.id, persona);
    return respuesta.code(204).send();
  });

  const cambiarCorreo = async (usuarioId: number, correo: string, verificado: boolean) => {
    const anterior = await base.transaction().execute(async (tx) => {
      const ocupado = await tx
        .selectFrom('usuario')
        .select('id')
        .where('correo', '=', correo)
        .where('id', '!=', usuarioId)
        .executeTakeFirst();
      if (ocupado) throw new ErrorApi(409, tr(CORREO_OCUPADO), 'correo');
      const fila = await tx
        .selectFrom('usuario')
        .select('correo')
        .where('id', '=', usuarioId)
        .executeTakeFirstOrThrow();
      await tx
        .updateTable('usuario')
        .set({ correo, correo_verificado: verificado ? 1 : 0 })
        .where('id', '=', usuarioId)
        .execute();
      // Los enlaces que ya se enviaron al correo anterior dejan de servir.
      await tx.deleteFrom('token_correo').where('usuario_id', '=', usuarioId).execute();
      return fila.correo;
    });
    mandar(anterior, tr('Cambió el correo de tu cuenta de Esquemia'), [
      tr('Tu cuenta ahora usa {correo}.', { correo }),
      tr('Si no fuiste tú, avisa a quien administra Esquemia.'),
    ]);
  };

  app.post('/api/cuenta/correo', async (peticion) => {
    const usuario = await sesiones.exigir(peticion);
    const datos = leer(cambioCorreo, peticion.body);
    if (!usuario.conContrasena) throw new ErrorApi(409, tr(DE_LA_ORGANIZACION));
    await credenciales.exigir(peticion.ip, usuario.id, datos.contrasena, 'contrasena');
    if (datos.correo === usuario.correo) {
      throw new ErrorApi(400, tr('Ese ya es tu correo.'), 'correo');
    }
    if (!(await seVerifica())) {
      await cambiarCorreo(usuario.id, datos.correo, false);
      return { porConfirmar: false };
    }
    // Una cuenta no sirve para escribirle a quien sea: el límite de cada correo no lo impide.
    limitar(`correo-nuevo|${usuario.id}`, 5, HORA);
    const ocupado = await base
      .selectFrom('usuario')
      .select('id')
      .where('correo', '=', datos.correo)
      .executeTakeFirst();
    if (ocupado) {
      avisarCuentaExistente(datos.correo);
    } else {
      const token = await emitirToken(base, usuario.id, 'cambiar', DIA, datos.correo);
      mandar(datos.correo, tr('Confirma tu nuevo correo en Esquemia'), [
        tr('Para usar este correo en tu cuenta, abre este enlace. Vence en 24 horas:'),
        enlace('/confirmar', token),
        tr('Si no lo pediste, ignora este mensaje.'),
      ]);
    }
    return { porConfirmar: true };
  });

  /** Proyectos suyos que también usan otras personas. */
  const compartidosDe = async (
    conexion: Base,
    usuarioId: number,
  ): Promise<ProyectoCompartido[]> => {
    const filas = await conexion
      .selectFrom('proyecto')
      .innerJoin('miembro', 'miembro.proyecto_id', 'proyecto.id')
      .innerJoin('usuario', 'usuario.id', 'miembro.usuario_id')
      .select(['proyecto.id as proyecto_id', 'proyecto.nombre as proyecto_nombre'])
      .select(['usuario.id', 'usuario.nombre', 'usuario.correo', 'miembro.rol', 'miembro.aprueba'])
      .where('proyecto.usuario_id', '=', usuarioId)
      .orderBy('proyecto.nombre')
      // Primero quienes ya editan: son la mejor opción para quedarse con el proyecto.
      .orderBy('miembro.rol')
      .orderBy('miembro.fecha_creacion')
      .execute();
    return [...Map.groupBy(filas, (f) => f.proyecto_id)].map(([id, grupo]) => ({
      id,
      nombre: grupo[0]?.proyecto_nombre ?? '',
      miembros: grupo.map((f) => ({
        id: f.id,
        nombre: f.nombre,
        correo: f.correo,
        rol: f.rol,
        aprueba: !!f.aprueba,
      })),
    }));
  };

  const sinEsta = async (conexion: Base, usuario: Usuario) => {
    const todas = await conexion
      .selectFrom('usuario')
      .select(['id', 'es_administrador', 'ldap_administra'])
      .execute();
    const otras = todas.filter((o) => o.id !== usuario.id);
    // No lo dice la sesión: por la dirección pública nadie administra.
    const administra = todas.some((o) => o.id === usuario.id && o.es_administrador);
    // Las que administran por su grupo no cuentan: el directorio puede quitarles el rol.
    const queda = otras.some((o) => o.es_administrador && !o.ldap_administra);
    return {
      ultimaCuenta: otras.length === 0,
      unicaAdministradora: administra && otras.length > 0 && !queda,
    };
  };

  app.get('/api/cuenta/borrar', async (peticion): Promise<AntesDeBorrar> => {
    const usuario = await sesiones.exigir(peticion);
    return {
      compartidos: await compartidosDe(base, usuario.id),
      ...(await sinEsta(base, usuario)),
    };
  });

  app.post('/api/cuenta/borrar', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const { contrasena, proyectos } = leer(borradoCuenta, peticion.body);
    await credenciales.exigir(peticion.ip, usuario.id, contrasena, 'contrasena');
    await base.transaction().execute(async (tx) => {
      if ((await sinEsta(tx, usuario)).unicaAdministradora) {
        throw new ErrorApi(
          409,
          tr('Eres la única cuenta administradora fija. Nombra a otra antes de borrarla.'),
        );
      }
      for (const { id, nombre, miembros } of await compartidosDe(tx, usuario.id)) {
        const decision = proyectos.find((p) => p.id === id);
        const { pasarA } = decision ?? {};
        // Pudo compartirse, o cambiar de miembros, con la pantalla de borrar ya abierta.
        if (!decision || (pasarA && !miembros.some((m) => m.id === pasarA))) {
          throw new ErrorApi(
            409,
            tr('Vuelve a elegir qué pasa con «{nombre}»: cambió con quién se comparte.', {
              nombre,
            }),
          );
        }
        if (!pasarA) continue;
        await cupos.cuidarCuenta(
          tx,
          pasarA,
          () =>
            tx.updateTable('proyecto').set({ usuario_id: pasarA }).where('id', '=', id).execute(),
          false,
        );
        await tx
          .deleteFrom('miembro')
          .where('proyecto_id', '=', id)
          .where('usuario_id', '=', pasarA)
          .execute();
      }
      await tx.deleteFrom('usuario').where('id', '=', usuario.id).execute();
    });
    await sesiones.cerrar(peticion, respuesta);
    return respuesta.code(204).send();
  });
}
