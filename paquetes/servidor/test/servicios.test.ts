import { rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { connect } from 'node:tls';
import type { EstadoSesion } from '@esquemia/nucleo';
import { InvalidCredentialsError } from 'ldapts';
import { afterEach, describe, expect, test } from 'vitest';
import { type ConfigSmtp, crearEnvio, type Mensaje } from '../src/correo.ts';
import { type ConfigLdap, crearDirectorio, type Directorio } from '../src/directorio.ts';
import { ARCHIVO_CLAVE, Llavero } from '../src/llavero.ts';
import { Servicios } from '../src/servicios.ts';
import { CLAVE, crearEntorno, type Entorno } from './ayuda.ts';

const ADMIN = '/api/administracion';
const DIRECTORIO = {
  tipo: 'openldap',
  url: 'ldaps://localhost',
  base: 'dc=x',
  usuario: 'cn=esquemia',
  clave: 'secreta-ldap',
};
const CORREO = {
  servidor: 'localhost',
  puerto: '587',
  usuario: 'esquemia',
  clave: 'secreta-smtp',
  remitente: 'esquemia@x.com',
  direccion: 'https://esquemia.x.com/',
  verificarCorreo: true,
};

let e: Entorno;
const ldaps: ConfigLdap[] = [];
const smtps: ConfigSmtp[] = [];
const enviados: Mensaje[] = [];
let fallo: Error | null = null;

const falso = (config: ConfigLdap): Directorio => {
  ldaps.push(config);
  const ana = {
    id: 'id-ana',
    dn: 'cn=ana',
    nombre: 'Ana',
    correo: 'ana@x.com',
    administra: false,
    conecta: true,
  };
  return {
    buscar: async (nombre) => {
      if (fallo) throw fallo;
      return nombre === 'ana' ? ana : null;
    },
    buscarPorId: async (id) => (id === ana.id ? ana : null),
    comprobar: async (persona, contrasena) => persona !== null && contrasena === 'clave de ana',
  };
};
const crear = {
  directorio: falso,
  envio: (config: ConfigSmtp) => {
    smtps.push(config);
    const enviar = async (m: Mensaje) => {
      if (fallo) throw fallo;
      enviados.push(m);
    };
    return Object.assign(enviar, {
      comprobar: async () => {
        if (fallo) throw fallo;
      },
    });
  },
};

async function preparar(opciones: Parameters<typeof crearEntorno>[0] = {}) {
  e = crearEntorno({ crear, registroAbierto: false, ...opciones });
  return e.registrar('Luis', 'luis@x.com');
}

afterEach(async () => {
  await e.cerrar();
  ldaps.length = smtps.length = enviados.length = 0;
  fallo = null;
});

const sesion = async (pedir: Awaited<ReturnType<typeof preparar>>) =>
  (await pedir('GET', '/api/sesion')).datos as EstadoSesion;

test('una instalación nueva se prepara una vez, y empieza con el registro cerrado', async () => {
  const luis = await preparar();
  expect(await sesion(luis)).toMatchObject({ porPreparar: true, registroAbierto: false });
  expect((await e.registrar('Eva', 'eva@x.com')).registro.estado).toBe(403);
  // A quien no ha entrado no se le cuenta.
  expect((await e.navegador()('GET', '/api/sesion')).datos.porPreparar).toBe(false);

  expect((await luis('DELETE', `${ADMIN}/preparar`)).estado).toBe(204);
  expect((await sesion(luis)).porPreparar).toBe(false);
});

test('una instalación que ya existía no pide prepararla ni cambia su registro', async () => {
  const luis = await preparar();
  // Así está la base de una versión anterior que nunca tocó los ajustes.
  await e.base.deleteFrom('ajuste').execute();
  expect(await sesion(luis)).toMatchObject({ porPreparar: false, registroAbierto: true });
});

test('solo quien administra ve o cambia los servicios', async () => {
  const luis = await preparar();
  await luis('PUT', `${ADMIN}/ajustes`, { registroAbierto: true, verificarCorreo: true });
  const eva = await e.registrar('Eva', 'eva@x.com');
  expect((await sesion(eva)).porPreparar).toBe(false);
  for (const [metodo, ruta] of [
    ['GET', 'servicios'],
    ['PUT', 'directorio'],
    ['PUT', 'correo'],
    ['POST', 'directorio/probar'],
    ['POST', 'correo/probar'],
    ['POST', 'directorio/quitar'],
    ['POST', 'correo/quitar'],
    ['DELETE', 'preparar'],
  ] as const) {
    expect((await eva(metodo, `${ADMIN}/${ruta}`)).estado, ruta).toBe(403);
    expect((await e.navegador()(metodo, `${ADMIN}/${ruta}`)).estado, ruta).toBe(401);
  }
});

test('al guardar el directorio se entra con él, sin reiniciar, y al quitarlo se deja de entrar', async () => {
  const luis = await preparar();
  const entrar = () =>
    e.navegador()('POST', '/api/sesion', { correo: 'ana', contrasena: 'clave de ana' });
  expect((await entrar()).estado).toBe(400);

  expect((await luis('PUT', `${ADMIN}/directorio`, DIRECTORIO)).estado).toBe(204);
  expect((await sesion(luis)).hayDirectorio).toBe(true);
  expect(await entrar()).toMatchObject({ estado: 200, datos: { conectaBases: true } });
  // Desde la interfaz nunca se conecta sin cifrar.
  expect(ldaps.every((c) => !c.sinCifrar)).toBe(true);

  await luis('POST', `${ADMIN}/directorio/quitar`);
  expect((await sesion(luis)).hayDirectorio).toBe(false);
  expect((await entrar()).estado).toBe(400);
});

test('la contraseña se guarda cifrada, no se devuelve y sigue sirviendo al arrancar otra vez', async () => {
  const luis = await preparar();
  await luis('PUT', `${ADMIN}/directorio`, DIRECTORIO);
  await luis('PUT', `${ADMIN}/correo`, CORREO);

  const guardado = JSON.stringify(await e.base.selectFrom('ajuste').selectAll().execute());
  expect(guardado).not.toContain('secreta');
  const { datos, respuesta } = await luis('GET', `${ADMIN}/servicios`);
  expect(respuesta.body).not.toMatch(/secreta|v1\./);
  expect(datos).toMatchObject({
    directorio: { origen: 'guardado', conClave: true, datos: { url: 'ldaps://localhost' } },
    correo: { origen: 'guardado', conClave: true, datos: { direccion: 'https://esquemia.x.com' } },
  });

  ldaps.length = 0;
  const otra = new Servicios({ base: e.base, llavero: new Llavero(e.carpeta), crear });
  expect(await otra.cargar()).toEqual([]);
  expect(ldaps[0]?.clave).toBe('secreta-ldap');
  expect(otra.direccion).toBe('https://esquemia.x.com');

  // Una copia restaurada en otro servidor no trae la clave.
  rmSync(join(e.carpeta, ARCHIVO_CLAVE));
  expect(await otra.cargar()).toEqual(['directorio', 'correo']);
  expect(otra.directorio).toBeNull();
  expect(otra.enviar).toBeNull();
  expect((await otra.estado()).directorio.conClave).toBe(false);
});

test('la contraseña guardada no se puede mandar a otro servidor', async () => {
  const luis = await preparar();
  await luis('PUT', `${ADMIN}/directorio`, DIRECTORIO);
  await luis('PUT', `${ADMIN}/correo`, CORREO);
  ldaps.length = smtps.length = 0;

  const { clave: _, ...ldap } = DIRECTORIO;
  const pem = '-----BEGIN CERTIFICATE-----';
  for (const cambio of [
    { url: 'ldaps://127.0.0.1' },
    { url: 'ldap://localhost' },
    { usuario: 'cn=otra' },
    { ca: pem },
  ]) {
    for (const [metodo, ruta] of [
      ['POST', 'directorio/probar'],
      ['PUT', 'directorio'],
    ] as const) {
      const r = await luis(metodo, `${ADMIN}/${ruta}`, { ...ldap, ...cambio });
      expect(r, JSON.stringify(cambio)).toMatchObject({ estado: 400, datos: { campo: 'clave' } });
    }
  }
  const { clave: __, ...smtp } = CORREO;
  for (const cambio of [{ servidor: '127.0.0.1' }, { puerto: 25 }, { usuario: 'otra' }]) {
    const r = await luis('POST', `${ADMIN}/correo/probar`, { ...smtp, ...cambio });
    expect(r, JSON.stringify(cambio)).toMatchObject({ estado: 400, datos: { campo: 'clave' } });
  }
  expect([...ldaps, ...smtps]).toEqual([]);

  // Lo que no cambia a dónde va, sí la conserva.
  expect((await luis('PUT', `${ADMIN}/directorio`, { ...ldap, grupoAdmin: 'cn=a' })).estado).toBe(
    204,
  );
  expect(ldaps.at(-1)).toMatchObject({ clave: 'secreta-ldap', grupoAdmin: 'cn=a' });
});

test('después de preparar, guardar o quitar pide la contraseña de quien administra', async () => {
  const luis = await preparar();
  await luis('DELETE', `${ADMIN}/preparar`);
  for (const [metodo, ruta, datos] of [
    ['PUT', 'directorio', DIRECTORIO],
    ['PUT', 'correo', CORREO],
    ['POST', 'directorio/quitar', {}],
    ['POST', 'correo/quitar', {}],
  ] as const) {
    for (const contrasena of [undefined, 'otra']) {
      const r = await luis(metodo, `${ADMIN}/${ruta}`, { ...datos, contrasena });
      expect(r, ruta).toMatchObject({ estado: 400, datos: { campo: 'contrasena' } });
    }
    const r = await luis(metodo, `${ADMIN}/${ruta}`, { ...datos, contrasena: CLAVE });
    expect(r.estado, ruta).toBe(204);
  }
  const guardado = JSON.stringify(await e.base.selectFrom('ajuste').selectAll().execute());
  expect(guardado).not.toContain(CLAVE);
});

test('lo que está en .env manda y no se cambia desde la interfaz', async () => {
  const luis = await preparar({ directorio: falso({} as ConfigLdap), conCorreo: true });
  const { datos } = await luis('GET', `${ADMIN}/servicios`);
  expect(datos).toMatchObject({
    directorio: { origen: 'entorno', datos: null },
    correo: { origen: 'entorno', datos: null },
    urlPublica: 'http://esquemia.test',
  });
  for (const [metodo, ruta, cuerpo] of [
    ['PUT', 'directorio', DIRECTORIO],
    ['PUT', 'correo', CORREO],
    ['POST', 'directorio/probar', DIRECTORIO],
    ['POST', 'correo/probar', CORREO],
    ['POST', 'correo/quitar', {}],
  ] as const) {
    expect((await luis(metodo, `${ADMIN}/${ruta}`, cuerpo)).estado, ruta).toBe(409);
  }
});

test('probar el directorio dice a quién encontró, o qué dato está mal', async () => {
  const luis = await preparar();
  const probar = (cambios = {}) =>
    luis('POST', `${ADMIN}/directorio/probar`, { ...DIRECTORIO, persona: 'ana', ...cambios });
  expect((await probar()).datos.persona).toEqual({
    nombre: 'Ana',
    correo: 'ana@x.com',
    administra: false,
    conecta: true,
  });
  expect((await probar({ persona: 'nadie' })).datos).toEqual({ persona: null });
  // Probar no guarda nada.
  expect((await sesion(luis)).hayDirectorio).toBe(false);

  for (const [cambio, campo] of [
    [{ url: 'dc.x.com' }, 'url'],
    [{ url: 'https://dc.x.com' }, 'url'],
    [{ url: 'ldaps://ana:clave@dc.x.com' }, 'url'],
    [{ url: 'ldaps://dc.x.com/dc=x' }, 'url'],
    // Los datos secretos de una máquina en la nube.
    [{ url: 'ldap://169.254.169.254:80' }, 'url'],
    [{ url: 'ldaps://no-existe.invalid' }, 'url'],
    [{ base: ' ' }, 'base'],
    [{ clave: '' }, 'clave'],
    [{ filtro: '(memberOf=' }, 'filtro'],
    [{ ca: 'ruta.pem' }, 'ca'],
  ] as const) {
    const r = await probar(cambio);
    expect(r.datos.campo, JSON.stringify(cambio)).toBe(campo);
    expect(r.estado).toBeGreaterThanOrEqual(400);
    expect(r.estado).toBeLessThan(500);
  }

  for (const [error, campo] of [
    [new InvalidCredentialsError('x'), 'clave'],
    [Object.assign(new Error('x'), { code: 'ERR_TLS_CERT_ALTNAME_INVALID' }), 'url'],
    [new Error('self-signed certificate'), 'ca'],
    [new Error('connect ECONNREFUSED'), 'url'],
  ] as const) {
    fallo = error;
    expect(await probar(), error.message).toMatchObject({ estado: 422, datos: { campo } });
    // Si no funciona, tampoco se guarda.
    expect((await luis('PUT', `${ADMIN}/directorio`, DIRECTORIO)).estado).toBe(422);
  }
  expect((await sesion(luis)).hayDirectorio).toBe(false);
});

test('con el correo guardado se confirman las cuentas, con enlaces a la dirección elegida', async () => {
  const luis = await preparar({ urlPublica: null });
  const prueba = await luis('POST', `${ADMIN}/correo/probar`, CORREO);
  expect(prueba.estado).toBe(204);
  // Siempre a quien la pide.
  expect(enviados.map((m) => m.para)).toEqual(['luis@x.com']);

  await luis('PUT', `${ADMIN}/ajustes`, { registroAbierto: true, verificarCorreo: false });
  expect((await luis('PUT', `${ADMIN}/correo`, CORREO)).estado).toBe(204);
  expect((await luis('GET', ADMIN)).datos).toMatchObject({
    hayServidorCorreo: true,
    ajustes: { registroAbierto: true, verificarCorreo: true },
  });
  const eva = await e.registrar('Eva', 'eva@x.com');
  expect(eva.registro.datos).toEqual({ porConfirmar: true });
  expect(enviados.at(-1)?.texto).toContain('https://esquemia.x.com/confirmar#token=');

  for (const [cambio, campo] of [
    [{ servidor: 'smtp://x.com' }, 'servidor'],
    [{ servidor: '169.254.169.254' }, 'servidor'],
    [{ puerto: '' }, 'puerto'],
    [{ puerto: '70000' }, 'puerto'],
    [{ remitente: 'nadie' }, 'remitente'],
    [{ remitente: 'a@x.com\r\nBcc: b@x.com' }, 'remitente'],
    [{ direccion: 'javascript:alert(1)' }, 'direccion'],
  ] as const) {
    const r = await luis('PUT', `${ADMIN}/correo`, { ...CORREO, ...cambio });
    expect(r.datos?.campo, JSON.stringify(cambio)).toBe(campo);
  }
});

test('las pruebas de conexión tienen un límite', async () => {
  const luis = await preparar();
  const estados: number[] = [];
  for (let i = 0; i < 31; i++) {
    estados.push((await luis('POST', `${ADMIN}/directorio/probar`, DIRECTORIO)).estado);
  }
  expect(estados.lastIndexOf(200)).toBe(29);
  expect(estados.at(-1)).toBe(429);
});

test('una contraseña de correo no viaja si el servidor no cifra', async () => {
  await preparar();
  const recibido: string[] = [];
  const servidor = createServer((s) => {
    s.write('220 prueba ESMTP\r\n');
    let enCuerpo = false;
    s.on('data', (trozo) => {
      for (const linea of trozo.toString().split('\r\n').filter(Boolean)) {
        recibido.push(linea);
        if (enCuerpo) {
          if (linea !== '.') continue;
          enCuerpo = false;
          s.write('250 listo\r\n');
        } else if (/^EHLO/i.test(linea)) s.write('250-prueba\r\n250 AUTH PLAIN LOGIN\r\n');
        else if (/^DATA/i.test(linea)) {
          enCuerpo = true;
          s.write('354 sigue\r\n');
        } else if (/^STARTTLS|^AUTH/i.test(linea)) s.write('502 no\r\n');
        else if (/^QUIT/i.test(linea)) s.end('221 adiós\r\n');
        else s.write('250 bien\r\n');
      }
    });
    s.on('error', () => {});
  });
  await new Promise<void>((listo) => servidor.listen(0, '127.0.0.1', listo));
  const { port } = servidor.address() as { port: number };
  const config = { servidor: '127.0.0.1', puerto: port, remitente: 'esquemia@x.com' };
  const mensaje = { para: 'ana@x.com', asunto: 'Hola', texto: 'Hola' };

  await expect(
    crearEnvio({ ...config, usuario: 'esquemia', clave: 'secreta' })(mensaje),
  ).rejects.toThrow();
  expect(recibido.join('\n')).not.toMatch(/AUTH/i);

  // Sin contraseña, un servidor interno que no cifra sí sirve.
  await crearEnvio({ ...config, usuario: '', clave: '' })(mensaje);
  expect(recibido).toContain('RCPT TO:<ana@x.com>');
  servidor.close();
});

const { AD_URL } = process.env;
describe.skipIf(!AD_URL)('con un Active Directory de verdad', () => {
  const datos = {
    tipo: 'ad',
    url: AD_URL,
    base: 'dc=prueba,dc=test',
    usuario: 'servicio@prueba.test',
    clave: 'Clave-Servicio-1',
    grupoAdmin: 'CN=Admins de Esquemia,CN=Users,DC=prueba,DC=test',
  };
  const certificado = () =>
    new Promise<string>((listo, falla) => {
      const { hostname, port } = new URL(AD_URL as string);
      const c = connect({ host: hostname, port: Number(port), rejectUnauthorized: false }, () => {
        const der = c.getPeerCertificate().raw.toString('base64');
        c.destroy();
        listo(`-----BEGIN CERTIFICATE-----\n${der}\n-----END CERTIFICATE-----`);
      }).on('error', falla);
    });

  test('se configura, se prueba y se entra desde la interfaz', async () => {
    const luis = await preparar({ crear: { ...crear, directorio: crearDirectorio } });
    const probar = (cambios = {}) =>
      luis('POST', `${ADMIN}/directorio/probar`, { ...datos, persona: 'ana', ...cambios });
    // Primero pide el certificado, porque lo firmó una autoridad interna.
    expect(await probar()).toMatchObject({ estado: 422, datos: { campo: 'ca' } });
    const ca = await certificado();
    expect((await probar({ ca, clave: 'otra' })).datos.campo).toBe('clave');
    expect((await probar({ ca, base: 'dc=otra,dc=test' })).datos.campo).toBe('base');
    expect((await probar({ ca })).datos.persona).toMatchObject({
      correo: 'ana@prueba.test',
      administra: true,
    });
    expect((await luis('PUT', `${ADMIN}/directorio`, { ...datos, ca })).estado).toBe(204);
    const r = await e.navegador()('POST', '/api/sesion', {
      correo: 'ana',
      contrasena: 'Clave-Ana-1',
    });
    expect(r).toMatchObject({ estado: 200, datos: { esAdministrador: true, enDirectorio: true } });
  });
});
