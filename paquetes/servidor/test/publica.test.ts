import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type ContenidoDiagrama, contenidoInicial, diferencia } from '@esquemia/nucleo';
import { afterEach, describe, expect, test } from 'vitest';
import WebSocket from 'ws';
import { leerConfig } from '../src/config.ts';
import { Cupos } from '../src/cupos.ts';
import { ErrorApi } from '../src/errores.ts';
import { crearComprobacion } from '../src/robots.ts';
import { DIA } from '../src/seguridad.ts';
import { CLAVE, crearEntorno, type Entorno } from './ayuda.ts';

let e: Entorno;
afterEach(() => e?.cerrar());
type Navegador = ReturnType<Entorno['navegador']>;

const KB = 1024;
const datos = (n: number) => ({ nombre: `N${n}`, correo: `n${n}@x.com`, contrasena: CLAVE });

/** Un diagrama con una nota que pesa lo que se pida. */
const pesado = (bytes: number): ContenidoDiagrama => {
  const c = contenidoInicial({ motor: 'postgresql', plantilla: '' });
  const nota = (i: number) => ({
    id: `n${i}`,
    texto: 'x'.repeat(1000),
    ...{ color: 'azul', x: 0, y: i, ancho: 200, alto: 100 },
  });
  return {
    ...c,
    notas: Array.from({ length: Math.ceil(bytes / 1080) }, (_, i) => nota(i)),
  } as never;
};

const crearProyecto = async (quien: Navegador, nombre = 'P') =>
  (await quien('POST', '/api/proyectos', { nombre })).datos.id as number;
const crearDiagrama = (quien: Navegador, proyecto: number, contenido?: ContenidoDiagrama) =>
  quien('POST', `/api/proyectos/${proyecto}/diagramas`, {
    nombre: 'D',
    motor: 'postgresql',
    contenido,
  });
const espacio = async (quien: Navegador) => (await quien('GET', '/api/cuenta/espacio')).datos;

let envios = 0;
async function guardar(quien: Navegador, id: number, contenido: ContenidoDiagrama, aparte = true) {
  const { revision, contenido: actual } = (await quien('GET', `/api/diagramas/${id}`)).datos;
  return quien('POST', `/api/diagramas/${id}/cambios`, {
    desde: revision,
    envio: `00000000-0000-4000-8000-${String(++envios).padStart(12, '0')}`,
    parche: diferencia(actual, contenido),
    aparte,
  });
}

