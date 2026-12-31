import { copyFileSync, existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { crearApp } from '../src/app.ts';
import { ANTES_DE_ACTUALIZAR, abrirBase } from '../src/base.ts';
import { Llavero } from '../src/llavero.ts';
import { migrar } from '../src/migraciones.ts';

let carpeta: string;
beforeEach(() => {
  carpeta = mkdtempSync(join(tmpdir(), 'esquemia-'));
});
afterEach(() => rmSync(carpeta, { recursive: true, force: true }));

const usuario = (correo: string) => ({
  nombre: 'Ana',
  correo,
  hash_contrasena: 'x',
  fecha_creacion: '2026-01-01T00:00:00.000Z',
});

test('la salud informa la versión de la base', async () => {
  const base = abrirBase(carpeta);
  const app = crearApp({ base, llavero: new Llavero(carpeta) });
  const respuesta = await app.inject('/api/salud');
  expect(respuesta.statusCode).toBe(200);
  expect(respuesta.headers['cache-control']).toBe('no-store');
  expect(respuesta.json()).toMatchObject({ estado: 'ok', versionBase: 12 });
  expect((await app.inject('/api/no-existe')).statusCode).toBe(404);
  await app.close();
  await base.destroy();
});

test('los datos siguen ahí al cerrar y volver a abrir', async () => {
  const primera = abrirBase(carpeta);
  await primera.insertInto('usuario').values(usuario('ana@x.com')).execute();
  await primera.destroy();

  const segunda = abrirBase(carpeta);
  expect(await segunda.selectFrom('usuario').select('correo').execute()).toEqual([
    { correo: 'ana@x.com' },
  ]);
  await segunda.destroy();
});

test('el nombre se puede repetir y el correo no', async () => {
  const base = abrirBase(carpeta);
  await base.insertInto('usuario').values(usuario('ana@x.com')).execute();
  await base.insertInto('usuario').values(usuario('otra@x.com')).execute();
  await expect(base.insertInto('usuario').values(usuario('ANA@x.com')).execute()).rejects.toThrow(
    /UNIQUE/,
  );
  await base.destroy();
});

test('una migración que falla no deja cambios a medias', () => {
  writeFileSync(join(carpeta, '001_mala.sql'), 'CREATE TABLE a (id INTEGER); CREATE TABLA b;');
  const db = new Database(':memory:');
  expect(() => migrar(db, carpeta)).toThrow();
  expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'a'").get()).toBeUndefined();
  expect(db.prepare('SELECT count(*) FROM migracion').pluck().get()).toBe(0);
});

test('admitir PostgreSQL conserva los diagramas y lo que depende de ellos', () => {
  const originales = join(import.meta.dirname, '..', 'migraciones');
  for (const archivo of ['001_inicial.sql', '002_cuentas.sql']) {
    copyFileSync(join(originales, archivo), join(carpeta, archivo));
  }
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  migrar(db, carpeta);
  db.exec(`INSERT INTO usuario VALUES (1, 'Ana', 'ana@x.com', 'x', 0, 0, '');
    INSERT INTO proyecto VALUES (1, 1, 'Tienda', NULL, '', '');
    INSERT INTO diagrama VALUES (7, 1, 'Eventos', 'mongodb', '{}', 1, 3, '');
    CREATE TABLE hija (diagrama_id INTEGER REFERENCES diagrama (id) ON DELETE CASCADE);
    INSERT INTO hija VALUES (7)`);
  copyFileSync(join(originales, '006_postgresql.sql'), join(carpeta, '006_postgresql.sql'));
  migrar(db, carpeta);
  expect(db.prepare('SELECT id, nombre, motor, revision FROM diagrama').all()).toEqual([
    { id: 7, nombre: 'Eventos', motor: 'mongodb', revision: 3 },
  ]);
  expect(db.prepare('SELECT * FROM hija').all()).toEqual([{ diagrama_id: 7 }]);
  db.exec("UPDATE diagrama SET motor = 'postgresql'");
});

test('no abre una base creada por una versión más nueva', () => {
  const db = new Database(':memory:');
  migrar(db);
  db.prepare("INSERT INTO migracion VALUES (999, 'futura', '')").run();
  expect(() => migrar(db)).toThrow(/versión 999/);
});

test('antes de actualizar una base con datos guarda una copia', async () => {
  const antes = join(carpeta, ANTES_DE_ACTUALIZAR);
  const nueva = abrirBase(carpeta);
  await nueva.insertInto('usuario').values(usuario('ana@x.com')).execute();
  await nueva.destroy();
  expect(existsSync(antes)).toBe(false);

  const vieja = new Database(join(carpeta, 'esquemia.db'));
  vieja.exec(`DROP TABLE propuesta_comentario; DROP TABLE propuesta_revisor; DROP TABLE propuesta;
      DROP INDEX ix_diagrama_propuesta_de; ALTER TABLE diagrama DROP COLUMN propuesta_de;
      ALTER TABLE diagrama DROP COLUMN protegido;`);
  vieja.exec('DROP TRIGGER tr_usuario_conexiones');
  vieja.exec(
    'DROP TABLE revision_base; DROP TABLE miembro; DROP TABLE conexion; DROP TABLE foto_base; DELETE FROM migracion WHERE version >= 4',
  );
  vieja.exec('DROP INDEX ux_usuario_ldap_id; ALTER TABLE usuario DROP COLUMN ldap_id');
  for (const columna of ['ldap_administra', 'conecta_bases', 'ldap_conecta']) {
    vieja.exec(`ALTER TABLE usuario DROP COLUMN ${columna}`);
  }
  vieja.close();
  await abrirBase(carpeta).destroy();
  expect(statSync(antes).mode & 0o077).toBe(0);
  const copia = new Database(antes, { readonly: true });
  expect(copia.prepare('SELECT max(version) FROM migracion').pluck().get()).toBe(3);
  expect(copia.prepare('SELECT correo FROM usuario').pluck().get()).toBe('ana@x.com');
  copia.close();
});

test('lo que ejecuta código en el navegador solo puede pedir sus archivos', async () => {
  const base = abrirBase(carpeta);
  const app = crearApp({
    base,
    llavero: new Llavero(carpeta),
    urlPublica: 'https://esquemia.ejemplo.com',
  });
  const permisos = async (url: string, host = 'localhost:3000') => {
    const { headers } = await app.inject({ url, headers: { host } });
    return String(headers['content-security-policy']);
  };
  for (const url of ['/motores/mysql-wasm-0.4.0/src/browser.mjs', '/assets/mysql.worker-Ab_1.js']) {
    expect(await permisos(url)).toContain(
      'connect-src localhost:3000/motores/ localhost:3000/assets/ esquemia.ejemplo.com/motores/ esquemia.ejemplo.com/assets/',
    );
  }
  expect(await permisos('/motores/x.js', 'a; script-src *')).not.toContain('script-src *');
  expect(await permisos('/assets/index-Ab_1.js')).not.toContain('connect-src');
  expect(await permisos('/')).toContain("default-src 'self'");
  await app.close();
});
