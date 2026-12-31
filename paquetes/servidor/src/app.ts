import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { tr } from '@esquemia/nucleo';
import cookies from '@fastify/cookie';
import estaticos from '@fastify/static';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyRequest, type FastifyServerOptions } from 'fastify';
import type { Base } from './base.ts';
import { Credenciales } from './credenciales.ts';
import { Documentos } from './documentos.ts';
import { ErrorApi, noEncontrado } from './errores.ts';
import { enIdiomaDe, idiomaPorPeticion } from './idioma.ts';
import { Lecturas } from './lecturas.ts';
import type { Llavero } from './llavero.ts';
import { Laboratorio } from './pruebas/laboratorio.ts';
import { Revisor } from './revisor.ts';
import { rutasAdministracion } from './rutas/administracion.ts';
import { rutasConexiones } from './rutas/conexiones.ts';
import { rutasCuentas } from './rutas/cuentas.ts';
import { rutasEnVivo } from './rutas/en-vivo.ts';
import { rutasMiembros } from './rutas/miembros.ts';
import { rutasPropuestas } from './rutas/propuestas.ts';
import { rutasProyectos } from './rutas/proyectos.ts';
import { rutasPruebas } from './rutas/pruebas.ts';
import { Servicios } from './servicios.ts';
import { Sesiones } from './sesiones.ts';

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
}

export interface OpcionesApp {
  base: Base;
  llavero: Llavero;
  servicios?: Servicios;
  urlPublica?: string | null;
  /** Vacía, no limita. */
  servidoresPermitidos?: string[];
  laboratorio?: Laboratorio;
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
  fastify = {},
}: OpcionesApp) {
  const app = Fastify(fastify);
  const lecturas = new Lecturas(llavero, servidoresPermitidos);
  const contexto: Contexto = {
    base,
    llavero,
    servicios,
    credenciales: new Credenciales(base, servicios, app.log),
    lecturas,
    revisor: new Revisor(base, lecturas),
    documentos: new Documentos(base),
    laboratorio,
    sesiones: new Sesiones(base, urlPublica?.startsWith('https:') ?? false),
  };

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
    }
    // Los datos de una cuenta no se quedan en el navegador al salir de ella.
    if (peticion.url.startsWith('/api/')) respuesta.header('cache-control', 'no-store');
  });

  // Otra página no puede hacer cambios con la sesión de quien la visita.
  app.addHook('onRequest', async (peticion) => {
    const { origin, host } = peticion.headers;
    // Un WebSocket empieza con un GET, y el navegador deja abrirlo desde cualquier página.
    const soloLee = /^(GET|HEAD)$/.test(peticion.method) && !peticion.ws;
    if (!soloLee && origin) comprobarOrigen(origin, host, urlPublica);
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

  app.get('/api/salud', async () => {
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
  rutasProyectos(app, contexto);
  rutasMiembros(app, contexto);
  rutasEnVivo(app, contexto);
  rutasConexiones(app, contexto);
  rutasPropuestas(app, contexto);
  rutasPruebas(app, contexto);

  const hayWeb = existsSync(WEB);
  if (hayWeb) app.register(estaticos, { root: WEB, preCompressed: true });

  app.setNotFoundHandler((peticion, respuesta) => {
    // Las rutas de la interfaz las resuelve el navegador, así que reciben index.html.
    if (hayWeb && peticion.method === 'GET' && !peticion.url.startsWith('/api/')) {
      return respuesta.sendFile('index.html');
    }
    return respuesta.code(404).send({ error: tr('No encontrado.') });
  });

  return app;
}