describe('espacio por cuenta', () => {
  test('de fábrica no hay límite, y se sabe cuánto se ocupa', async () => {
    e = crearEntorno();
    const ana = await e.registrar('Ana', 'ana@x.com');
    expect(await espacio(ana)).toEqual({ usado: 0, maximo: null });
    await crearDiagrama(ana, await crearProyecto(ana), pesado(50 * KB));
    expect((await espacio(ana)).usado).toBeGreaterThan(100 * KB);
    expect((await e.navegador()('GET', '/api/cuenta/espacio')).estado).toBe(401);
  });

  test('lo que no cabe se rechaza entero, y lo demás sigue funcionando', async () => {
    e = crearEntorno({ publica: { espacioPorCuenta: 300 * KB } });
    const ana = await e.registrar('Ana', 'ana@x.com');
    const p = await crearProyecto(ana);
    const antes = await espacio(ana);
    const no = await crearDiagrama(ana, p, pesado(400 * KB));
    expect(no.estado).toBe(413);
    expect(no.datos.error).toContain('no cabe');
    expect(await espacio(ana)).toEqual(antes);
    expect((await ana('GET', `/api/proyectos/${p}`)).datos.diagramas).toEqual([]);
    expect((await crearDiagrama(ana, p, pesado(50 * KB))).estado).toBe(201);
    // Otra cuenta tiene su propio espacio.
    const beto = await e.registrar('Beto', 'beto@x.com');
    expect((await espacio(beto)).usado).toBe(0);
  });

  test('el historial viejo cede su lugar, pero no lo que tiene nombre ni lo de ahora', async () => {
    e = crearEntorno({ publica: { espacioPorCuenta: 400 * KB } });
    const ana = await e.registrar('Ana', 'ana@x.com');
    const { id } = (await crearDiagrama(ana, await crearProyecto(ana), pesado(40 * KB))).datos;
    const ruta = `/api/diagramas/${id}/versiones`;
    const primera = (await ana('GET', ruta)).datos[0].id;
    await ana('PUT', `${ruta}/${primera}`, { nombre: 'Primera' });
    for (let i = 0; i < 15; i++) {
      expect((await guardar(ana, id, pesado((41 + i) * KB))).estado).toBe(200);
    }
    const versiones = (await ana('GET', ruta)).datos;
    expect(versiones.length).toBeLessThan(10);
    expect(versiones.at(-1)).toMatchObject({ id: primera, nombre: 'Primera' });
    const { contenido } = (await ana('GET', `/api/diagramas/${id}`)).datos;
    expect((await ana('GET', `${ruta}/${versiones[0].id}`)).datos).toEqual(contenido);
    expect((await espacio(ana)).usado).toBeLessThanOrEqual(400 * KB);
  });

  test('si no cabe, el historial no se pierde', async () => {
    e = crearEntorno({ publica: { espacioPorCuenta: 200 * KB } });
    const ana = await e.registrar('Ana', 'ana@x.com');
    const { id } = (await crearDiagrama(ana, await crearProyecto(ana), pesado(10 * KB))).datos;
    for (const kb of [11, 12]) await guardar(ana, id, pesado(kb * KB));
    const antes = (await ana('GET', `/api/diagramas/${id}/versiones`)).datos;
    expect((await guardar(ana, id, pesado(150 * KB))).estado).toBe(413);
    expect((await ana('GET', `/api/diagramas/${id}/versiones`)).datos).toEqual(antes);
  });

  test('quien ya estaba pasado puede hacer más chico lo suyo, y borrar', async () => {
    e = crearEntorno();
    const ana = await e.registrar('Ana', 'ana@x.com');
    const p = await crearProyecto(ana);
    const { id } = (await crearDiagrama(ana, p, pesado(100 * KB))).datos;
    await guardar(ana, id, pesado(101 * KB));
    const cupos = new Cupos(e.base, { espacioPorCuenta: 50 * KB, maximoCuentas: null });
    const cambiar = (contenido: string) =>
      e.base.transaction().execute((tx) =>
        cupos.cuidar(tx, p, async () => {
          await tx.updateTable('diagrama').set({ contenido }).where('id', '=', id).execute();
        }),
      );
    await cambiar(JSON.stringify(pesado(90 * KB)));
    await expect(cambiar(JSON.stringify(pesado(400 * KB)))).rejects.toThrow('no cabe');
    expect((await ana('DELETE', `/api/diagramas/${id}`)).estado).toBe(204);
  });

  test('lo que hace un invitado lo paga el dueño, también en una propuesta', async () => {
    e = crearEntorno({ publica: { espacioPorCuenta: 200 * KB } });
    const ana = await e.registrar('Ana', 'ana@x.com');
    const beto = await e.registrar('Beto', 'beto@x.com');
    const p = await crearProyecto(ana);
    await ana('POST', `/api/proyectos/${p}/miembros`, { correo: 'beto@x.com', rol: 'editor' });
    const { id } = (await crearDiagrama(beto, p, pesado(45 * KB))).datos;
    expect((await espacio(beto)).usado).toBe(0);
    expect((await espacio(ana)).usado).toBeGreaterThan(90 * KB);
    const r = await beto('POST', `/api/diagramas/${id}/propuestas`, { seguir: true });
    expect(r.estado).toBe(413);
    expect((await espacio(ana)).usado).toBeLessThan(200 * KB);
  });

  test('crear miles de proyectos vacíos también ocupa', async () => {
    e = crearEntorno({ publica: { espacioPorCuenta: 20 * KB } });
    const ana = await e.registrar('Ana', 'ana@x.com');
    const estados = [];
    for (let i = 0; i < 21; i++) {
      estados.push((await ana('POST', '/api/proyectos', { nombre: `P${i}` })).estado);
    }
    expect(estados.filter((x) => x === 201).length).toBeLessThan(20);
    expect(estados.at(-1)).toBe(413);
  });

  test('al borrar una cuenta no se le deja a otra lo que no le cabe', async () => {
    e = crearEntorno({ publica: { espacioPorCuenta: 200 * KB } });
    await e.registrar('Luis', 'luis@x.com');
    const ana = await e.registrar('Ana', 'ana@x.com');
    const beto = await e.registrar('Beto', 'beto@x.com');
    const [a, b] = [await crearProyecto(ana), await crearProyecto(beto)];
    await crearDiagrama(ana, a, pesado(60 * KB));
    await crearDiagrama(beto, b, pesado(60 * KB));
    const { id } = (
      await ana('POST', `/api/proyectos/${a}/miembros`, { correo: 'beto@x.com', rol: 'lector' })
    ).datos;
    const borrar = (pasarA: number | null) =>
      ana('POST', '/api/cuenta/borrar', { contrasena: CLAVE, proyectos: [{ id: a, pasarA }] });
    expect((await borrar(id)).estado).toBe(413);
    expect((await ana('GET', '/api/sesion')).datos.usuario).not.toBeNull();
    expect((await borrar(null)).estado).toBe(204);
  });

  test('recibir un proyecto no le cuesta a nadie su historial', async () => {
    e = crearEntorno({ publica: { espacioPorCuenta: 200 * KB } });
    await e.registrar('Luis', 'luis@x.com');
    const ana = await e.registrar('Ana', 'ana@x.com');
    const beto = await e.registrar('Beto', 'beto@x.com');
    const a = await crearProyecto(ana);
    await crearDiagrama(ana, a, pesado(45 * KB));
    const suyo = (await crearDiagrama(beto, await crearProyecto(beto), pesado(40 * KB))).datos.id;
    for (const n of [39, 38]) await guardar(beto, suyo, pesado(n * KB));
    const antes = await espacio(beto);
    expect(antes.usado).toBeGreaterThan(110 * KB);
    const { id } = (
      await ana('POST', `/api/proyectos/${a}/miembros`, { correo: 'beto@x.com', rol: 'lector' })
    ).datos;
    const dar = { contrasena: CLAVE, proyectos: [{ id: a, pasarA: id }] };
    expect((await ana('POST', '/api/cuenta/borrar', dar)).estado).toBe(413);
    expect(await espacio(beto)).toEqual(antes);
  });
});

