import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { conPruebaRobot, MAXIMO_TRAER, TRAIDO, tr } from '@esquemia/nucleo';
import cookies from '@fastify/cookie';
import estaticos from '@fastify/static';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyRequest, type FastifyServerOptions } from 'fastify';
import type { Base } from './base.ts';
import { type ConfigPublica, SIN_LIMITES } from './config.ts';
import { Credenciales } from './credenciales.ts';
import { Cupos } from './cupos.ts';
import { Documentos } from './documentos.ts';
import { ErrorApi, noEncontrado } from './errores.ts';
import { enIdiomaDe, idiomaPorPeticion } from './idioma.ts';
import { Lecturas } from './lecturas.ts';
import type { Llavero } from './llavero.ts';
import { Laboratorio } from './pruebas/laboratorio.ts';
import { Revisor } from './revisor.ts';
import { type ComprobarRobot, crearComprobacion, ORIGEN_TURNSTILE } from './robots.ts';
import { rutasAdministracion } from './rutas/administracion.ts';
import { rutasConexiones } from './rutas/conexiones.ts';
import { rutasCopia } from './rutas/copia.ts';
import { rutasCuentas } from './rutas/cuentas.ts';
import { rutasEnVivo } from './rutas/en-vivo.ts';
import { rutasMiembros } from './rutas/miembros.ts';
import { rutasPropuestas } from './rutas/propuestas.ts';
import { rutasProyectos } from './rutas/proyectos.ts';
import { rutasPruebas } from './rutas/pruebas.ts';
import { Servicios } from './servicios.ts';
import { dondeAvisar, Sesiones } from './sesiones.ts';

/** Aquí se elige qué traer de la versión sin cuenta, y aquí lo manda ella. */
const TRAER = '/traer';
const WEB = join(import.meta.dirname, '..', '..', 'web', 'dist');

