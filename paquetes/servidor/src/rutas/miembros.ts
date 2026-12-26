import { cambioMiembro, invitacion, type Miembro, tr } from '@esquemia/nucleo';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { exigirProyecto } from '../acceso.ts';
import { leerAjustes } from '../ajustes.ts';
import { type Contexto, idDe } from '../app.ts';
import { ErrorApi, leer, noEncontrado } from '../errores.ts';
import { HORA, Limitador } from '../seguridad.ts';

export function rutasMiembros(app: FastifyInstance, { base, sesiones, servicios }: Contexto) {
  const limitador = new Limitador();

  const miembroDe = (peticion: FastifyRequest) => {
    const id = Number((peticion.params as { usuario: string }).usuario);
    if (!Number.isSafeInteger(id)) throw noEncontrado();
    return id;
  };

  app.get('/api/proyectos/:id/miembros', async (peticion): Promise<Miembro[]> => {
    const usuario = await sesiones.exigir(peticion);
    const { id } = await exigirProyecto(base, idDe(peticion), usuario.id, 'dueno');
    const filas = await base
      .selectFrom('miembro')
      .innerJoin('usuario', 'usuario.id', 'miembro.usuario_id')
      .select(['usuario.id', 'usuario.nombre', 'usuario.correo', 'miembro.rol', 'miembro.aprueba'])
      .where('miembro.proyecto_id', '=', id)
      .orderBy('miembro.fecha_creacion')
      .orderBy('usuario.id')
      .execute();
    return filas.map((f) => ({ ...f, aprueba: !!f.aprueba }));
  });

  app.post('/api/proyectos/:id/miembros', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const proyecto = await exigirProyecto(base, idDe(peticion), usuario.id, 'dueno');
    const { correo, rol } = leer(invitacion, peticion.body);
    if (correo === usuario.correo) {
      throw new ErrorApi(400, tr('Ese es tu correo: el proyecto ya es tuyo.'), 'correo');
    }
    // La respuesta dice si un correo tiene cuenta: el límite impide probar una lista.
    if (!limitador.intentar(`${usuario.id}`, 30, HORA)) {
      throw new ErrorApi(429, tr('Demasiadas invitaciones. Espera un rato y vuelve a probar.'));
    }
    const cuenta = await base
      .selectFrom('usuario')
      .select(['id', 'correo_verificado'])
      .where('correo', '=', correo)
      .executeTakeFirst();
    // Quien no ha confirmado el correo puede no ser su dueño.
    const { enviar, direccion } = servicios;
    const seVerifica = enviar !== null && (await leerAjustes(base)).verificarCorreo;
    if (!cuenta || (seVerifica && !cuenta.correo_verificado)) {
      throw new ErrorApi(
        404,
        tr('Nadie tiene cuenta aquí con ese correo. Pídele que cree una y vuelve a intentarlo.'),
        'correo',
      );
    }
    const { numInsertedOrUpdatedRows } = await base
      .insertInto('miembro')
      .values({
        proyecto_id: proyecto.id,
        usuario_id: cuenta.id,
        rol,
        fecha_creacion: new Date().toISOString(),
      })
      .onConflict((c) => c.doNothing())
      .executeTakeFirst();
    if (!numInsertedOrUpdatedRows) {
      throw new ErrorApi(409, tr('Ya está en este proyecto.'), 'correo');
    }
    enviar?.({
      para: correo,
      asunto: tr('Compartieron un proyecto contigo en Esquemia'),
      texto: [
        tr('{nombre} ({correo}) te dio acceso al proyecto «{proyectoNombre}», {resto}.', {
          nombre: usuario.nombre,
          correo: usuario.correo,
          proyectoNombre: proyecto.nombre,
          resto:
            rol === 'editor'
              ? tr('y puedes editar sus diagramas')
              : tr('para que veas sus diagramas'),
        }),
        tr('Ábrelo aquí: {urlPublica}/proyectos/{id}', { urlPublica: direccion, id: proyecto.id }),
        tr('Si no te interesa, puedes salir del proyecto desde esa misma página.'),
      ].join('\n\n'),
    }).catch((error) => app.log.error(error, tr('No se pudo enviar un correo')));
    return respuesta.code(201).send({ id: cuenta.id });
  });

  app.patch('/api/proyectos/:id/miembros/:usuario', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const { id } = await exigirProyecto(base, idDe(peticion), usuario.id, 'dueno');
    const { rol, aprueba } = leer(cambioMiembro, peticion.body);
    const { numUpdatedRows } = await base
      .updateTable('miembro')
      // Quien solo ve no aprueba: si vuelve a editar, hay que dárselo otra vez.
      .set({
        rol,
        ...(rol === 'lector'
          ? { aprueba: 0 }
          : aprueba !== undefined && { aprueba: Number(aprueba) }),
      })
      .where('proyecto_id', '=', id)
      .where('usuario_id', '=', miembroDe(peticion))
      .executeTakeFirst();
    if (!numUpdatedRows) throw noEncontrado();
    return respuesta.code(204).send();
  });

  /** El dueño quita a cualquiera; los demás solo pueden salirse. */
  app.delete('/api/proyectos/:id/miembros/:usuario', async (peticion, respuesta) => {
    const usuario = await sesiones.exigir(peticion);
    const quien = miembroDe(peticion);
    const minimo = quien === usuario.id ? 'lector' : 'dueno';
    const { id } = await exigirProyecto(base, idDe(peticion), usuario.id, minimo);
    const { numDeletedRows } = await base
      .deleteFrom('miembro')
      .where('proyecto_id', '=', id)
      .where('usuario_id', '=', quien)
      .executeTakeFirst();
    if (!numDeletedRows) throw noEncontrado();
    return respuesta.code(204).send();
  });
}