describe('tope de cuentas', () => {
  test('la última que cabe entra y la siguiente no', async () => {
    e = crearEntorno({ publica: { maximoCuentas: 2 } });
    await e.registrar('A', 'a@x.com');
    expect((await e.navegador()('GET', '/api/sesion')).datos).toMatchObject({
      registroAbierto: true,
      sinLugar: false,
    });
    expect((await e.registrar('B', 'b@x.com')).registro.estado).toBe(201);
    const c = await e.registrar('C', 'c@x.com');
    expect(c.registro).toMatchObject({
      estado: 403,
      datos: { error: expect.stringContaining('caben') },
    });
    expect((await c('GET', '/api/sesion')).datos).toMatchObject({
      registroAbierto: false,
      sinLugar: true,
    });
    // Ni dice si un correo ya tiene cuenta.
    expect((await e.registrar('B', 'b@x.com')).registro.estado).toBe(403);
  });

  test('confirmando correos, los que nadie confirma no ocupan lugar', async () => {
    e = crearEntorno({ conCorreo: true, publica: { maximoCuentas: 2 } });
    await e.registrar('A', 'a@x.com');
    for (let i = 0; i < 5; i++) await e.registrar(`N${i}`, `n${i}@x.com`);
    const confirmar = (correo: string) =>
      e.navegador()('POST', '/api/cuenta/confirmar', { token: e.tokenPara(correo) });
    expect((await confirmar('n3@x.com')).estado).toBe(204);
    expect((await confirmar('n4@x.com')).estado).toBe(403);
    // Cuando se libera un lugar, el mismo enlace sirve.
    await e.base.deleteFrom('usuario').where('correo', '=', 'n3@x.com').execute();
    expect((await confirmar('n4@x.com')).estado).toBe(204);
  });

  test('se borran los registros que nadie confirmó, y nada más', async () => {
    e = crearEntorno({ conCorreo: true });
    const ana = await e.registrar('A', 'a@x.com');
    for (let i = 0; i < 4; i++) await e.registrar(`N${i}`, `n${i}@x.com`);
    const viejo = new Date(Date.now() - 3 * DIA).toISOString();
    await e.base.updateTable('usuario').set({ fecha_creacion: viejo }).execute();
    // El enlace de n1 sigue vigente, n2 tiene un proyecto y n3 ya confirmó.
    const deEl = (correo: string) =>
      e.base
        .selectFrom('usuario')
        .select('id')
        .where('correo', '=', correo)
        .executeTakeFirstOrThrow();
    const n1 = await deEl('n1@x.com');
    await e.base.deleteFrom('token_correo').where('usuario_id', '!=', n1.id).execute();
    await e.base
      .insertInto('miembro')
      .values({
        proyecto_id: await crearProyecto(ana),
        usuario_id: (await deEl('n2@x.com')).id,
        rol: 'lector',
        fecha_creacion: viejo,
      })
      .execute();
    await e.base
      .updateTable('usuario')
      .set({ correo_verificado: 1 })
      .where('correo', '=', 'n3@x.com')
      .execute();
    await new Cupos(e.base, { espacioPorCuenta: null, maximoCuentas: null }).borrarSinConfirmar();
    const quedan = async () =>
      (await e.base.selectFrom('usuario').select('correo').orderBy('id').execute()).map(
        (u) => u.correo,
      );
    expect(await quedan()).toHaveLength(5);
    await new Cupos(e.base, { espacioPorCuenta: null, maximoCuentas: 9 }).borrarSinConfirmar();
    expect(await quedan()).toEqual(['a@x.com', 'n1@x.com', 'n2@x.com', 'n3@x.com']);
  });
});

