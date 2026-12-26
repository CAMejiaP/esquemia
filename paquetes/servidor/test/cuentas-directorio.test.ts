import { afterEach, beforeEach, expect, test } from 'vitest';
import { repasarCuentas } from '../src/cuentas-directorio.ts';
import type { Directorio, Persona } from '../src/directorio.ts';
import { CLAVE, crearEntorno, type Entorno } from './ayuda.ts';

const CLAVE_AD = 'clave del directorio';

let personas: (Persona & { usuario: string })[];
let caido: boolean;
let comprobadas: number;
let e: Entorno;

const buscar = async (coincide: (p: Persona & { usuario: string }) => boolean) => {
  if (caido) throw new Error('sin conexión');
  return personas.find(coincide) ?? null;
};
const directorio: Directorio = {
  buscar: (nombre) => buscar((p) => p.usuario === nombre || p.correo === nombre),
  buscarPorId: (id) => buscar((p) => p.id === id),
  comprobar: async (persona, contrasena) => {
    comprobadas += 1;
    return persona !== null && contrasena === CLAVE_AD;
  },
};

const persona = (usuario: string, cambios: Partial<Persona> = {}) => ({
  id: `id-${usuario}`,
  dn: `CN=${usuario}`,
  nombre: usuario,
  correo: `${usuario}@x.com`,
  administra: false,
  conecta: false,
  usuario,
  ...cambios,
});

const entrar = async (correo: string, contrasena = CLAVE_AD) => {
  const pedir = e.navegador();
  return Object.assign(pedir, { r: await pedir('POST', '/api/sesion', { correo, contrasena }) });
};

beforeEach(() => {
  personas = [persona('ana'), persona('beto')];
  caido = false;
  comprobadas = 0;
  e = crearEntorno({ directorio });
});
afterEach(() => e.cerrar());

test('la cuenta se crea sola la primera vez, aunque el registro esté cerrado', async () => {
  const admin = await e.registrar('Admin', 'admin@x.com');
  const ajustes = { registroAbierto: false, verificarCorreo: true, mcp: false };
  await admin('PUT', '/api/administracion/ajustes', ajustes);

  const ana = await entrar('ANA');
  expect(ana.r).toMatchObject({
    estado: 200,
    datos: {
      nombre: 'ana',
      correo: 'ana@x.com',
      esAdministrador: false,
      conectaBases: false,
      conContrasena: false,
      enDirectorio: true,
    },
  });
  expect((await ana('GET', '/api/proyectos')).estado).toBe(200);
  expect((await entrar('ana@x.com')).r.datos.id).toBe(ana.r.datos.id);
  expect((await entrar('ana', 'mala')).r.estado).toBe(401);
  expect((await entrar('nadie')).r.datos).toEqual((await entrar('ana', 'mala')).r.datos);
});

test('las cuentas con contraseña de Esquemia entran aunque el directorio no responda', async () => {
  await e.registrar('Admin', 'admin@x.com');
  caido = true;
  expect((await entrar('admin@x.com', CLAVE)).r.estado).toBe(200);
  expect((await entrar('ana')).r.estado).toBe(503);
});

test('la primera cuenta es de Esquemia, para no depender del directorio', async () => {
  expect((await entrar('ana')).r.estado).toBe(409);
  expect((await e.navegador()('GET', '/api/sesion')).datos.hayCuentas).toBe(false);
});

test('sin correo en el directorio no se crea la cuenta', async () => {
  await e.registrar('Admin', 'admin@x.com');
  personas = [persona('ana', { correo: null })];
  expect((await entrar('ana')).r).toMatchObject({ estado: 403 });
});

test('la cuenta sigue siendo la misma si cambian el usuario y el correo', async () => {
  await e.registrar('Admin', 'admin@x.com');
  const { r } = await entrar('ana');
  personas = [persona('anita', { id: 'id-ana' })];
  expect((await entrar('anita')).r.datos).toMatchObject({ id: r.datos.id, correo: 'anita@x.com' });
  personas = [persona('anita', { id: 'id-ana', correo: 'admin@x.com' })];
  expect((await entrar('anita')).r.datos).toMatchObject({ id: r.datos.id, correo: 'anita@x.com' });
});

