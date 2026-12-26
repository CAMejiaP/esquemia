import { readFileSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { type DatosConexion, diagramaVacio, fotoVacia } from '@esquemia/nucleo';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { sacarListaVieja } from '../src/ajustes.ts';
import { abrirBase } from '../src/base.ts';
import { leerConfig } from '../src/config.ts';
import { Llavero } from '../src/llavero.ts';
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
type Persona = Awaited<ReturnType<Entorno['registrar']>>;
/** Administra y es dueña. */
let ana: Persona;
/** Edita, y conecta bases. */
let beto: Persona;
/** Edita, y no conecta bases. */
let caro: Persona;
/** Solo puede ver. */
let dani: Persona;
/** Conecta bases, y no está en el proyecto. */
let eva: Persona;
let proyecto: number;
let diagrama: number;
const nivel = (id: number, cual: string, borrarConexiones = false) =>
  ana('PATCH', `/api/administracion/cuentas/${id}`, { nivel: cual, borrarConexiones });
const crear = (quien: Persona, cambios: Parameters<typeof datos>[0] = {}, en = proyecto) =>
  quien('POST', `/api/proyectos/${en}/conexiones`, datos(cambios));
const lista = async (quien = ana, en = proyecto) =>
  (await quien('GET', `/api/proyectos/${en}/conexiones`)).datos;
const fila = () => e.base.selectFrom('conexion').selectAll().executeTakeFirstOrThrow();

beforeEach(async () => {
  e = crearEntorno();
  ana = await e.registrar('Ana', 'ana@x.com');
  beto = await e.registrar('Beto', 'beto@x.com');
  caro = await e.registrar('Caro', 'caro@x.com');
  dani = await e.registrar('Dani', 'dani@x.com');
  eva = await e.registrar('Eva', 'eva@x.com');
  proyecto = (await ana('POST', '/api/proyectos', { nombre: 'P', descripcion: '' })).datos.id;
  diagrama = (
    await ana('POST', `/api/proyectos/${proyecto}/diagramas`, { nombre: 'D', motor: 'mysql' })
  ).datos.id;
  for (const [correo, rol] of [
    ['beto@x.com', 'editor'],
    ['caro@x.com', 'editor'],
    ['dani@x.com', 'lector'],
  ]) {
    await ana('POST', `/api/proyectos/${proyecto}/miembros`, { correo, rol });
  }
  await nivel(2, 'conecta');
  await nivel(5, 'conecta');
});
afterEach(() => e.cerrar());

test('cada quien ve y hace lo que le toca', async () => {
  expect(await lista()).toEqual({ puede: 'crear', conexiones: [] });
  expect((await crear(caro)).estado).toBe(403);
  expect((await crear(dani)).estado).toBe(403);
  expect((await crear(eva)).estado).toBe(404);
  const { id } = (await crear(beto, { contrasena: SECRETO })).datos;

  expect(await lista(ana)).toMatchObject({ puede: 'crear', conexiones: [{ id, guardada: true }] });
  expect(await lista(beto)).toMatchObject({ puede: 'crear' });
  expect(await lista(caro)).toMatchObject({
    puede: 'usar',
    conexiones: [{ id, servidor: 'db.local', guardada: true }],
  });
  // Quien solo mira no se entera de dónde está la base.
  expect(await lista(dani)).toEqual({
    puede: 'ver',
    conexiones: [{ id, nombre: 'Producción', motor: 'mysql' }],
  });
  expect((await eva('GET', `/api/proyectos/${proyecto}/conexiones`)).estado).toBe(404);
  // En los proyectos salen solo su nombre y su motor, a quien llega al proyecto.
  const bases = [{ nombre: 'Producción', motor: 'mysql' }];
  for (const quien of [ana, beto, caro, dani]) {
    expect((await quien('GET', '/api/proyectos')).datos[0].bases).toEqual(bases);
    expect((await quien('GET', `/api/proyectos/${proyecto}`)).datos.bases).toEqual(bases);
  }
  expect((await eva('GET', '/api/proyectos')).datos).toEqual([]);

  const intentos = (quien: Persona) =>
    Promise.all([
      quien('PUT', `/api/conexiones/${id}`, datos({ servidor: 'ajeno.local' })),
      quien('DELETE', `/api/conexiones/${id}/contrasena`),
      quien('DELETE', `/api/conexiones/${id}`),
      quien('PUT', `/api/conexiones/${id}/proyecto`, { proyecto, conContrasena: true }),
    ]).then((r) => r.map((x) => x.estado));
  expect(await intentos(caro)).toEqual([403, 403, 403, 403]);
  expect(await intentos(dani)).toEqual([403, 403, 403, 403]);
  expect(await intentos(eva)).toEqual([404, 404, 404, 404]);
  const leer = (quien: Persona) => quien('POST', `/api/conexiones/${id}/leer`, { contrasena: 'x' });
  expect((await leer(dani)).estado).toBe(403);
  expect((await leer(eva)).estado).toBe(404);
  // No se puede llevar a otro proyecto, ni aunque sea suyo.
  const deBeto = (await beto('POST', '/api/proyectos', { nombre: 'B', descripcion: '' })).datos.id;
  const llevar = { proyecto: deBeto, conContrasena: true };
  expect((await beto('PUT', `/api/conexiones/${id}/proyecto`, llevar)).estado).toBe(409);
  expect(await fila()).toMatchObject({ proyecto_id: proyecto, servidor: 'db.local' });
  // Al salir del proyecto deja de llegar, aunque la haya creado.
  await ana('DELETE', `/api/proyectos/${proyecto}/miembros/2`);
  expect((await beto('PUT', `/api/conexiones/${id}`, datos())).estado).toBe(404);
  expect((await leer(beto)).estado).toBe(404);

  const anonimo = e.navegador();
  for (const [metodo, ruta] of [
    ['GET', '/api/conexiones'],
    ['GET', `/api/proyectos/${proyecto}/conexiones`],
    ['POST', `/api/proyectos/${proyecto}/conexiones`],
    ['PUT', `/api/conexiones/${id}`],
    ['PUT', `/api/conexiones/${id}/proyecto`],
    ['DELETE', `/api/conexiones/${id}`],
    ['DELETE', `/api/conexiones/${id}/contrasena`],
    ['POST', `/api/conexiones/${id}/leer`],
    ['GET', `/api/diagramas/${diagrama}/foto`],
    ['PUT', `/api/diagramas/${diagrama}/foto`],
  ] as const) {
    expect((await anonimo(metodo, ruta, metodo === 'GET' ? undefined : {})).estado, ruta).toBe(401);
  }
});

test('quien es dueño quita conexiones aunque no pueda crearlas', async () => {
  const suyo = (await caro('POST', '/api/proyectos', { nombre: 'C', descripcion: '' })).datos.id;
  expect((await crear(caro, {}, suyo)).estado).toBe(403);
  await caro('POST', `/api/proyectos/${suyo}/miembros`, { correo: 'beto@x.com', rol: 'editor' });
  const { id } = (await crear(beto, { contrasena: SECRETO }, suyo)).datos;
  expect((await caro('PUT', `/api/conexiones/${id}`, datos())).estado).toBe(403);
  expect((await caro('DELETE', `/api/conexiones/${id}/contrasena`)).estado).toBe(204);
  expect((await lista(caro, suyo)).conexiones[0].guardada).toBe(false);
  expect((await caro('DELETE', `/api/conexiones/${id}`)).estado).toBe(204);
  // Administrar la instalación no abre los proyectos de otras personas.
  expect((await ana('GET', `/api/proyectos/${suyo}/conexiones`)).estado).toBe(404);
  expect((await crear(ana, {}, suyo)).estado).toBe(404);
});

test('los niveles solo los cambia quien administra', async () => {
  const cambiar = (quien: Persona, id: number, cual: string) =>
    quien('PATCH', `/api/administracion/cuentas/${id}`, { nivel: cual });
  expect((await cambiar(beto, 2, 'administra')).estado).toBe(403);
  expect((await cambiar(caro, 3, 'conecta')).estado).toBe(403);
  expect((await cambiar(ana, 3, 'dios')).estado).toBe(400);
  expect((await beto('GET', '/api/sesion')).datos.usuario).toMatchObject({
    esAdministrador: false,
    conectaBases: true,
  });
  await crear(beto);
  const cuentas = (await ana('GET', '/api/administracion')).datos.cuentas;
  expect(cuentas[1]).toMatchObject({ conexiones: 1, conectaBases: true, conectaPorGrupo: false });
  // Quitarle el nivel vale enseguida, y las conexiones siguen si no se pide borrarlas.
  await nivel(2, 'usuario');
  expect((await crear(beto)).estado).toBe(403);
  expect((await lista(beto)).puede).toBe('usar');
  expect((await lista()).conexiones).toHaveLength(1);
  await nivel(2, 'conecta', true);
  expect((await lista()).conexiones).toHaveLength(1);
  await crear(ana);
  await nivel(2, 'usuario', true);
  expect((await lista()).conexiones).toHaveLength(1);
  expect(await fila()).toMatchObject({ usuario_id: 1 });
});

test('la contraseña solo se guarda si se pide, cifrada, y nunca vuelve', async () => {
  const { id } = (await crear(ana)).datos;
  const conexiones = async () => (await lista()).conexiones;
  expect(await conexiones()).toMatchObject([{ id, nombre: 'Producción', guardada: false }]);

  await ana('PUT', `/api/conexiones/${id}`, datos({ contrasena: SECRETO }));
  const [guardada] = await conexiones();
  expect(guardada).toMatchObject({ guardada: true });
  expect(guardada).not.toHaveProperty('contrasena');
  expect(JSON.stringify(await lista(caro))).not.toContain(SECRETO);
  expect((await fila()).contrasena).not.toContain(SECRETO);

  const clave = join(e.carpeta, 'esquemia.clave');
  expect(statSync(clave).mode & 0o777).toBe(0o600);
  // Cambiar solo el nombre la conserva.
  await ana('PUT', `/api/conexiones/${id}`, datos({ nombre: 'Otra' }));
  expect(await conexiones()).toMatchObject([{ nombre: 'Otra', guardada: true }]);
  // Si se envía a otro servidor hay que volver a escribirla.
  await ana('PUT', `/api/conexiones/${id}`, datos({ servidor: 'otro.local' }));
  expect((await fila()).contrasena).toBeNull();

  await ana('PUT', `/api/conexiones/${id}`, datos({ contrasena: SECRETO }));
  // Lo que pasa al restaurar una copia en otro servidor: los datos sin su clave.
  const antes = readFileSync(clave, 'utf8');
  renameSync(clave, `${clave}.x`);
  expect(await conexiones()).toMatchObject([{ guardada: false }]);
  await crear(ana, { contrasena: 'x' });
  expect(readFileSync(clave, 'utf8')).not.toBe(antes);
  expect((await conexiones()).map((c: { guardada: boolean }) => c.guardada)).toEqual([false, true]);
});

test('la contraseña no se puede mudar a otra conexión, a otro proyecto ni a otro servidor', async () => {
  await crear(ana, { contrasena: SECRETO });
  const otro = (await ana('POST', '/api/proyectos', { nombre: 'O', descripcion: '' })).datos.id;
  const cambios = [
    { servidor: 'ajeno.local' },
    { cifrado: 'no' },
    { ca: 'otra' },
    { proyecto_id: otro },
  ] as const;
  for (const cambio of cambios) {
    const antes = await fila();
    await e.base.updateTable('conexion').set(cambio).execute();
    const en = 'proyecto_id' in cambio ? otro : proyecto;
    expect((await lista(ana, en)).conexiones[0].guardada).toBe(false);
    await e.base.updateTable('conexion').set(antes).execute();
  }
  expect((await lista()).conexiones[0].guardada).toBe(true);
});

test('las conexiones de antes son de su cuenta hasta que las pasa a un proyecto', async () => {
  const vieja = async (usuario: number) => {
    const { contrasena: _, ...resto } = datos();
    // Así las ataba la 1.4.0.
    const uso = JSON.stringify([usuario, 'mysql', 'db.local', 3306, 'lector', 'verificar', '']);
    const { id } = await e.base
      .insertInto('conexion')
      .values({
        ...(resto as DatosConexion),
        usuario_id: usuario,
        contrasena: new Llavero(e.carpeta).cifrar(SECRETO, uso),
        fecha_modificacion: '',
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return id;
  };
  const [una, otra, deCaro] = [await vieja(2), await vieja(2), await vieja(3)];
  expect((await beto('GET', '/api/conexiones')).datos).toMatchObject([
    { id: una, guardada: true },
    { id: otra },
  ]);
  expect((await ana('GET', '/api/conexiones')).datos).toEqual([]);
  expect((await lista()).conexiones).toEqual([]);
  expect((await ana('DELETE', `/api/conexiones/${una}`)).estado).toBe(404);
  const pasar = (quien: Persona, id: number, conContrasena: boolean, a = proyecto) =>
    quien('PUT', `/api/conexiones/${id}/proyecto`, { proyecto: a, conContrasena });
  expect((await pasar(ana, una, true)).estado).toBe(404);
  // Sin el nivel no se pasa ni se lee, pero sí se borra.
  expect((await pasar(caro, deCaro, true)).estado).toBe(403);
  expect((await caro('POST', `/api/conexiones/${deCaro}/leer`, { contrasena: null })).estado).toBe(
    409,
  );
  const ajeno = (await ana('POST', '/api/proyectos', { nombre: 'A', descripcion: '' })).datos.id;
  expect((await pasar(beto, una, true, ajeno)).estado).toBe(404);

  expect((await pasar(beto, una, true)).estado).toBe(204);
  expect((await pasar(beto, otra, false)).estado).toBe(204);
  expect((await lista(caro)).conexiones).toMatchObject([
    { id: una, guardada: true },
    { id: otra, guardada: false },
  ]);
  expect((await beto('GET', '/api/conexiones')).datos).toEqual([]);

  // La suelta se va con su cuenta; las del proyecto se quedan, con su contraseña.
  await e.base.deleteFrom('usuario').where('id', 'in', [2, 3]).execute();
  expect((await lista()).conexiones).toMatchObject([{ guardada: true }, { guardada: false }]);
  expect(await e.base.selectFrom('conexion').select('usuario_id').execute()).toEqual([
    { usuario_id: null },
    { usuario_id: null },
  ]);
  await ana('DELETE', `/api/proyectos/${proyecto}`);
  expect(await e.base.selectFrom('conexion').selectAll().execute()).toEqual([]);
});

test('al actualizar, las conexiones de la 1.4.0 siguen, y se avisa de la lista de servidores', async () => {
  const otra = crearEntorno();
  try {
    await otra.registrar('Ana', 'ana@x.com');
    await otra.base.destroy();
    const db = new Database(join(otra.carpeta, 'esquemia.db'));
    db.exec(`DROP TABLE clave_mcp_proyecto; DROP TABLE clave_mcp; ALTER TABLE proyecto DROP COLUMN mcp;
      DROP TABLE propuesta_comentario; DROP TABLE propuesta_revisor; DROP TABLE propuesta;
      DROP INDEX ix_diagrama_propuesta_de; ALTER TABLE diagrama DROP COLUMN propuesta_de;
      ALTER TABLE diagrama DROP COLUMN protegido; ALTER TABLE miembro DROP COLUMN aprueba;
      DROP TABLE revision_base; DROP TRIGGER tr_usuario_conexiones; DROP TABLE conexion;
      ALTER TABLE usuario DROP COLUMN conecta_bases; ALTER TABLE usuario DROP COLUMN ldap_conecta;
      DELETE FROM migracion WHERE version >= 8;`);
    const sql = readFileSync(
      join(import.meta.dirname, '..', 'migraciones', '007_conexiones.sql'),
      'utf8',
    );
    db.exec(sql.slice(0, sql.indexOf('CREATE TABLE foto_base')));
    db.exec(`INSERT INTO conexion VALUES (7, 1, 'Tienda', 'mysql', 'db', 3306, 't', '', 'u', 'no', '', 'v1.x', '');
      INSERT INTO ajuste VALUES ('conexiones', 'si'), ('servidores', '["db","10.0.0.0/8"]');`);
    db.close();
    const base = abrirBase(otra.carpeta);
    expect(await base.selectFrom('conexion').selectAll().execute()).toMatchObject([
      { id: 7, proyecto_id: null, usuario_id: 1, nombre: 'Tienda', contrasena: 'v1.x' },
    ]);
    expect(await sacarListaVieja(base)).toEqual(['db', '10.0.0.0/8']);
    expect(await sacarListaVieja(base)).toEqual([]);
    await base.destroy();
  } finally {
    await otra.cerrar();
  }
});

test('leer una base pide contraseña y un servidor que se pueda alcanzar', async () => {
  const { id } = (await crear(ana)).datos;
  const leer = (quien: Persona, contrasena: string | null = 'x') =>
    quien('POST', `/api/conexiones/${id}/leer`, { contrasena });
  expect(await leer(caro, null)).toMatchObject({ estado: 400, datos: { campo: 'contrasena' } });
  await ana('PUT', `/api/conexiones/${id}`, datos({ servidor: '169.254.169.254' }));
  expect((await leer(caro)).estado).toBe(403);
  // Un puerto cerrado de este equipo.
  await ana('PUT', `/api/conexiones/${id}`, datos({ servidor: '127.0.0.1', puerto: 1 }));
  const r = await leer(caro, SECRETO);
  expect(r.estado).toBe(422);
  expect(r.datos.error).toContain('127.0.0.1:1 no responde');
  expect(r.datos.error).not.toContain(SECRETO);
});

test('SERVIDORES_PERMITIDOS también limita a quien crea conexiones', async () => {
  const limitado = crearEntorno({ servidoresPermitidos: ['10.0.0.0/8'] });
  try {
    const luz = await limitado.registrar('Luz', 'luz@x.com');
    const p = (await luz('POST', '/api/proyectos', { nombre: 'P', descripcion: '' })).datos.id;
    const { id } = (await crear(luz, { servidor: '127.0.0.1', puerto: 1 }, p)).datos;
    expect((await luz('POST', `/api/conexiones/${id}/leer`, { contrasena: 'x' })).estado).toBe(403);
  } finally {
    await limitado.cerrar();
  }
  expect(leerConfig({}).servidoresPermitidos).toEqual([]);
  expect(
    leerConfig({ SERVIDORES_PERMITIDOS: 'db.local, 10.0.0.0/8 [fd00::5]:5432' })
      .servidoresPermitidos,
  ).toEqual(['db.local', '10.0.0.0/8', '[fd00::5]:5432']);
  expect(() => leerConfig({ SERVIDORES_PERMITIDOS: 'db.local,10.0.0.0/99' })).toThrow(
    '10.0.0.0/99',
  );
});

test('los datos de una conexión no esconden otra cosa', async () => {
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
    const r = await crear(ana, malo as object);
    expect(r.estado, JSON.stringify(malo)).toBe(400);
  }
});

test('la foto de la base va con el diagrama', async () => {
  const ruta = `/api/diagramas/${diagrama}/foto`;
  expect((await dani('GET', ruta)).datos).toEqual({ foto: null });
  const foto = { ...fotoVacia(diagramaVacio('mysql')), origen: 'Producción', base: 'tienda' };
  expect((await dani('PUT', ruta, foto)).estado).toBe(403);
  expect((await ana('PUT', ruta, { ...foto, reales: {} })).estado).toBe(400);
  expect((await ana('PUT', ruta, foto)).estado).toBe(204);
  expect((await dani('GET', ruta)).datos).toEqual({ foto });
  expect((await dani('DELETE', ruta)).estado).toBe(403);
  expect((await ana('DELETE', ruta)).estado).toBe(204);
  expect((await ana('GET', ruta)).datos).toEqual({ foto: null });
  expect((await eva('GET', ruta)).estado).toBe(404);
  await ana('PUT', ruta, foto);
  await ana('DELETE', `/api/diagramas/${diagrama}`);
  expect(await e.base.selectFrom('foto_base').selectAll().execute()).toEqual([]);
});