describe('robots', () => {
  const turnstile = { sitio: '0xSITIO', secreta: '0xSECRETA' };
  const contestar = (cuerpo: object) => {
    const pedidos: { url: string; datos: object }[] = [];
    const enviar = (async (url: string, opciones: RequestInit) => {
      pedidos.push({ url, datos: JSON.parse(String(opciones.body)) });
      return Response.json(cuerpo);
    }) as typeof fetch;
    return { pedidos, comprobar: crearComprobacion(turnstile, enviar) };
  };

  test('sin demostrar que es una persona no se crea la cuenta ni se envían correos', async () => {
    const { comprobar, pedidos } = contestar({ success: true });
    e = crearEntorno({ conCorreo: true, publica: { turnstile }, comprobarRobot: comprobar });
    const yo = e.navegador();
    expect((await yo('GET', '/api/sesion')).datos.turnstile).toBe('0xSITIO');
    expect(await yo('POST', '/api/cuenta', datos(1))).toMatchObject({
      estado: 400,
      datos: { campo: 'robot' },
    });
    expect((await yo('POST', '/api/cuenta/recuperar', { correo: 'n1@x.com' })).estado).toBe(400);
    expect(pedidos).toEqual([]);
    expect((await yo('POST', '/api/cuenta', { ...datos(1), robot: 'ficha' })).estado).toBe(201);
    expect(pedidos).toEqual([
      {
        url: 'https://challenges.cloudflare.com/turnstile/v0/siteverify',
        datos: { secret: '0xSECRETA', response: 'ficha', remoteip: '127.0.0.1' },
      },
    ]);
  });

  test('lo que rechaza Cloudflare no pasa, y si no contesta tampoco', async () => {
    const error = async (cuerpo: object) =>
      contestar(cuerpo)
        .comprobar({ robot: 'x' }, '1.2.3.4')
        .then(
          () => null,
          (x) => (x instanceof ErrorApi ? x.estado : x),
        );
    expect(await error({ success: true })).toBeNull();
    expect(await error({ success: false, 'error-codes': ['timeout-or-duplicate'] })).toBe(400);
    expect(await error({ success: false, 'error-codes': ['invalid-input-secret'] })).toBe(503);
    expect(await error({ success: 'true' })).toBe(400);
    const caido = crearComprobacion(turnstile, async () => {
      throw new Error('sin red');
    });
    await expect(caido({ robot: 'x' }, '1.2.3.4')).rejects.toMatchObject({ estado: 503 });
  });

  test('la política solo se abre a Turnstile si se usa, y donde se usa', async () => {
    e = crearEntorno();
    const politica = async (ruta = '/registro?x=1', aparte = false) =>
      String((await e.navegador(aparte)('GET', ruta)).respuesta.headers['content-security-policy']);
    expect(await politica()).not.toContain('cloudflare');
    await e.cerrar();
    e = crearEntorno({ publica: { turnstile } });
    expect(await politica()).toContain(
      "script-src 'self' 'wasm-unsafe-eval' https://challenges.cloudflare.com;",
    );
    expect(await politica()).toContain('frame-src https://challenges.cloudflare.com');
    expect(await politica()).toContain("default-src 'self'");
    expect(await politica('/recuperar')).toContain('cloudflare');
    for (const otra of ['/', '/entrar', '/diagramas/1', '/registro/x', '/api/salud?/registro']) {
      expect(await politica(otra)).not.toContain('cloudflare');
    }
    // Una página aislada no podría mostrar la comprobación.
    const { headers } = (await e.navegador()('GET', '/registro')).respuesta;
    expect(headers['cross-origin-embedder-policy']).toBeUndefined();
    await e.cerrar();
    e = crearEntorno({ publica: { turnstile }, apartada: true });
    expect(await politica('/registro', true)).not.toContain('cloudflare');
  });
});