test('el grupo da y quita el rol, sin tocar el que se dio en Esquemia', async () => {
  const admin = await e.registrar('Admin', 'admin@x.com');
  personas = [persona('ana', { administra: true }), persona('beto')];
  const ana = await entrar('ana');
  const beto = await entrar('beto');
  expect(ana.r.datos.esAdministrador).toBe(true);
  const rol = (id: number, esAdministrador: boolean) =>
    admin('PATCH', `/api/administracion/cuentas/${id}`, {
      nivel: esAdministrador ? 'administra' : 'usuario',
    });
  expect((await rol(ana.r.datos.id, false)).estado).toBe(409);
  expect((await rol(beto.r.datos.id, true)).estado).toBe(204);
  const { cuentas } = (await admin('GET', '/api/administracion')).datos;
  expect(cuentas.map((c: { administraPorGrupo: boolean }) => c.administraPorGrupo)).toEqual([
    false,
    true,
    false,
  ]);

  personas = [persona('ana'), persona('beto')];
  await repasarCuentas(e.base, directorio);
  expect((await ana('GET', '/api/administracion')).estado).toBe(403);
  expect((await beto('GET', '/api/administracion')).estado).toBe(200);
});

test('a quien desactivan en el directorio se le cierra la sesión', async () => {
  const admin = await e.registrar('Admin', 'admin@x.com');
  const ana = await entrar('ana');
  const beto = await entrar('beto');

  caido = true;
  await expect(repasarCuentas(e.base, directorio)).rejects.toThrow();
  expect((await ana('GET', '/api/proyectos')).estado).toBe(200);

  caido = false;
  personas = [persona('beto')];
  await repasarCuentas(e.base, directorio);
  expect((await ana('GET', '/api/proyectos')).estado).toBe(401);
  expect((await beto('GET', '/api/proyectos')).estado).toBe(200);
  expect((await admin('GET', '/api/proyectos')).estado).toBe(200);
});

test('una cuenta con el mismo correo no se une sola: hay que probar las dos contraseñas', async () => {
  const admin = await e.registrar('Ana', 'ana@x.com');
  expect((await entrar('ana')).r.estado).toBe(409);

  const unir = (contrasenaDirectorio: string, contrasena: string, usuario = 'ana') =>
    admin('POST', '/api/cuenta/directorio', { usuario, contrasenaDirectorio, contrasena });
  expect((await unir(CLAVE_AD, 'mala')).datos.campo).toBe('contrasena');
  expect((await unir('mala', CLAVE)).datos.campo).toBe('usuario');
  expect((await unir(CLAVE_AD, CLAVE)).estado).toBe(204);

  // No estar en el grupo no le quita el rol que ya tenía, y entra con cualquiera de las dos.
  const unida = { id: 1, esAdministrador: true, conContrasena: true, enDirectorio: true };
  expect((await entrar('ana')).r.datos).toMatchObject(unida);
  expect((await entrar('ana@x.com', CLAVE)).r.datos).toMatchObject(unida);

  await entrar('beto');
  expect((await unir(CLAVE_AD, CLAVE, 'beto')).estado).toBe(409);
});

test('un registro sin confirmar no le quita el correo a quien está en el directorio', async () => {
  await e.cerrar();
  e = crearEntorno({ directorio, conCorreo: true });
  await e.registrar('Admin', 'admin@x.com');
  await e.registrar('Intruso', 'ana@x.com');
  expect((await entrar('ana')).r).toMatchObject({ estado: 200, datos: { nombre: 'ana' } });
  expect((await entrar('ana@x.com', CLAVE)).r.estado).toBe(401);
  await e.registrar('Intruso', 'ana@x.com');
  expect((await entrar('ana')).r.datos.nombre).toBe('ana');
});

test('sin contraseña propia, no se cambia ni se recupera en Esquemia', async () => {
  await e.cerrar();
  e = crearEntorno({ directorio, conCorreo: true });
  const admin = await e.registrar('Admin', 'admin@x.com');
  const ana = await entrar('ana');
  const nueva = { actual: CLAVE_AD, nueva: 'otra clave larga' };
  expect((await ana('POST', '/api/cuenta/contrasena', nueva)).estado).toBe(409);
  const correo = { correo: 'otra@x.com', contrasena: CLAVE_AD };
  expect((await ana('POST', '/api/cuenta/correo', correo)).estado).toBe(409);
  const enlace = `/api/administracion/cuentas/${ana.r.datos.id}/enlace`;
  expect((await admin('POST', enlace)).estado).toBe(409);
  expect((await ana('POST', '/api/cuenta/recuperar', { correo: 'ana@x.com' })).estado).toBe(202);
  expect(e.correos.at(-1)?.asunto).toContain('la de tu organización');
  expect(e.tokenPara('ana@x.com')).toBe('');
});

