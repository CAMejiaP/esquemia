import { readFileSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { type DatosConexion, diagramaVacio, fotoVacia } from '@esquemia/nucleo';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { crearEntorno, type Entorno } from './ayuda.ts';

const SECRETO = 'clave-de-la-base';
const datos = (cambios: Partial<DatosConexion> & { contrasena?: string | null } = {}) => ({
  nombre: 'Producción',
  motor: 'mysql',
  servidor: 'db.local',
  puerto: 3306,
  base: 'tienda',
  esquema: '',
  usuario: 'lector',
  cifrado: 'verificar',
  ca: '',
  contrasena: null,
  ...cambios,
});

let e: Entorno;
let ana: Awaited<ReturnType<Entorno['registrar']>>;
let beto: typeof ana;
let diagrama: number;
beforeEach(async () => {
  e = crearEntorno();
  // La primera cuenta administra.
  ana = await e.registrar('Ana', 'ana@x.com');
  beto = await e.registrar('Beto', 'beto@x.com');
  const proyecto = (await ana('POST', '/api/proyectos', { nombre: 'P', descripcion: '' })).datos.id;
  diagrama = (
    await ana('POST', `/api/proyectos/${proyecto}/diagramas`, { nombre: 'D', motor: 'mysql' })
  ).datos.id;
  await ana('POST', `/api/proyectos/${proyecto}/miembros`, { correo: 'beto@x.com', rol: 'lector' });
});
afterEach(() => e.cerrar());

const activar = (servidores = ['db.local']) =>
  ana('PUT', '/api/administracion/conexiones', { activas: true, servidores });

test('están apagadas hasta que quien administra las activa', async () => {
  expect((await ana('GET', '/api/conexiones')).datos).toEqual({ activas: false, conexiones: [] });
  expect((await ana('POST', '/api/conexiones', datos())).estado).toBe(403);
  expect((await beto('GET', '/api/administracion/conexiones')).estado).toBe(403);
  const encender = { activas: true, servidores: [] };
  expect((await beto('PUT', '/api/administracion/conexiones', encender)).estado).toBe(403);
  expect((await activar(['db.local', 'http://x'])).estado).toBe(400);
  expect((await activar(['10.0.0.0/99'])).estado).toBe(400);
  expect((await activar(['db.local', '10.0.0.0/8'])).estado).toBe(204);
  expect((await ana('GET', '/api/administracion/conexiones')).datos).toEqual({
    activas: true,
    servidores: ['db.local', '10.0.0.0/8'],
  });
  // Los otros ajustes no se mezclan con estos.
  expect((await ana('GET', '/api/administracion')).datos.ajustes).toEqual({
    registroAbierto: true,
    verificarCorreo: true,
  });
  expect((await ana('POST', '/api/conexiones', datos())).estado).toBe(201);
});

test('la contraseña solo se guarda si se pide, cifrada, y nunca vuelve', async () => {
  await activar();
  const { id } = (await ana('POST', '/api/conexiones', datos())).datos;
  const lista = async () => (await ana('GET', '/api/conexiones')).datos.conexiones;
  expect(await lista()).toMatchObject([{ id, nombre: 'Producción', guardada: false }]);

  await ana('PUT', `/api/conexiones/${id}`, datos({ contrasena: SECRETO }));
  const [guardada] = await lista();
  expect(guardada).toMatchObject({ guardada: true });
  expect(guardada).not.toHaveProperty('contrasena');
  expect(JSON.stringify(guardada)).not.toContain(SECRETO);
  const fila = () => e.base.selectFrom('conexion').select('contrasena').executeTakeFirstOrThrow();
  expect((await fila()).contrasena).not.toContain(SECRETO);

  const clave = join(e.carpeta, 'esquemia.clave');
  expect(statSync(clave).mode & 0o777).toBe(0o600);
  // Cambiar solo el nombre la conserva.
  await ana('PUT', `/api/conexiones/${id}`, datos({ nombre: 'Otra' }));
  expect(await lista()).toMatchObject([{ nombre: 'Otra', guardada: true }]);
  // Si se envía a otro servidor hay que volver a escribirla.
  await ana('PUT', `/api/conexiones/${id}`, datos({ servidor: 'otro.local' }));
  expect((await fila()).contrasena).toBeNull();

  await ana('PUT', `/api/conexiones/${id}`, datos({ contrasena: SECRETO }));
  // Lo que pasa al restaurar una copia en otro servidor: los datos sin su clave.
  const antes = readFileSync(clave, 'utf8');
  renameSync(clave, `${clave}.x`);
  expect(await lista()).toMatchObject([{ guardada: false }]);
  await ana('POST', '/api/conexiones', datos({ contrasena: 'x' }));
  expect(readFileSync(clave, 'utf8')).not.toBe(antes);
  expect((await lista()).map((c: { guardada: boolean }) => c.guardada)).toEqual([false, true]);

  const otra = (await lista())[1].id;
  expect((await ana('DELETE', `/api/conexiones/${otra}/contrasena`)).estado).toBe(204);
  expect((await lista())[1].guardada).toBe(false);
});

test('la contraseña no se puede mudar a otra conexión ni a otro servidor', async () => {
  await activar();
  await ana('POST', '/api/conexiones', datos({ contrasena: SECRETO }));
  const guardada = async () => (await ana('GET', '/api/conexiones')).datos.conexiones[0].guardada;
  expect(await guardada()).toBe(true);
  const cambios = [{ servidor: 'ajeno.local' }, { cifrado: 'no' }, { ca: 'otra' }] as const;
  for (const cambio of cambios) {
    const antes = await e.base.selectFrom('conexion').selectAll().executeTakeFirstOrThrow();
    await e.base.updateTable('conexion').set(cambio).execute();
    expect(await guardada()).toBe(false);
    await e.base.updateTable('conexion').set(antes).execute();
  }
});

test('una conexión es de quien la crea: nadie más la ve ni la usa', async () => {
  await activar();
  const { id } = (await ana('POST', '/api/conexiones', datos({ contrasena: SECRETO }))).datos;
  expect((await beto('GET', '/api/conexiones')).datos.conexiones).toEqual([]);
  expect((await beto('PUT', `/api/conexiones/${id}`, datos())).estado).toBe(404);
  expect((await beto('DELETE', `/api/conexiones/${id}`)).estado).toBe(404);
  expect((await beto('DELETE', `/api/conexiones/${id}/contrasena`)).estado).toBe(404);
  const propio = (await beto('POST', '/api/proyectos', { nombre: 'B', descripcion: '' })).datos.id;
  const suyo = (
    await beto('POST', `/api/proyectos/${propio}/diagramas`, { nombre: 'D', motor: 'mysql' })
  ).datos.id;
  const pedido = { conexion: id, contrasena: null };
  expect((await beto('POST', `/api/diagramas/${suyo}/leer-base`, pedido)).estado).toBe(404);
  const anonimo = e.navegador();
  for (const [metodo, ruta] of [
    ['GET', '/api/conexiones'],
    ['POST', '/api/conexiones'],
    ['PUT', `/api/conexiones/${id}`],
    ['DELETE', `/api/conexiones/${id}`],
    ['POST', `/api/diagramas/${diagrama}/leer-base`],
    ['GET', `/api/diagramas/${diagrama}/foto`],
    ['PUT', `/api/diagramas/${diagrama}/foto`],
    ['GET', '/api/administracion/conexiones'],
  ] as const) {
    expect((await anonimo(metodo, ruta, metodo === 'GET' ? undefined : {})).estado).toBe(401);
  }
});

test('leer una base pide poder editar, el mismo motor, contraseña y un servidor permitido', async () => {
  await activar();
  const { id } = (await ana('POST', '/api/conexiones', datos())).datos;
  const leer = (quien: typeof ana, cuerpo: object) =>
    quien('POST', `/api/diagramas/${diagrama}/leer-base`, {
      conexion: id,
      contrasena: 'x',
      ...cuerpo,
    });
  expect((await leer(beto, {})).estado).toBe(403);
  expect(await leer(ana, { contrasena: null })).toMatchObject({
    estado: 400,
    datos: { campo: 'contrasena' },
  });
  await ana('PUT', `/api/conexiones/${id}`, datos({ motor: 'mariadb' }));
  expect((await leer(ana, {})).estado).toBe(409);
  await ana('PUT', `/api/conexiones/${id}`, datos({ servidor: '10.9.9.9' }));
  expect((await leer(ana, {})).estado).toBe(403);
  await ana('PUT', '/api/administracion/conexiones', { activas: false, servidores: ['10.9.9.9'] });
  expect((await leer(ana, {})).estado).toBe(403);

  // Un puerto cerrado de este equipo.
  await activar(['127.0.0.1']);
  await ana('PUT', `/api/conexiones/${id}`, datos({ servidor: '127.0.0.1', puerto: 1 }));
  const r = await leer(ana, { contrasena: SECRETO });
  expect(r.estado).toBe(422);
  expect(r.datos.error).toContain('127.0.0.1:1 no responde');
});

test('los datos de una conexión no esconden otra cosa', async () => {
  await activar();
  for (const malo of [
    { servidor: 'db.local:3306' },
    { servidor: 'a@b' },
    { servidor: 'db.local/x?y=1' },
    { servidor: '' },
    { puerto: 0 },
    { puerto: 70000 },
    { base: 'x?a=1' },
    { base: 'x)(HOST=otro' },
    { base: '' },
    { usuario: 'a\u0000b' },
    { cifrado: 'quizás' },
    { ca: 'hola' },
    { motor: 'sqlite' },
  ]) {
    const r = await ana('POST', '/api/conexiones', datos(malo as object));
    expect(r.estado, JSON.stringify(malo)).toBe(400);
  }
});

test('la foto de la base va con el diagrama', async () => {
  const ruta = `/api/diagramas/${diagrama}/foto`;
  expect((await beto('GET', ruta)).datos).toEqual({ foto: null });
  const foto = { ...fotoVacia(diagramaVacio('mysql')), origen: 'Producción', base: 'tienda' };
  expect((await beto('PUT', ruta, foto)).estado).toBe(403);
  expect((await ana('PUT', ruta, { ...foto, reales: {} })).estado).toBe(400);
  expect((await ana('PUT', ruta, foto)).estado).toBe(204);
  expect((await beto('GET', ruta)).datos).toEqual({ foto });
  expect((await beto('DELETE', ruta)).estado).toBe(403);
  expect((await ana('DELETE', ruta)).estado).toBe(204);
  expect((await ana('GET', ruta)).datos).toEqual({ foto: null });
  const cara = await e.registrar('Cara', 'cara@x.com');
  expect((await cara('GET', ruta)).estado).toBe(404);
  await ana('PUT', ruta, foto);
  await ana('DELETE', `/api/diagramas/${diagrama}`);
  expect(await e.base.selectFrom('foto_base').selectAll().execute()).toEqual([]);
});