describe('unida a la versión sin cuenta', () => {
  const sinCuenta = 'https://esquemia.test/app/';
  const cabeceras = async (ruta: string) => (await e.navegador()('GET', ruta)).respuesta.headers;

  test('la dirección se lee de VERSION_SIN_CUENTA, y una mala no arranca', () => {
    const leer = (VERSION_SIN_CUENTA: string) =>
      leerConfig({ VERSION_SIN_CUENTA }).publica.sinCuenta;
    expect(leer('')).toBeNull();
    expect(leer('https://esquemia.test/app')).toBe(sinCuenta);
    expect(leer(sinCuenta)).toBe(sinCuenta);
    expect(leer('https://esquemia.test')).toBe('https://esquemia.test/');
    for (const mala of [
      'esquemia.test',
      'javascript:alert(1)',
      'https://esquemia.test/a;b/',
      "https://esquemia.test/'x'/",
    ]) {
      expect(() => leer(mala), mala).toThrow('VERSION_SIN_CUENTA');
    }
  });

  test('unirlas no abre la página a nada de afuera', async () => {
    e = crearEntorno({ publica: { sinCuenta } });
    for (const ruta of ['/', '/entrar', '/traer']) {
      expect((await cabeceras(ruta))['cross-origin-embedder-policy']).toBe('require-corp');
      expect(String((await cabeceras(ruta))['content-security-policy'])).not.toContain('frame-src');
    }
  });

  test('en otro dominio no se unen', async () => {
    e = crearEntorno({ publica: { sinCuenta: 'https://otra.test/app/' } });
    expect((await e.navegador()('GET', '/api/sesion')).datos.sinCuenta).toBeNull();
    expect((await cabeceras('/api/salud'))['access-control-allow-origin']).toBeUndefined();
  });

  test('solo la versión sin cuenta manda algo a /traer, y solo a quien ya entró', async () => {
    e = crearEntorno({ publica: { sinCuenta } });
    const ana = await e.registrar('Ana', 'ana@x.com');
    const cookie = ana.registro.respuesta.cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    const mandar = (headers: Record<string, string>, payload = 'x={"a":"</script><b>$&"}\r\n') =>
      e.app.inject({
        ...{ method: 'POST', url: '/traer', payload },
        headers: { host: 'esquemia.test', 'content-type': 'text/plain', ...headers },
      });
    const origin = 'https://esquemia.test';
    for (const otro of ['https://malo.test', 'null', 'http://esquemia.test']) {
      expect((await mandar({ cookie, origin: otro })).statusCode, otro).toBe(403);
    }
    expect((await mandar({ cookie })).statusCode).toBe(403);
    const sinSesion = await mandar({ origin });
    expect(sinSesion.statusCode).toBe(303);
    expect(sinSesion.headers.location).toBe('/entrar');

    const llego = await mandar({ cookie, origin });
    expect(llego.statusCode).toBe(200);
    expect(llego.headers['cache-control']).toBe('no-store');
    expect(llego.headers['content-security-policy']).toContain("script-src 'self'");
    expect(llego.body).not.toContain('</script><b>');
    const datos = /id="traido">(.*?)<\/script>/.exec(llego.body)?.[1] ?? '';
    expect(JSON.parse(datos)).toBe('x={"a":"</script><b>$&"}\r\n');
    expect((await mandar({ cookie, origin }, 'x'.repeat(21 * 1024 * 1024))).statusCode).toBe(413);
    // Eso no abre ninguna otra ruta.
    const otra = { method: 'POST' as const, url: '/api/proyectos', payload: { nombre: 'X' } };
    const respuesta = await e.app.inject({
      ...otra,
      headers: { cookie, origin, host: 'cuenta.esquemia.test' },
    });
    expect(respuesta.statusCode).toBe(403);
    await e.cerrar();
    e = crearEntorno();
    expect((await mandar({ origin: 'http://esquemia.test' })).statusCode).toBe(404);
  });

  test('desde allá solo se puede preguntar si esto contesta', async () => {
    e = crearEntorno({ publica: { sinCuenta } });
    const permiso = async (ruta: string) => (await cabeceras(ruta))['access-control-allow-origin'];
    expect(await permiso('/api/salud')).toBe('https://esquemia.test');
    expect((await cabeceras('/api/salud'))['access-control-allow-credentials']).toBeUndefined();
    for (const ruta of ['/api/sesion', '/api/proyectos', '/api/cuenta/copia', '/']) {
      expect(await permiso(ruta)).toBeUndefined();
    }
    await e.cerrar();
    e = crearEntorno();
    expect(await permiso('/api/salud')).toBeUndefined();
  });

  test('al entrar se avisa sin decir de quién, y al salir se quita', async () => {
    const galletas = async (urlPublica: string, alla: string | null = sinCuenta) => {
      e = crearEntorno({ urlPublica, publica: { sinCuenta: alla } });
      const ana = await e.registrar('Ana', 'ana@x.com');
      const alEntrar = ana.registro.respuesta.cookies;
      const alSalir = (await ana('DELETE', '/api/sesion')).respuesta.cookies;
      await e.cerrar();
      const aviso = (lista: typeof alEntrar) => lista.find((c) => c.name === 'esquemia_cuenta');
      // La de la sesión nunca sale de su dirección.
      expect(alEntrar.find((c) => c.name === 'esquemia_sesion')).toMatchObject({ httpOnly: true });
      expect(alEntrar.find((c) => c.name === 'esquemia_sesion')?.domain).toBeUndefined();
      return [aviso(alEntrar), aviso(alSalir)];
    };
    const [puesta, quitada] = await galletas('https://cuenta.esquemia.test');
    expect(puesta).toMatchObject({ value: '1', domain: 'esquemia.test', secure: true });
    expect(quitada).toMatchObject({ value: '', domain: 'esquemia.test' });
    // En otro dominio el navegador no la aceptaría, y sin unir no hay a quién avisar.
    expect(await galletas('https://cuenta.otra.test')).toEqual([undefined, undefined]);
    expect(await galletas('https://malaesquemia.test')).toEqual([undefined, undefined]);
    expect(await galletas('https://cuenta.esquemia.test', null)).toEqual([undefined, undefined]);
    e = crearEntorno();
  });

  test('al preguntar por la sesión, el aviso queda como está de verdad', async () => {
    e = crearEntorno({ urlPublica: 'https://cuenta.esquemia.test', publica: { sinCuenta } });
    const { respuesta } = (await e.registrar('Ana', 'ana@x.com')).registro;
    const sesion = respuesta.cookies.find((c) => c.name === 'esquemia_sesion')?.value ?? '';
    const aviso = async (cookies: Record<string, string>) =>
      (await e.app.inject({ url: '/api/sesion', cookies })).cookies.find(
        (c) => c.name === 'esquemia_cuenta',
      )?.value;
    // Una sesión de antes de unir las dos versiones todavía no lo tiene.
    expect(await aviso({ esquemia_sesion: sesion })).toBe('1');
    expect(await aviso({ esquemia_sesion: sesion, esquemia_cuenta: '1' })).toBeUndefined();
    // La que se cerró desde otro equipo lo deja puesto, y /app seguiría llevando a la cuenta.
    expect(await aviso({ esquemia_sesion: 'otra', esquemia_cuenta: '1' })).toBe('');
    expect(await aviso({})).toBeUndefined();
  });
});

