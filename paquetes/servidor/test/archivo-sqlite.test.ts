import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { leerArchivoSqlite } from '@esquemia/nucleo';
import Sqlite from 'better-sqlite3';
import { afterAll, beforeAll, expect, test } from 'vitest';

let carpeta = '';
beforeAll(() => {
  carpeta = mkdtempSync(join(tmpdir(), 'esquemia-'));
});
afterAll(() => rmSync(carpeta, { recursive: true }));

let cuantos = 0;
function crear(hacer: (db: Sqlite.Database) => void) {
  const ruta = join(carpeta, `${cuantos++}.db`);
  const db = new Sqlite(ruta);
  hacer(db);
  const piezas = db.prepare('SELECT type, name, tbl_name, sql FROM sqlite_master').all();
  db.close();
  return { bytes: readFileSync(ruta), piezas };
}

const muchas = (db: Sqlite.Database) => {
  for (let i = 0; i < 400; i++) {
    db.exec(`CREATE TABLE "tabla ñ ${i}" (id INTEGER PRIMARY KEY, nombre TEXT UNIQUE)`);
  }
  // No cabe en una página, ni en dos.
  const largo = Array.from({ length: 900 }, (_, i) => `campo_${i} TEXT DEFAULT 'año ${i}'`);
  db.exec(`CREATE TABLE larga (${largo.join(', ')})`);
  db.exec('CREATE INDEX ix ON larga (campo_1)');
  db.exec('CREATE VIEW ver AS SELECT campo_1 FROM larga');
  db.exec('INSERT INTO larga (campo_1) VALUES (1)');
};

test.each([
  ['páginas de 512', ['page_size = 512']],
  ['páginas de 4096', ['page_size = 4096']],
  ['páginas de 65536', ['page_size = 65536']],
  ['UTF-16 de un lado', ["encoding = 'UTF-16le'"]],
  ['UTF-16 del otro', ["encoding = 'UTF-16be'", 'page_size = 1024']],
])('lee lo mismo que SQLite: %s', async (_, ajustes) => {
  const { bytes, piezas } = crear((db) => {
    for (const x of ajustes) db.pragma(x);
    muchas(db);
  });
  const leido = await leerArchivoSqlite(new Blob([bytes]), 'tienda.db');
  expect(leido).toEqual({ piezas, base: 'tienda.db', esquema: '', conPendientes: false });
  expect(piezas).toHaveLength(803);
});

test('avisa si puede haber cambios en otro archivo', async () => {
  const { bytes } = crear((db) => {
    db.pragma('journal_mode = WAL');
    db.exec('CREATE TABLE t (id INTEGER)');
  });
  expect(await leerArchivoSqlite(new Blob([bytes]), '')).toMatchObject({ conPendientes: true });
});

test('un archivo vacío es una base sin tablas', async () => {
  expect(await leerArchivoSqlite(new Blob([]), '')).toMatchObject({ piezas: [] });
});

test('lo que no es una base se explica, y uno dañado no cuelga', async () => {
  await expect(leerArchivoSqlite(new Blob(['x'.repeat(5000)]), '')).rejects.toThrow('cifrado');
  await expect(leerArchivoSqlite(new Blob(['hola']), '')).rejects.toThrow('dañado');
  const { bytes } = crear((db) => {
    db.pragma('page_size = 512');
    muchas(db);
  });
  await expect(leerArchivoSqlite(new Blob([bytes.subarray(0, 9000)]), '')).rejects.toThrow(
    'dañado',
  );
  // Con cualquier byte cambiado, o se lee algo o se dice que está dañado.
  let semilla = 7;
  const azar = (n: number) => {
    semilla = (semilla * 48_271) % 2_147_483_647;
    return semilla % n;
  };
  for (let i = 0; i < 300; i++) {
    const roto = Uint8Array.from(bytes);
    for (let j = 0; j < 20; j++) roto[16 + azar(j % 2 ? 2000 : roto.length - 16)] = azar(256);
    await leerArchivoSqlite(new Blob([roto]), '').catch((e: Error) =>
      expect(e.message).toMatch(/dañado|cifrado/),
    );
  }
});
