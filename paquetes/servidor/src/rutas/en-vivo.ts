import {
  aplicarParche,
  type ContenidoDiagrama,
  contenidoDiagrama,
  diferencia,
  envioCambio,
  estaVacio,
  formaDiagrama,
  normalizar,
  type PuestaAlDia,
  presencia,
  tr,
  type Usuario,
  VERSION_FORMATO,
} from '@esquemia/nucleo';
import type { FastifyInstance } from 'fastify';
import { exigirDiagrama, marcarModificado } from '../acceso.ts';
import { type Contexto, idDe } from '../app.ts';
import { ErrorApi, leer, noEncontrado } from '../errores.ts';
import { Salas } from '../salas.ts';
import { MINUTO } from '../seguridad.ts';
import { anotarVersion } from '../versiones.ts';

/** Mensajes de presencia por segundo. El editor manda como mucho 20. */
const MAXIMO_PRESENCIA = 40;
/** Pestañas en vivo de una misma cuenta. */
const MAXIMO_CONEXIONES = 50;

export function rutasEnVivo(app: FastifyInstance, { base, sesiones }: Contexto) {
  const salas = new Salas();

  const leerGuardado = async (id: number) => {
    const fila = await base
      .selectFrom('diagrama')
      .select(['revision', 'contenido'])
      .where('id', '=', id)
      .executeTakeFirst();
    if (!fila) throw noEncontrado();
    const { revision } = fila;
    const contenido: ContenidoDiagrama =
      salas.contenido(id, revision) ?? JSON.parse(fila.contenido);
    return { revision, contenido };
  };

  app.get('/api/diagramas/:id/cambios', async (peticion): Promise<PuestaAlDia> => {
    const usuario = await sesiones.exigir(peticion);
    const { id } = await exigirDiagrama(base, idDe(peticion), usuario.id, 'lector');
    const desde = Number((peticion.query as { desde?: string }).desde);
    const guardado = await leerGuardado(id);
    return salas.faltan(id, desde, guardado.revision) ?? guardado;
  });

  /** Aplica un cambio sobre lo último guardado, y contesta con todo lo que le faltaba a quien lo envía. */
  app.post(
    '/api/diagramas/:id/cambios',
    { bodyLimit: 10 * 1024 * 1024 },
    async (peticion): Promise<PuestaAlDia> => {
      const usuario = await sesiones.exigir(peticion);
      const { id, proyecto_id } = await exigirDiagrama(base, idDe(peticion), usuario.id, 'editor');
      const { desde, envio, parche, aparte } = leer(envioCambio, peticion.body);

      return salas.enTurno(id, async () => {
        // Pudo perder el acceso mientras esperaba su turno.
        await exigirDiagrama(base, id, usuario.id, 'editor');
        const { revision, contenido: actual } = await leerGuardado(id);
        const alDia = () => salas.faltan(id, desde, revision) ?? { revision, contenido: actual };
        if (salas.yaLlego(id, envio)) return alDia();
        // La forma se comprueba antes de reparar nada: el cambio puede traer cualquier cosa.
        const forma = formaDiagrama.safeParse(aplicarParche(actual, parche));
        const mezclado = forma.success
          ? contenidoDiagrama.safeParse(normalizar(forma.data))
          : forma;
        if (!mezclado.success) {
          throw new ErrorApi(
            422,
            mezclado.error.issues[0]?.message ?? tr('Ese cambio no se puede aplicar.'),
          );
        }
        const contenido = mezclado.data;
        if (contenido.motor !== actual.motor) {
          throw new ErrorApi(422, tr('El motor de un diagrama no se puede cambiar.'));
        }
        const cambio = {
          revision: revision + 1,
          envio,
          // Lo que de verdad cambió: con esto todos llegan exactamente a lo guardado.
          parche: diferencia(actual, contenido),
        };
        if (estaVacio(cambio.parche)) return alDia();
        const ahora = new Date().toISOString();
        await base.transaction().execute(async (tx) => {
          await tx
            .updateTable('diagrama')
            .set({
              contenido: JSON.stringify(contenido),
              version_formato: VERSION_FORMATO,
              revision: cambio.revision,
              fecha_modificacion: ahora,
            })
            .where('id', '=', id)
            .execute();
          await anotarVersion(tx, id, contenido, ahora, aparte);
          await marcarModificado(tx, proyecto_id, ahora);
        });
        salas.anotar(id, cambio, contenido);
        if (desde === revision) return { cambios: [cambio] };
        return salas.faltan(id, desde, cambio.revision) ?? { revision: cambio.revision, contenido };
      });
    },
  );

  // Las rutas con WebSocket se registran cuando su complemento ya cargó.
  app.register(async (vivo) => {
    const quienes = new WeakMap<object, Usuario>();
    vivo.get(
      '/api/diagramas/:id/en-vivo',
      {
        websocket: true,
        preValidation: async (peticion) => {
          const usuario = await sesiones.exigir(peticion);
          await exigirDiagrama(base, idDe(peticion), usuario.id, 'lector');
          quienes.set(peticion, usuario);
        },
      },
      async (socket, peticion) => {
        const usuario = quienes.get(peticion);
        if (!usuario) return socket.close();
        let segundo = 0;
        let mensajes = 0;
        // Se escucha antes de esperar a la base: lo que llegue mientras tanto se perdería.
        const entrando = salas.enTurno(idDe(peticion), async () => {
          const d = await exigirDiagrama(base, idDe(peticion), usuario.id, 'lector');
          if (salas.abiertas(usuario.id) >= MAXIMO_CONEXIONES) {
            throw new ErrorApi(429, tr('Tienes demasiados diagramas abiertos.'));
          }
          return socket.readyState === socket.OPEN
            ? salas.entrar(d.id, d.revision, {
                usuario: usuario.id,
                nombre: usuario.nombre,
                rol: d.rol,
                socket,
                comprobar: async () => {
                  const sigue = await sesiones.usuario(peticion);
                  if (!sigue) return null;
                  return exigirDiagrama(base, d.id, sigue.id, 'lector').then(
                    ({ rol }) => rol,
                    () => null,
                  );
                },
              })
            : null;
        });
        entrando.catch(() => socket.close());
        socket.on('error', () => socket.terminate());
        socket.on('close', async () => {
          const conexion = await entrando.catch(() => null);
          if (conexion) salas.salir(idDe(peticion), conexion);
        });
        socket.on('pong', async () => {
          const conexion = await entrando.catch(() => null);
          if (conexion) conexion.viva = true;
        });
        socket.on('message', async (texto) => {
          const ahora = Math.floor(Date.now() / 1000);
          if (ahora !== segundo) [segundo, mensajes] = [ahora, 0];
          if (++mensajes > MAXIMO_PRESENCIA) return;
          let datos: unknown;
          try {
            datos = JSON.parse(texto.toString());
          } catch {
            return;
          }
          const leida = presencia.safeParse(datos);
          const conexion = await entrando.catch(() => null);
          if (leida.success && conexion) salas.mostrar(idDe(peticion), conexion, leida.data);
        });
      },
    );
  });

  // Quitar a alguien, cambiarle el rol, borrar algo o cerrar una sesión tiene efecto al momento.
  app.addHook('onResponse', async (peticion, respuesta) => {
    if (peticion.method === 'GET' || peticion.url.endsWith('/cambios')) return;
    // Lo que se rechazó no cambió nada, y cualquiera puede enviarlo sin tener cuenta.
    if (respuesta.statusCode >= 400) return;
    await salas.revisar();
  });
  const latido = setInterval(() => {
    salas.latir();
    salas
      .revisar()
      .catch((error) => app.log.error(error, tr('No se pudo revisar quién está dentro')));
  }, MINUTO / 2);
  app.addHook('onClose', async () => clearInterval(latido));
}