describe('administración aparte', () => {
  const entrar = (quien: Navegador, correo: string) =>
    quien('POST', '/api/sesion', { correo, contrasena: CLAVE });

  test('la primera cuenta no se puede crear desde internet', async () => {
    e = crearEntorno({ apartada: true });
    const fuera = e.navegador();
    expect((await fuera('GET', '/api/sesion')).datos).toMatchObject({
      hayCuentas: false,
      registroAbierto: false,
    });
    expect((await fuera('POST', '/api/cuenta', datos(1))).estado).toBe(403);
    const dentro = e.navegador(true);
    expect((await dentro('GET', '/api/sesion')).datos.registroAbierto).toBe(true);
    expect((await dentro('POST', '/api/cuenta', datos(1))).estado).toBe(201);
    expect((await fuera('POST', '/api/cuenta', datos(2))).estado).toBe(201);
  });

  test('por fuera la misma cuenta diseña, pero no administra', async () => {
    e = crearEntorno({ apartada: true });
    const dentro = e.navegador(true);
    await dentro('POST', '/api/cuenta', datos(1));
    const fuera = e.navegador();
    expect(await entrar(fuera, 'n1@x.com')).toMatchObject({
      estado: 200,
      datos: { esAdministrador: false, conectaBases: false },
    });
    expect((await fuera('POST', '/api/proyectos', { nombre: 'Mío' })).estado).toBe(201);
    const rutas = [
      ['GET', '/api/administracion'],
      ['GET', '/api/administracion/servicios'],
      ['GET', '/api/%61dministracion'],
      ['PUT', '/api/administracion/ajustes'],
      ['DELETE', '/api/administracion/preparar'],
      ['POST', '/api/administracion/cuentas/1/enlace'],
      ['PATCH', '/api/administracion/cuentas/1'],
      ['PUT', '/api/administracion/correo'],
      ['PUT', '/api/administracion/directorio'],
    ] as const;
    for (const [metodo, ruta] of rutas) {
      expect((await fuera(metodo, ruta, {})).estado, ruta).toBe(404);
    }
    // Tampoco con la sesión que se abrió por dentro.
    const r = await e.app.inject({
      url: '/api/administracion',
      headers: { cookie: dentro.cookie() },
    });
    expect(r.statusCode).toBe(404);
    expect((await dentro('GET', '/api/administracion')).estado).toBe(200);
  });

  test('por fuera tampoco se borra la única que administra', async () => {
    e = crearEntorno({ apartada: true });
    await e.navegador(true)('POST', '/api/cuenta', datos(1));
    await e.navegador()('POST', '/api/cuenta', datos(2));
    const fuera = e.navegador();
    await entrar(fuera, 'n1@x.com');
    expect((await fuera('GET', '/api/cuenta/borrar')).datos.unicaAdministradora).toBe(true);
    const r = await fuera('POST', '/api/cuenta/borrar', { contrasena: CLAVE, proyectos: [] });
    expect(r.estado).toBe(409);
  });

  test('los enlaces de contraseña llevan a la dirección pública', async () => {
    e = crearEntorno({ apartada: true });
    const dentro = e.navegador(true);
    await dentro('POST', '/api/cuenta', datos(1));
    const r = await dentro('POST', '/api/administracion/cuentas/1/enlace');
    expect(r.datos.direccion).toBe('http://esquemia.test');
  });

  const libre = async () => {
    const s = createServer().listen(0);
    await once(s, 'listening');
    const { port } = s.address() as { port: number };
    s.close();
    return port;
  };

  test('con dos puertos de verdad', async () => {
    const [puerto, aparte] = [await libre(), await libre()];
    const carpeta = mkdtempSync(join(tmpdir(), 'esquemia-'));
    const servidor = spawn(process.execPath, ['src/index.ts'], {
      cwd: join(import.meta.dirname, '..'),
      env: {
        ...process.env,
        CARPETA_DATOS: carpeta,
        PUERTO: `${puerto}`,
        PUERTO_ADMINISTRACION: `${aparte}`,
        CONFIAR_PROXY: 'si',
      },
      stdio: 'ignore',
    });
    try {
      const [fuera, dentro] = [`http://127.0.0.1:${puerto}`, `http://127.0.0.1:${aparte}`];
      await expect
        .poll(
          () =>
            fetch(`${dentro}/api/salud`).then(
              (r) => r.ok,
              () => false,
            ),
          { timeout: 15_000 },
        )
        .toBe(true);
      const pedir = (base: string, ruta: string, cuerpo?: object, cookie = '') =>
        fetch(base + ruta, {
          method: cuerpo ? 'POST' : 'GET',
          headers: {
            cookie,
            // Lo que diga quien pide no cambia por dónde entró.
            host: `127.0.0.1:${aparte}`,
            'x-forwarded-host': `127.0.0.1:${aparte}`,
            'x-forwarded-port': `${aparte}`,
            ...(cuerpo && { 'content-type': 'application/json' }),
          },
          ...(cuerpo && { body: JSON.stringify(cuerpo) }),
        });
      expect((await pedir(fuera, '/api/cuenta', datos(1))).status).toBe(403);
      const creada = await pedir(dentro, '/api/cuenta', datos(1));
      expect(creada.status).toBe(201);
      const cookie = creada.headers.get('set-cookie')?.split(';')[0] ?? '';
      expect((await pedir(fuera, '/api/administracion', undefined, cookie)).status).toBe(404);
      expect((await pedir(dentro, '/api/administracion', undefined, cookie)).status).toBe(200);
      // Editar en vivo también sirve por los dos.
      const { id } = await (await pedir(fuera, '/api/proyectos', { nombre: 'P' }, cookie)).json();
      const d = await (
        await pedir(
          fuera,
          `/api/proyectos/${id}/diagramas`,
          { nombre: 'D', motor: 'mysql' },
          cookie,
        )
      ).json();
      for (const p of [puerto, aparte]) {
        const socket = new WebSocket(`ws://127.0.0.1:${p}/api/diagramas/${d.id}/en-vivo`, {
          headers: { cookie },
        });
        const [texto] = await once(socket, 'message');
        expect(JSON.parse(texto.toString()).tipo).toBe('entrada');
        socket.terminate();
      }
      const fin = once(servidor, 'exit');
      servidor.kill('SIGTERM');
      expect((await fin)[0]).toBe(0);
    } finally {
      servidor.kill('SIGKILL');
      rmSync(carpeta, { recursive: true, force: true });
    }
  });
});

