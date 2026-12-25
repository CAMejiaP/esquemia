import { diagramaVacio, fotoDe, generarCambios, type PiezaSqlite } from '@esquemia/nucleo';
import Sqlite from 'better-sqlite3';
import { expect, test } from 'vitest';
import { cadena, cambiando, cambiosDe } from '../../nucleo/test/casos-cambios.ts';
import { VALIDOS } from '../../nucleo/test/casos-sqlite.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { probarCambios, probarCambiosDesde } from './probar-base-real.ts';

probarCambios('sqlite', ['en memoria'], {
  ...cambiosDe('sqlite'),
  ...cadena({ ...VALIDOS, ...Object.fromEntries(plantillasDe('sqlite')) }),
});

probarCambios('sqlite', ['en memoria'], cambiosDe('sqlite'), { desdeScript: true });

const TODO = `
CREATE TABLE a (
  id INTEGER PRIMARY KEY AUTOINCREMENT, n VARCHAR(30) COLLATE NOCASE NOT NULL, [mi campo] TEXT,
  p DECIMAL(8,2) CHECK (p >= 0), doble AS (p * 2), UNIQUE (n, p)
);
CREATE INDEX letras ON a (lower(n));
CREATE INDEX al_reves ON a ([mi campo] DESC);
CREATE TABLE registro (texto TEXT);
CREATE TRIGGER anota AFTER INSERT ON a BEGIN INSERT INTO registro VALUES (NEW."mi campo" || ' a'); END;
CREATE TABLE b (id INTEGER PRIMARY KEY, a_id INTEGER REFERENCES a (id) ON DELETE CASCADE);
CREATE VIEW v AS SELECT id, n FROM a;
CREATE TABLE estricta (k TEXT PRIMARY KEY, n INTEGER) STRICT, WITHOUT ROWID;`;

probarCambiosDesde('sqlite', ['en memoria'], {
  'rehacer una tabla con de todo': [
    TODO,
    cambiando({ 'a.mi campo': { nombre: 'otro', nulo: false }, 'a.p': { nombre: 'precio' } }),
  ],
  'nombres nuevos sin rehacer': [TODO, cambiando({ 'a.mi campo': { nombre: 'otro' } })],
  'sin número automático': [TODO, cambiando({ 'a.id': { autoincremento: false } })],
  'tabla estricta': [TODO, cambiando({ 'estricta.n': { nulo: false } })],
});

const abrir = (sql: string) => {
  const db = new Sqlite(':memory:');
  db.exec(sql);
  return db;
};
const cambiar = (db: Sqlite.Database, datos: Parameters<typeof cambiando>[0]) => {
  const piezas = db.prepare('SELECT type, name, tbl_name, sql FROM sqlite_master').all();
  const lectura = { piezas: piezas as PiezaSqlite[], base: '', esquema: '' };
  const foto = fotoDe('sqlite', lectura, 'x', diagramaVacio('sqlite'));
  return generarCambios('sqlite', foto, cambiando(datos)(foto.contenido)).script;
};

test('conserva lo que Esquemia no dibuja al rehacer una tabla', () => {
  const db = abrir(TODO);
  db.exec("INSERT INTO a (id, n, p) VALUES (7, 'Uno', 2)");
  db.exec('DELETE FROM a; INSERT INTO b VALUES (1, NULL)');
  db.exec(cambiar(db, { 'a.p': { nombre: 'precio', porDefecto: '1' } }));
  const uno = (sql: string) => Object.values(db.prepare(sql).get() as object)[0];
  // Sigue contando desde el último, aunque ya no esté.
  db.exec("INSERT INTO a (n) VALUES ('Dos')");
  expect(uno('SELECT id FROM a')).toBe(8);
  expect(uno('SELECT doble FROM a')).toBe(2);
  expect(uno("SELECT count(*) FROM a WHERE n = 'DOS'")).toBe(1);
  expect(uno('SELECT count(*) FROM registro')).toBe(2);
  const deA = db.prepare("SELECT name FROM sqlite_master WHERE tbl_name = 'a'").pluck().all();
  expect(deA).toEqual(expect.arrayContaining(['letras', 'al_reves', 'anota']));
  expect(uno('SELECT count(*) FROM v')).toBe(1);
  db.exec('UPDATE b SET a_id = 8; DELETE FROM a');
  expect(uno('SELECT count(*) FROM b')).toBe(0);
});

test('no pierde filas aunque el programa siga después de un error', () => {
  const db = abrir(
    "CREATE TABLE a (id INTEGER PRIMARY KEY, n TEXT); INSERT INTO a VALUES (1, 'x'), (2, NULL)",
  );
  const script = cambiar(db, { 'a.n': { nulo: false } });
  for (const sentencia of script.split(/;\n/)) {
    try {
      db.exec(sentencia);
    } catch {}
  }
  expect(db.prepare('SELECT * FROM a').all()).toHaveLength(2);
});