const CABECERAS = {
  // Los estilos en línea los usan React Flow y los colores de las tablas.
  'content-security-policy': [
    "default-src 'self'",
    // Los motores que corren en el navegador para probar son WebAssembly, no JavaScript suelto.
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  // Las dos juntas aíslan la página: sin eso, MySQL y MariaDB no pueden correr en el navegador.
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-embedder-policy': 'require-corp',
  'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'camera=(), geolocation=(), microphone=()',
  'referrer-policy': 'same-origin',
  'x-content-type-options': 'nosniff',
};

/**
 * Lo que corre aparte para probar o revisar código: el de otra persona, si el proyecto es compartido,
 * y programas que Esquemia no escribió. Solo puede pedir sus propios archivos: ni la API, con la
 * sesión de quien lo ejecuta, ni nada de internet.
 */
const APARTE = /^\/(motores\/|assets\/[\w.-]*\.worker-)/;
const soloSusArchivos = (servidores: string[]) => {
  const suyos = servidores
    .filter((x) => /^[\w.:[\]-]+$/.test(x))
    .flatMap((x) => [`${x}/motores/`, `${x}/assets/`]);
  return `${CABECERAS['content-security-policy']}; connect-src ${suyos.join(' ') || "'none'"}`;
};

/** Turnstile es lo único que se carga de otro sitio, y solo si se configuró. */
const conTurnstile = (csp: string) =>
  `${csp.replace("'wasm-unsafe-eval'", `$& ${ORIGEN_TURNSTILE}`)}; frame-src ${ORIGEN_TURNSTILE}`;

export interface Contexto {
  base: Base;
  sesiones: Sesiones;
  credenciales: Credenciales;
  /** El directorio y el correo. Pueden cambiar en cualquier momento: no se guardan aparte. */
  servicios: Servicios;
  llavero: Llavero;
  lecturas: Lecturas;
  revisor: Revisor;
  documentos: Documentos;
  /** Sin motores cuando la instalación no encendió ninguno para probar. */
  laboratorio: Laboratorio;
  cupos: Cupos;
  publica: ConfigPublica;
  /** Nulo si no se configuró. */
  comprobarRobot: ComprobarRobot | null;
  /** Si solo se administra por otro puerto. */
  apartada: boolean;
  /** Llegó por el puerto público de una instalación que se administra por otro. */
  esPublica: (peticion: FastifyRequest) => boolean;
}

export interface OpcionesApp {
  base: Base;
  llavero: Llavero;
  servicios?: Servicios;
  urlPublica?: string | null;
  /** Vacía, no limita. */
  servidoresPermitidos?: string[];
  laboratorio?: Laboratorio;
  publica?: Partial<ConfigPublica>;
  comprobarRobot?: ComprobarRobot;
  /** Dice cuáles peticiones llegan por el puerto público, si se administra por otro. */
  esPublica?: Contexto['esPublica'];
  fastify?: FastifyServerOptions;
}

export function idDe(peticion: FastifyRequest, parametro = 'id'): number {
  const id = Number((peticion.params as Record<string, string>)[parametro]);
  if (!Number.isSafeInteger(id)) throw noEncontrado();
  return id;
}

function comprobarOrigen(origen: string, host: string | undefined, urlPublica: string | null) {
  if (origen === urlPublica) return;
  const url = URL.canParse(origen) ? new URL(origen) : null;
  // La cookie de una instalación con HTTPS no se guarda sin HTTPS: se entraría sin quedar dentro.
  if (
    urlPublica?.startsWith('https:') &&
    url?.protocol === 'http:' &&
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  ) {
    throw new ErrorApi(
      403,
      tr('Esta dirección no es segura. Entra desde {urlPublica}', { urlPublica }),
    );
  }
  if (url?.host !== host) {
    throw new ErrorApi(
      403,
      tr('La petición viene de otra dirección. Si usas un proxy, configura URL_PUBLICA.'),
    );
  }
}

export function crearApp({
  base,
  llavero,
  urlPublica = null,
  servicios = new Servicios({ base, llavero, urlPublica }),
  servidoresPermitidos = [],
  laboratorio = new Laboratorio({}),
  publica: opcionesPublica = {},
  comprobarRobot,
  esPublica,
  fastify = {},
}: OpcionesApp) {
  const app = Fastify(fastify);
  const publica = { ...SIN_LIMITES, ...opcionesPublica };
  const { turnstile } = publica;
  const aviso = dondeAvisar(urlPublica, publica.sinCuenta);
  if (!aviso) publica.sinCuenta = null;
  const origenSinCuenta = publica.sinCuenta && new URL(publica.sinCuenta).origin;
  const lecturas = new Lecturas(llavero, servidoresPermitidos, publica.conexiones);
  const cupos = new Cupos(base, publica);
  const llegaDeFuera = esPublica ?? (() => false);
  const contexto: Contexto = {
    base,
    llavero,
    servicios,
    credenciales: new Credenciales(base, servicios, app.log),
    lecturas,
    revisor: new Revisor(base, lecturas, cupos),
    documentos: new Documentos(base, cupos),
    laboratorio,
    sesiones: new Sesiones(base, urlPublica?.startsWith('https:') ?? false, {
      esPublica: llegaDeFuera,
      conexiones: publica.conexiones,
      aviso,
    }),
    cupos,
    publica,
    comprobarRobot: comprobarRobot ?? (turnstile && crearComprobacion(turnstile)),
    apartada: esPublica !== undefined,
    esPublica: llegaDeFuera,
  };
  const hayFreno = (peticion: FastifyRequest) =>
    contexto.comprobarRobot !== null && (!contexto.apartada || llegaDeFuera(peticion));

  app.addHook('onReady', async () => {
    for (const cual of await servicios.cargar()) {
      app.log.warn(
        cual === 'directorio'
          ? tr(
              'No se puede abrir la contraseña del directorio. Escríbela otra vez en Administración.',
            )
          : tr('No se puede abrir la contraseña del correo. Escríbela otra vez en Administración.'),
      );
    }
  });

  idiomaPorPeticion(app);
  app.register(cookies);
  // Lo único que llega por aquí es la presencia; los cambios van por peticiones normales.
  app.register(websocket, { options: { maxPayload: 256 * 1024 } });

  app.addHook('onSend', async (peticion, respuesta) => {
    respuesta.headers(CABECERAS);
    if (APARTE.test(peticion.url)) {
      const servidores = [peticion.host, urlPublica ? new URL(urlPublica).host : ''];
      respuesta.header('content-security-policy', soloSusArchivos(servidores));
    } else if (hayFreno(peticion) && conPruebaRobot(peticion.url.replace(/\?.*/, ''))) {
      respuesta.header(
        'content-security-policy',
        conTurnstile(CABECERAS['content-security-policy']),
      );
      // Una página aislada no puede mostrar nada de otro sitio.
      respuesta.removeHeader('cross-origin-embedder-policy');
    }
    // Los datos de una cuenta no se quedan en el navegador al salir de ella.
    if (peticion.url.startsWith('/api/')) respuesta.header('cache-control', 'no-store');
  });

  // Otra página no puede hacer cambios con la sesión de quien la visita.
  app.addHook('onRequest', async (peticion) => {
    const { origin, host } = peticion.headers;
    // Un WebSocket empieza con un GET, y el navegador deja abrirlo desde cualquier página.
    // Traer lo hecho sin cuenta es lo único que manda otra página, y no guarda nada.
    if (origenSinCuenta && peticion.routeOptions.url === TRAER && peticion.method === 'POST') {
      if (origin !== origenSinCuenta) throw new ErrorApi(403, tr('Petición no válida.'));
      return;
    }
    const soloLee = /^(GET|HEAD)$/.test(peticion.method) && !peticion.ws;
    if (!soloLee && origin) comprobarOrigen(origin, host, urlPublica);
  });

  // Por fuera, la administración no existe. Se mira la ruta que se va a usar, no cómo la escribieron.
  app.addHook('onRequest', async (peticion) => {
    if (
      peticion.routeOptions.url?.startsWith('/api/administracion') &&
      contexto.esPublica(peticion)
    ) {
      throw noEncontrado();
    }
  });

  // Lo que admite un cuerpo grande es para quien ya entró: a los demás no se les lee.
  const normal = app.initialConfig.bodyLimit ?? 0;
  app.addHook('preParsing', async (peticion) => {
    if (peticion.routeOptions.bodyLimit > normal) await contexto.sesiones.exigir(peticion);
  });

  app.setErrorHandler((error: Error & { statusCode?: number }, peticion, respuesta) =>
    enIdiomaDe(peticion, () => {
      if (error instanceof ErrorApi) {
        return respuesta.code(error.estado).send({ error: error.message, campo: error.campo });
      }
      const estado = error.statusCode ?? 500;
      if (estado < 500) return respuesta.code(estado).send({ error: tr('Petición no válida.') });
      peticion.log.error(error);
      return respuesta
        .code(500)
        .send({ error: tr('Algo falló en el servidor. Vuelve a intentarlo.') });
    }),
  );

  app.get('/api/salud', async (_, respuesta) => {
    // Desde la versión sin cuenta se pregunta si esto contesta, antes de mandar a nadie aquí.
    if (origenSinCuenta) respuesta.header('access-control-allow-origin', origenSinCuenta);
    const { version, instalada } = await base
      .selectFrom('migracion')
      .select((e) => [
        e.fn.max('version').as('version'),
        e.fn.min('fecha_aplicacion').as('instalada'),
      ])
      .executeTakeFirstOrThrow();
    return { estado: 'ok', versionBase: version, instalada };
  });

  rutasCuentas(app, contexto);
  rutasAdministracion(app, contexto);
  rutasCopia(app, contexto);
  rutasProyectos(app, contexto);
  rutasMiembros(app, contexto);
  rutasEnVivo(app, contexto);
  rutasConexiones(app, contexto);
  rutasPropuestas(app, contexto);
  rutasPruebas(app, contexto);

  const hayWeb = existsSync(WEB);
  if (hayWeb) app.register(estaticos, { root: WEB, preCompressed: true });

  if (origenSinCuenta) {
    app.post<{ Body: unknown }>(
      TRAER,
      {
        bodyLimit: MAXIMO_TRAER,
        // Antes de leer lo que manda. Sin sesión no hay a dónde traerlo.
        onRequest: async (peticion, respuesta) => {
          if (!(await contexto.sesiones.usuario(peticion)))
            return respuesta.redirect('/entrar', 303);
        },
      },
      async ({ body }, respuesta) => {
        if (typeof body !== 'string') throw new ErrorApi(400, tr('Petición no válida.'));
        // Va en la página como datos, no como código: la persona ya eligió, y la interfaz lo guarda.
        const datos = JSON.stringify(body).replaceAll('<', '\\u003c');
        const interfaz = hayWeb ? readFileSync(join(WEB, 'index.html'), 'utf8') : '</body>';
        const pagina = interfaz.replace(
          '</body>',
          () => `<script type="application/json" id="${TRAIDO}">${datos}</script></body>`,
        );
        return respuesta.type('text/html').header('cache-control', 'no-store').send(pagina);
      },
    );
  }

  app.setNotFoundHandler((peticion, respuesta) => {
    // Las rutas de la interfaz las resuelve el navegador, así que reciben index.html.
    if (hayWeb && peticion.method === 'GET' && !peticion.url.startsWith('/api/')) {
      return respuesta.sendFile('index.html');
    }
    return respuesta.code(404).send({ error: tr('No encontrado.') });
  });

  return app;
}
