import { afterEach, describe, expect, test } from 'vitest';
import { leerConfig } from '../src/config.ts';
import { red } from '../src/seguridad.ts';
import { CLAVE, crearEntorno, type Entorno } from './ayuda.ts';

let e: Entorno;
afterEach(() => e.cerrar());

describe('sin servidor de correo', () => {
  test('la primera cuenta administra y las demás no', async () => {
    e = crearEntorno();
    const visita = e.navegador();
    expect((await visita('GET', '/api/sesion')).datos).toMatchObject({
      usuario: null,
      hayCuentas: false,
      registroAbierto: true,
    });
    const ana = await e.registrar('Ana', 'Ana@X.com');
    expect(ana.registro.estado).toBe(201);
    expect((await ana('GET', '/api/sesion')).datos.usuario).toEqual({
      id: 1,
      nombre: 'Ana',
      correo: 'ana@x.com',
      esAdministrador: true,
      conectaBases: true,
      conContrasena: true,
      enDirectorio: false,
    });
    const otra = await e.registrar('Ana', 'otra@x.com');
    expect((await otra('GET', '/api/sesion')).datos.usuario.esAdministrador).toBe(false);
  });

  test('el nombre se repite, el correo no aunque cambien las mayúsculas', async () => {
    e = crearEntorno();
    await e.registrar('Ana', 'ana@x.com');
    const { registro } = await e.registrar('Ana', 'ANA@x.com');
    expect(registro.estado).toBe(409);
    expect(registro.datos.campo).toBe('correo');
  });

  test('valida los datos e indica el campo', async () => {
    e = crearEntorno();
    const visita = e.navegador();
    const mala = await visita('POST', '/api/cuenta', {
      nombre: 'Ana',
      correo: 'ana',
      contrasena: CLAVE,
    });
    expect(mala).toMatchObject({ estado: 400, datos: { campo: 'correo' } });
    const corta = await visita('POST', '/api/cuenta', {
      nombre: 'Ana',
      correo: 'ana@x.com',
      contrasena: 'corta',
    });
    expect(corta).toMatchObject({ estado: 400, datos: { campo: 'contrasena' } });
    expect((await visita('POST', '/api/cuenta')).estado).toBe(400);
  });

  test('entrar, salir y cerrar todas las sesiones', async () => {
    e = crearEntorno();
    const uno = await e.registrar('Ana', 'ana@x.com');
    const dos = e.navegador();
    const r = await dos('POST', '/api/sesion', { correo: 'ANA@x.com', contrasena: CLAVE });
    expect(r.estado).toBe(200);
    const cookie = String(r.respuesta.headers['set-cookie']);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);

    await dos('DELETE', '/api/sesion');
    expect((await dos('GET', '/api/proyectos')).estado).toBe(401);
    expect((await uno('GET', '/api/proyectos')).estado).toBe(200);

    await dos('POST', '/api/sesion', { correo: 'ana@x.com', contrasena: CLAVE });
    await dos('DELETE', '/api/sesiones');
    expect((await uno('GET', '/api/proyectos')).estado).toBe(401);
  });

  test('cinco contraseñas malas bloquean, sin afectar a otras cuentas', async () => {
    e = crearEntorno();
    await e.registrar('Ana', 'ana@x.com');
    await e.registrar('Beto', 'beto@x.com');
    const visita = e.navegador();
    const entrar = (correo: string, contrasena: string) =>
      visita('POST', '/api/sesion', { correo, contrasena });
    const mala = await entrar('ana@x.com', 'mala');
    const sinCuenta = await entrar('nadie@x.com', 'mala');
    expect(mala.datos).toEqual(sinCuenta.datos);
    for (let i = 0; i < 4; i++) expect((await entrar('ana@x.com', 'mala')).estado).toBe(401);
    expect((await entrar('ana@x.com', CLAVE)).estado).toBe(429);
    expect((await entrar('beto@x.com', CLAVE)).estado).toBe(200);
  });

  test('cambiar la contraseña pide la actual y cierra las otras sesiones', async () => {
    e = crearEntorno();
    const uno = await e.registrar('Ana', 'ana@x.com');
    const dos = e.navegador();
    await dos('POST', '/api/sesion', { correo: 'ana@x.com', contrasena: CLAVE });
    const nueva = 'otra clave larga';
    expect(
      (await uno('POST', '/api/cuenta/contrasena', { actual: 'mala', nueva })).datos.campo,
    ).toBe('actual');
    expect((await uno('POST', '/api/cuenta/contrasena', { actual: CLAVE, nueva })).estado).toBe(
      204,
    );
    expect((await uno('GET', '/api/proyectos')).estado).toBe(200);
    expect((await dos('GET', '/api/proyectos')).estado).toBe(401);
  });

  test('cambiar nombre y correo, y borrar la cuenta', async () => {
    e = crearEntorno();
    await e.registrar('Admin', 'admin@x.com');
    const ana = await e.registrar('Ana', 'ana@x.com');
    await ana('POST', '/api/proyectos', { nombre: 'Tienda' });
    expect((await ana('PATCH', '/api/cuenta', { nombre: 'Ana María' })).estado).toBe(204);
    const ocupado = { correo: 'admin@x.com', contrasena: CLAVE };
    expect((await ana('POST', '/api/cuenta/correo', ocupado)).estado).toBe(409);
    const libre = { correo: 'ana2@x.com', contrasena: CLAVE };
    expect((await ana('POST', '/api/cuenta/correo', libre)).datos).toEqual({ porConfirmar: false });
    expect((await ana('GET', '/api/sesion')).datos.usuario).toMatchObject({
      nombre: 'Ana María',
      correo: 'ana2@x.com',
    });
    expect((await ana('POST', '/api/cuenta/borrar', { contrasena: 'mala' })).estado).toBe(400);
    expect((await ana('POST', '/api/cuenta/borrar', { contrasena: CLAVE })).estado).toBe(204);
    expect(await e.base.selectFrom('proyecto').select('id').execute()).toEqual([]);
  });

  test('recuperar la contraseña con un enlace de administración', async () => {
    e = crearEntorno();
    const admin = await e.registrar('Admin', 'admin@x.com');
    const ana = await e.registrar('Ana', 'ana@x.com');
    expect((await ana('POST', '/api/cuenta/recuperar', { correo: 'ana@x.com' })).estado).toBe(409);
    expect((await ana('POST', '/api/administracion/cuentas/1/enlace')).estado).toBe(403);
    const { ruta } = (await admin('POST', '/api/administracion/cuentas/2/enlace')).datos;
    const cambio = { token: ruta.split('=')[1], contrasena: 'otra clave larga' };
    expect((await e.navegador()('POST', '/api/cuenta/restablecer', cambio)).estado).toBe(204);
    expect((await ana('GET', '/api/proyectos')).estado).toBe(401);
    expect((await e.navegador()('POST', '/api/cuenta/restablecer', cambio)).estado).toBe(400);
  });

  test('siempre queda una cuenta administradora', async () => {
    e = crearEntorno();
    const admin = await e.registrar('Admin', 'admin@x.com');
    const antes = async (quien: typeof admin) => (await quien('GET', '/api/cuenta/borrar')).datos;
    const unicas = async (quien: typeof admin) =>
      (await quien('GET', '/api/administracion')).datos.cuentas
        .filter((c: { unicaAdministradora: boolean }) => c.unicaAdministradora)
        .map((c: { id: number }) => c.id);
    expect((await e.navegador()('GET', '/api/cuenta/borrar')).estado).toBe(401);
    expect(await antes(admin)).toEqual({
      compartidos: [],
      ultimaCuenta: true,
      unicaAdministradora: false,
    });
    const ana = await e.registrar('Ana', 'ana@x.com');
    expect(await antes(admin)).toMatchObject({ ultimaCuenta: false, unicaAdministradora: true });
    expect(await antes(ana)).toMatchObject({ ultimaCuenta: false, unicaAdministradora: false });
    expect(await unicas(admin)).toEqual([1]);
    const rol = (id: number, esAdministrador: boolean) =>
      admin('PATCH', `/api/administracion/cuentas/${id}`, {
        nivel: esAdministrador ? 'administra' : 'usuario',
      });
    expect((await rol(1, false)).estado).toBe(409);
    expect((await admin('GET', '/api/sesion')).datos.usuario.esAdministrador).toBe(true);
    expect((await admin('POST', '/api/cuenta/borrar', { contrasena: CLAVE })).estado).toBe(409);
    await rol(2, true);
    expect(await unicas(admin)).toEqual([]);
    expect(await antes(admin)).toMatchObject({ unicaAdministradora: false });
    expect((await admin('POST', '/api/cuenta/borrar', { contrasena: CLAVE })).estado).toBe(204);
    expect((await ana('GET', '/api/administracion')).datos.cuentas).toHaveLength(1);

    // Al borrar la última, la instalación vuelve a empezar.
    expect(await unicas(ana)).toEqual([2]);
    expect(await antes(ana)).toMatchObject({ ultimaCuenta: true });
    expect((await ana('POST', '/api/cuenta/borrar', { contrasena: CLAVE })).estado).toBe(204);
    expect((await e.navegador()('GET', '/api/sesion')).datos.hayCuentas).toBe(false);
    const nueva = await e.registrar('Nueva', 'nueva@x.com');
    expect((await nueva('GET', '/api/sesion')).datos.usuario.esAdministrador).toBe(true);
  });

  test('cerrar el registro', async () => {
    e = crearEntorno();
    const admin = await e.registrar('Admin', 'admin@x.com');
    await admin('PUT', '/api/administracion/ajustes', {
      registroAbierto: false,
      verificarCorreo: true,
    });
    expect((await e.registrar('Ana', 'ana@x.com')).registro.estado).toBe(403);
  });

  test('rechaza cambios pedidos desde otra página', async () => {
    e = crearEntorno();
    const pedir = (origin: string) =>
      e.app.inject({
        method: 'POST',
        url: '/api/cuenta/recuperar',
        headers: { origin, host: 'interno:3000' },
        payload: { correo: 'ana@x.com' },
      });
    expect((await pedir('http://malo.test')).statusCode).toBe(403);
    expect((await pedir('null')).statusCode).toBe(403);
    expect((await pedir('http://esquemia.test')).statusCode).toBe(409);
    expect((await pedir('http://interno:3000')).statusCode).toBe(409);
  });

  test('la cookie es segura cuando la dirección es HTTPS', async () => {
    e = crearEntorno({ urlPublica: 'https://esquemia.test' });
    const { registro } = await e.registrar('Ana', 'ana@x.com');
    expect(String(registro.respuesta.headers['set-cookie'])).toMatch(/Secure/);
  });

  test('sin HTTPS dice por dónde entrar, porque la cookie segura no se guardaría', async () => {
    e = crearEntorno({ urlPublica: 'https://esquemia.test' });
    const entrar = (host: string) =>
      e.app.inject({
        method: 'POST',
        url: '/api/sesion',
        headers: { origin: `http://${host}`, host },
        payload: { correo: 'ana@x.com', contrasena: CLAVE },
      });
    const r = await entrar('192.168.1.5:3000');
    expect(r.statusCode).toBe(403);
    expect(r.json().error).toContain('https://esquemia.test');
    expect((await entrar('localhost:3000')).statusCode).toBe(401);
  });

  test('las direcciones de un mismo bloque de IPv6 cuentan como una', () => {
    expect(red('2001:db8:1:2:aaaa::1')).toBe(red('2001:DB8:1:2::9'));
    expect(red('2001:db8:1:2::1')).not.toBe(red('2001:db8:1:3::1'));
    expect(red('::1')).toBe('0:0:0:0');
    expect(red('10.0.0.1')).toBe('10.0.0.1');
    expect(red('::ffff:10.0.0.1')).toBe('::ffff:10.0.0.1');
  });
});