describe('sin conexiones a bases', () => {
  test('nadie las crea ni las usa, tampoco quien administra', async () => {
    e = crearEntorno();
    const ana = await e.registrar('Ana', 'ana@x.com');
    const p = await crearProyecto(ana);
    const conexion = {
      nombre: 'C',
      motor: 'postgresql',
      servidor: '127.0.0.1',
      puerto: 1,
      base: 'b',
      esquema: '',
      usuario: 'u',
      ca: '',
      cifrado: 'no',
      contrasena: 'x',
    };
    const creada = await ana('POST', `/api/proyectos/${p}/conexiones`, conexion);
    expect(creada.estado).toBe(201);
    // La misma instalación, ahora apagada.
    const { crearApp } = await import('../src/app.ts');
    const { Llavero } = await import('../src/llavero.ts');
    const app = crearApp({
      base: e.base,
      llavero: new Llavero(e.carpeta),
      publica: { conexiones: false },
    });
    const pedir = async (method: 'GET' | 'POST', url: string, payload?: object) => {
      const r = await app.inject({ method, url, payload, headers: { cookie: ana.cookie() } });
      return { estado: r.statusCode, datos: r.json() };
    };
    const sesion = (await pedir('GET', '/api/sesion')).datos;
    expect(sesion).toMatchObject({
      conexiones: false,
      usuario: { esAdministrador: true, conectaBases: false },
    });
    expect((await pedir('POST', `/api/proyectos/${p}/conexiones`, conexion)).estado).toBe(403);
    const leer = await pedir('POST', `/api/conexiones/${creada.datos.id}/leer`, {
      contrasena: null,
    });
    expect(leer).toMatchObject({
      estado: 403,
      datos: { error: expect.stringContaining('no se conecta') },
    });
    await app.close();
  });
});

