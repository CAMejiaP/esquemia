import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyRequest, InjectOptions } from 'fastify';
import { crearApp } from '../src/app.ts';
import { abrirBase } from '../src/base.ts';
import type { ConfigPublica } from '../src/config.ts';
import type { Mensaje } from '../src/correo.ts';
import type { Directorio } from '../src/directorio.ts';
import { Llavero } from '../src/llavero.ts';
import type { Laboratorio } from '../src/pruebas/laboratorio.ts';
import type { ComprobarRobot } from '../src/robots.ts';
import { Servicios } from '../src/servicios.ts';

export const CLAVE = 'una clave larga';

export function crearEntorno({
  conCorreo = false,
  urlPublica = 'http://esquemia.test' as string | null,
  directorio = null as Directorio | null,
  servidoresPermitidos = [] as string[],
  laboratorio = undefined as Laboratorio | undefined,
  crear = undefined as ConstructorParameters<typeof Servicios>[0]['crear'],
  /** Las demás pruebas crean varias cuentas: no empiezan con el registro cerrado. */
  registroAbierto = true,
  publica = {} as Partial<ConfigPublica>,
  comprobarRobot = undefined as ComprobarRobot | undefined,
  /** Las peticiones con `x-aparte` llegan por el puerto de administración. */
  apartada = false,
} = {}) {
  const carpeta = mkdtempSync(join(tmpdir(), 'esquemia-'));
  const base = abrirBase(carpeta);
  const correos: Mensaje[] = [];
  if (registroAbierto) {
    base.insertInto('ajuste').values({ clave: 'registroAbierto', valor: 'si' }).execute();
  }
  const llavero = new Llavero(carpeta);
  const servicios = new Servicios({
    base,
    llavero,
    directorio,
    enviar: conCorreo ? async (m) => correos.push(m) : null,
    urlPublica,
    ...(crear && { crear }),
  });
  const app = crearApp({
    base,
    llavero,
    servicios,
    urlPublica,
    servidoresPermitidos,
    publica,
    ...(comprobarRobot && { comprobarRobot }),
    ...(apartada && { esPublica: (p: FastifyRequest) => !p.headers['x-aparte'] }),
    ...(laboratorio && { laboratorio }),
  });

  /** Un navegador con su propia cookie. */
  const navegador = (aparte = false) => {
    let cookie = '';
    const pedir = async (method: InjectOptions['method'], url: string, payload?: object) => {
      const headers = { ...(cookie && { cookie }), ...(aparte && { 'x-aparte': 'si' }) };
      const r = await app.inject({ method, url, payload, headers });
      const nueva = r.cookies[0];
      if (nueva) cookie = nueva.value ? `${nueva.name}=${nueva.value}` : '';
      return { estado: r.statusCode, datos: /^[^<]/.test(r.body) ? r.json() : null, respuesta: r };
    };
    return Object.assign(pedir, { cookie: () => cookie });
  };

  return {
    app,
    carpeta,
    base,
    correos,
    navegador,
    /** Saca el token del último correo enviado a esa dirección. */
    tokenPara: (para: string) =>
      correos.findLast((c) => c.para === para)?.texto.match(/#token=([\w-]+)/)?.[1] ?? '',
    registrar: async (nombre: string, correo: string) => {
      const pedir = navegador();
      const r = await pedir('POST', '/api/cuenta', { nombre, correo, contrasena: CLAVE });
      return Object.assign(pedir, { registro: r });
    },
    cerrar: async () => {
      await app.close();
      await base.destroy();
      rmSync(carpeta, { recursive: true, force: true });
    },
  };
}

export type Entorno = ReturnType<typeof crearEntorno>;