describe('con servidor de correo', () => {
  test('hay que confirmar el correo para entrar', async () => {
    e = crearEntorno({ conCorreo: true });
    expect((await e.registrar('Admin', 'admin@x.com')).registro.datos.porConfirmar).toBe(false);
    const ana = await e.registrar('Ana', 'ana@x.com');
    expect(ana.registro.datos).toEqual({ porConfirmar: true });
    const entrar = () => ana('POST', '/api/sesion', { correo: 'ana@x.com', contrasena: CLAVE });
    expect((await entrar()).estado).toBe(403);
    const token = e.tokenPara('ana@x.com');
    expect((await ana('POST', '/api/cuenta/confirmar', { token })).estado).toBe(200);
    expect((await ana('POST', '/api/cuenta/confirmar', { token })).estado).toBe(400);
    expect((await entrar()).estado).toBe(200);
  });

  test('registrarse con un correo usado responde igual y avisa a su dueña', async () => {
    e = crearEntorno({ conCorreo: true });
    await e.registrar('Admin', 'admin@x.com');
    const nueva = await e.registrar('Ana', 'ana@x.com');
    const repetida = await e.registrar('Intrusa', 'admin@x.com');
    expect(repetida.registro.estado).toBe(nueva.registro.estado);
    expect(repetida.registro.datos).toEqual(nueva.registro.datos);
    expect(e.correos.at(-1)).toMatchObject({
      para: 'admin@x.com',
      asunto: 'Ya tienes una cuenta en Esquemia',
    });
  });

  test('un registro sin confirmar no deja su contraseña en un correo ajeno', async () => {
    e = crearEntorno({ conCorreo: true });
    await e.registrar('Admin', 'admin@x.com');
    const intruso = e.navegador();
    const contrasena = 'clave del intruso';
    await intruso('POST', '/api/cuenta', { nombre: 'X', correo: 'ana@x.com', contrasena });
    const viejo = e.tokenPara('ana@x.com');
    const ana = await e.registrar('Ana', 'ana@x.com');
    expect((await ana('POST', '/api/cuenta/confirmar', { token: viejo })).estado).toBe(400);
    const entrar = (c: string) =>
      ana('POST', '/api/sesion', { correo: 'ana@x.com', contrasena: c });
    // El último intento tampoco manda: pudo no ser de Ana. Elige quien abre el correo.
    await intruso('POST', '/api/cuenta', { nombre: 'X', correo: 'ana@x.com', contrasena });
    const token = e.tokenPara('ana@x.com');
    const { elegir } = (await ana('POST', '/api/cuenta/confirmar', { token })).datos;
    expect((await entrar(contrasena)).estado).toBe(401);
    expect((await entrar(CLAVE)).estado).toBe(401);
    const cambio = { token: elegir, contrasena: 'la que eligió Ana' };
    expect((await ana('POST', '/api/cuenta/restablecer', cambio)).estado).toBe(204);
    expect((await entrar(contrasena)).estado).toBe(401);
    expect((await entrar(cambio.contrasena)).estado).toBe(200);
  });

  test('registrarse dos veces con la misma contraseña no pide elegirla', async () => {
    e = crearEntorno({ conCorreo: true });
    await e.registrar('Admin', 'admin@x.com');
    await e.registrar('Ana', 'ana@x.com');
    const ana = await e.registrar('Ana', 'ana@x.com');
    const token = e.tokenPara('ana@x.com');
    expect((await ana('POST', '/api/cuenta/confirmar', { token })).datos).toEqual({ elegir: null });
    const entrada = { correo: 'ana@x.com', contrasena: CLAVE };
    expect((await ana('POST', '/api/sesion', entrada)).estado).toBe(200);
  });

  test('recuperar la contraseña responde igual exista o no la cuenta', async () => {
    e = crearEntorno({ conCorreo: true });
    const ana = await e.registrar('Ana', 'ana@x.com');
    const visita = e.navegador();
    const recuperar = (correo: string) => visita('POST', '/api/cuenta/recuperar', { correo });
    expect((await recuperar('nadie@x.com')).estado).toBe(202);
    expect(e.correos).toHaveLength(0);
    expect((await recuperar('ana@x.com')).estado).toBe(202);
    const token = e.tokenPara('ana@x.com');
    expect((await visita('POST', '/api/cuenta/confirmar', { token })).estado).toBe(400);
    const cambio = { token, contrasena: 'otra clave larga' };
    expect((await visita('POST', '/api/cuenta/restablecer', cambio)).estado).toBe(204);
    expect((await ana('GET', '/api/proyectos')).estado).toBe(401);
  });

  test('un enlace vencido no sirve', async () => {
    e = crearEntorno({ conCorreo: true });
    await e.registrar('Ana', 'ana@x.com');
    const visita = e.navegador();
    await visita('POST', '/api/cuenta/recuperar', { correo: 'ana@x.com' });
    await e.base
      .updateTable('token_correo')
      .set({ fecha_expiracion: '2020-01-01T00:00:00.000Z' })
      .execute();
    const cambio = { token: e.tokenPara('ana@x.com'), contrasena: 'otra clave larga' };
    expect((await visita('POST', '/api/cuenta/restablecer', cambio)).estado).toBe(400);
  });

  test('recuperar la cuenta anula el cambio de correo que pidió otra persona', async () => {
    e = crearEntorno({ conCorreo: true });
    const intruso = await e.registrar('Ana', 'ana@x.com');
    const suyo = { correo: 'intruso@x.com', contrasena: CLAVE };
    const visita = e.navegador();
    const restablecer = async () => {
      await visita('POST', '/api/cuenta/recuperar', { correo: 'ana@x.com' });
      const token = e.tokenPara('ana@x.com');
      return visita('POST', '/api/cuenta/restablecer', { token, contrasena: 'otra clave larga' });
    };
    await intruso('POST', '/api/cuenta/correo', suyo);
    expect((await restablecer()).estado).toBe(204);
    const token = e.tokenPara('intruso@x.com');
    expect((await visita('POST', '/api/cuenta/confirmar', { token })).estado).toBe(400);
    expect(await e.base.selectFrom('usuario').select('correo').execute()).toEqual([
      { correo: 'ana@x.com' },
    ]);
  });

  test('registrarse de nuevo no cambia la contraseña de una cuenta administradora', async () => {
    e = crearEntorno({ conCorreo: true });
    const ana = await e.registrar('Ana', 'ana@x.com');
    await e.base.updateTable('usuario').set({ correo_verificado: 0 }).execute();
    await e.registrar('Intrusa', 'ana@x.com');
    expect(e.correos.at(-1)?.asunto).toBe('Ya tienes una cuenta en Esquemia');
    expect((await ana('GET', '/api/proyectos')).estado).toBe(200);
  });

  test('una cuenta no puede escribirle a muchas direcciones', async () => {
    e = crearEntorno({ conCorreo: true });
    const ana = await e.registrar('Ana', 'ana@x.com');
    const estados = [];
    for (let i = 0; i < 6; i++) {
      const datos = { correo: `otra${i}@x.com`, contrasena: CLAVE };
      estados.push((await ana('POST', '/api/cuenta/correo', datos)).estado);
    }
    expect(estados).toEqual([200, 200, 200, 200, 200, 429]);
  });

  test('el correo nuevo se confirma antes de usarse', async () => {
    e = crearEntorno({ conCorreo: true });
    const ana = await e.registrar('Ana', 'ana@x.com');
    const datos = { correo: 'nuevo@x.com', contrasena: CLAVE };
    expect((await ana('POST', '/api/cuenta/correo', datos)).datos).toEqual({ porConfirmar: true });
    const correo = async () => (await ana('GET', '/api/sesion')).datos.usuario.correo;
    expect(await correo()).toBe('ana@x.com');
    await ana('POST', '/api/cuenta/confirmar', { token: e.tokenPara('nuevo@x.com') });
    expect(await correo()).toBe('nuevo@x.com');
    expect(e.correos.at(-1)?.para).toBe('ana@x.com');
  });
});

test('la configuración de correo exige dirección pública y remitente', async () => {
  e = crearEntorno();
  expect(() => leerConfig({ SMTP_URL: 'smtp://x' })).toThrow(/URL_PUBLICA/);
  expect(leerConfig({ URL_PUBLICA: 'https://x.com/' }).urlPublica).toBe('https://x.com');
});

test('la configuración avisa de una dirección mal escrita y entiende «sí»', () => {
  expect(() => leerConfig({ URL_PUBLICA: 'esquemia.test' })).toThrow('URL_PUBLICA');
  expect(() => leerConfig({ URL_PUBLICA: 'localhost:3000' })).toThrow('URL_PUBLICA');
  expect(leerConfig({ URL_PUBLICA: ' https://esquemia.test/ ' }).urlPublica).toBe(
    'https://esquemia.test',
  );
  expect(leerConfig({ CONFIAR_PROXY: 'Sí' }).confiarProxy).toBe(true);
  expect(leerConfig({ CONFIAR_PROXY: '' }).confiarProxy).toBe(false);
});