describe('copia de todos los proyectos', () => {
  test('lleva lo propio, con su base leída, y nada de otros ni de propuestas', async () => {
    e = crearEntorno();
    const ana = await e.registrar('Ana "A"', 'ana@x.com');
    const beto = await e.registrar('Beto', 'beto@x.com');
    const p = (await ana('POST', '/api/proyectos', { nombre: 'Uno "1"', descripcion: 'á\n' })).datos
      .id;
    await crearProyecto(ana, 'Vacío');
    const contenido = pesado(3 * KB);
    const { id } = (await crearDiagrama(ana, p, contenido)).datos;
    await crearDiagrama(ana, p);
    await ana('POST', `/api/diagramas/${id}/propuestas`, { seguir: true });
    const deBeto = await crearProyecto(beto, 'De Beto');
    await beto('POST', `/api/proyectos/${deBeto}/miembros`, { correo: 'ana@x.com', rol: 'editor' });
    const { datos: copia } = await ana('GET', '/api/cuenta/copia');
    expect(copia).toMatchObject({
      esquemiaCopia: 1,
      proyectos: [
        {
          nombre: 'Uno "1"',
          descripcion: 'á',
          diagramas: [{ nombre: 'D', motor: 'postgresql', contenido }, { nombre: 'D' }],
        },
        { nombre: 'Vacío', descripcion: '', diagramas: [] },
      ],
    });
    expect(copia.proyectos).toHaveLength(2);
    expect(copia.proyectos[0].diagramas).toHaveLength(2);
    expect((await e.navegador()('GET', '/api/cuenta/copia')).estado).toBe(401);
  });

  test('una cuenta sin proyectos también da un archivo válido', async () => {
    e = crearEntorno();
    const ana = await e.registrar('Ana', 'ana@x.com');
    expect((await ana('GET', '/api/cuenta/copia')).datos.proyectos).toEqual([]);
  });
});

describe('configuración', () => {
  test('vacía no limita nada', () => {
    const { publica, puertoAdministracion } = leerConfig({});
    expect(publica).toEqual({
      espacioPorCuenta: null,
      maximoCuentas: null,
      turnstile: null,
      conexiones: true,
      privacidad: null,
      sinCuenta: null,
    });
    expect(puertoAdministracion).toBeNull();
  });

  test('completa', () => {
    const { publica, puertoAdministracion } = leerConfig({
      MB_POR_CUENTA: '50',
      MAXIMO_CUENTAS: ' 100 ',
      TURNSTILE_SITIO: 'a',
      TURNSTILE_SECRETA: 'b',
      SIN_CONEXIONES: 'sí',
      CONTACTO_PRIVACIDAD: 'hola@ejemplo.com',
      DIAS_DE_COPIAS: '30',
      PASA_POR_CLOUDFLARE: 'si',
      PUERTO_ADMINISTRACION: '3001',
      VERSION_SIN_CUENTA: 'https://esquemia.ejemplo.com/app/',
    });
    expect(publica).toEqual({
      espacioPorCuenta: 50 * 1024 * 1024,
      maximoCuentas: 100,
      turnstile: { sitio: 'a', secreta: 'b' },
      conexiones: false,
      privacidad: { contacto: 'hola@ejemplo.com', diasDeCopias: 30, cloudflare: true },
      sinCuenta: 'https://esquemia.ejemplo.com/app/',
    });
    expect(puertoAdministracion).toBe(3001);
  });

  test.each([
    { MB_POR_CUENTA: '50MB' },
    { MB_POR_CUENTA: '0' },
    { MAXIMO_CUENTAS: '-1' },
    { SIN_CONEXIONES: 'true' },
    { PASA_POR_CLOUDFLARE: '1', CONTACTO_PRIVACIDAD: 'x' },
    { TURNSTILE_SITIO: 'a' },
    { TURNSTILE_SECRETA: 'b' },
    { PUERTO_ADMINISTRACION: '3000' },
    { PUERTO_ADMINISTRACION: '70000' },
  ])('mal escrita no arranca: %o', (entorno) => {
    expect(() => leerConfig(entorno)).toThrow(Object.keys(entorno)[0]);
  });
});