test('para borrar la cuenta se pide la contraseña del directorio', async () => {
  await e.registrar('Admin', 'admin@x.com');
  const ana = await entrar('ana');
  expect((await ana('POST', '/api/cuenta/borrar', { contrasena: 'mala' })).estado).toBe(400);
  expect((await ana('POST', '/api/cuenta/borrar', { contrasena: CLAVE_AD })).estado).toBe(204);
});

test('los intentos con el usuario y con el correo se cuentan juntos', async () => {
  await e.registrar('Admin', 'admin@x.com');
  for (let i = 0; i < 3; i++) {
    await entrar('ana', 'mala');
    await entrar('ana@x.com', 'mala');
  }
  expect(comprobadas).toBe(5);
  expect((await entrar('ana')).r.estado).toBe(429);
  expect((await entrar('beto')).r.estado).toBe(200);
});

test('un registro sin confirmar con el que ya se comparte algo no se reemplaza', async () => {
  await e.cerrar();
  e = crearEntorno({ directorio, conCorreo: true });
  const admin = await e.registrar('Admin', 'admin@x.com');
  const verificar = (verificarCorreo: boolean) =>
    admin('PUT', '/api/administracion/ajustes', {
      registroAbierto: true,
      verificarCorreo,
      mcp: false,
    });
  await verificar(false);
  const ana = await e.registrar('Ana', 'ana@x.com');
  const { id } = (await admin('POST', '/api/proyectos', { nombre: 'Tienda' })).datos;
  const invitacion = { correo: 'ana@x.com', rol: 'editor' };
  expect((await admin('POST', `/api/proyectos/${id}/miembros`, invitacion)).estado).toBe(201);
  await verificar(true);

  // Ni el directorio ni un registro nuevo con ese correo le quitan la cuenta o la contraseña.
  expect((await entrar('ana')).r.estado).toBe(409);
  await e.registrar('Intruso', 'ana@x.com');
  expect((await ana('GET', `/api/proyectos/${id}`)).estado).toBe(200);
});

test('siempre queda una cuenta administradora que no depende del directorio', async () => {
  const admin = await e.registrar('Admin', 'admin@x.com');
  personas = [persona('ana', { administra: true })];
  await entrar('ana');
  const { id } = (await admin('GET', '/api/sesion')).datos.usuario;
  const { cuentas } = (await admin('GET', '/api/administracion')).datos;
  expect(cuentas).toMatchObject([
    { id, unicaAdministradora: true },
    { administraPorGrupo: true, unicaAdministradora: false },
  ]);
  expect((await admin('GET', '/api/cuenta/borrar')).datos.unicaAdministradora).toBe(true);
  const quitar = { nivel: 'usuario' };
  expect((await admin('PATCH', `/api/administracion/cuentas/${id}`, quitar)).estado).toBe(409);
  expect((await admin('POST', '/api/cuenta/borrar', { contrasena: CLAVE })).estado).toBe(409);
});

test('el grupo de conexiones da ese nivel, y lo quita al salir de él', async () => {
  personas = [persona('ana', { conecta: true }), persona('beto')];
  const admin = await e.registrar('Admin', 'admin@x.com');
  const usuario = async (quien: Awaited<ReturnType<typeof entrar>>) =>
    (await quien('GET', '/api/sesion')).datos.usuario;
  const ana = await entrar('ana');
  const beto = await entrar('beto');
  expect(await usuario(ana)).toMatchObject({ conectaBases: true, esAdministrador: false });
  expect((await usuario(beto)).conectaBases).toBe(false);
  const nivel = async (quien: typeof ana, cual: string) =>
    (
      await admin('PATCH', `/api/administracion/cuentas/${(await usuario(quien)).id}`, {
        nivel: cual,
      })
    ).estado;
  expect(await nivel(ana, 'usuario')).toBe(409);
  // Hacerla administradora y quitárselo no toca lo que da el grupo.
  expect(await nivel(ana, 'administra')).toBe(204);
  expect(await nivel(ana, 'conecta')).toBe(204);
  expect(await nivel(beto, 'conecta')).toBe(204);
  personas = [persona('ana'), persona('beto')];
  await repasarCuentas(e.base, directorio);
  expect((await usuario(ana)).conectaBases).toBe(false);
  // Quien lo recibió en Esquemia lo conserva.
  expect((await usuario(beto)).conectaBases).toBe(true);
});
