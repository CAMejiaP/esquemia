import Sqlite from 'better-sqlite3';
import { expect, test } from 'vitest';
import {
  type ContenidoDiagrama,
  cajaTabla,
  contenidoDiagrama,
  crearTabla,
  diagramaVacio,
  generarSqlite,
  importarSql,
  revisarSqlite,
  seTocan,
} from '../src/index.ts';
import { casosInvalidos, casosValidos, type Datos, taller } from './casos-comunes.ts';
import { plantillasDe } from './plantillas-prueba.ts';

const { conTablas, cambiar, conCampo, conIndice, conCheck, haciaUnico } = taller('sqlite');

const DATOS: Datos = {
  texto: { tipo: 'TEXT' },
  entero: { tipo: 'INTEGER' },
  decimal: { tipo: 'NUMERIC', parametros: '12,2' },
  lista: 'ENUM',
  largo: 200,
  condicion: "length(x) > 3 AND x NOT LIKE '%)%' AND substr(x, 1, 1) <> 'z' COLLATE NOCASE",
  defectos: [
    [{ tipo: 'INTEGER' }, '-9223372036854775808'],
    [{ tipo: 'REAL' }, '1.5e3'],
    [{ tipo: 'NUMERIC', parametros: '5,2' }, '-999.99'],
    [{ tipo: 'BOOLEAN' }, 'true'],
    [{ tipo: 'TEXT' }, "l'eña \\ 1"],
    [{ tipo: 'TEXT' }, "'null'"],
    [{ tipo: 'TEXT' }, "''"],
    [{ tipo: 'TEXT' }, '(lower(hex(randomblob(16))))'],
    [{ tipo: 'VARCHAR', parametros: '6' }, 'activo'],
    [{ tipo: 'ENUM', valores: ['a', "b'c"] }, "b'c"],
    [{ tipo: 'DATE' }, '2024-02-29'],
    [{ tipo: 'DATE' }, 'CURRENT_DATE'],
    [{ tipo: 'TIME' }, '08:30'],
    [{ tipo: 'TIME' }, 'CURRENT_TIME'],
    [{ tipo: 'DATETIME' }, '2026-01-31T08:30:00'],
    [{ tipo: 'DATETIME' }, 'now()'],
    [{ tipo: 'JSON' }, '{"a": "b\'c"}'],
    [{ tipo: 'BLOB' }, '0x1f2e'],
    [{ tipo: 'INTEGER' }, 'NULL'],
  ],
};

const VALIDOS: Record<string, ContenidoDiagrama> = {
  ...casosValidos('sqlite', DATOS),
  'lista y JSON con comillas en su nombre': conCampo(
    { nombre: 'b"c]d', tipo: 'JSON' },
    conCampo({ nombre: 'd]e"f', tipo: 'ENUM', valores: ['a', "b'c"] }),
  ),
  'índice parcial': conIndice(conCampo({ tipo: 'BOOLEAN' }), ['x'], {
    unico: true,
    postgres: { metodo: 'btree', donde: 'x = 1 AND id > 5' },
  }),
  'campo que se llama rowid': conCampo({
    nombre: 'rowid',
    tipo: 'DATETIME',
    porDefecto: 'CURRENT_TIMESTAMP',
    postgres: { lista: false, actualizar: true },
  }),
};

const INVALIDOS: Record<string, ContenidoDiagrama> = {
  ...casosInvalidos('sqlite', DATOS),
  'nombre de SQLite': conTablas('sqlite_a'),
  'autoincremento sin clave': cambiar(conTablas('a'), 't0', 'id', { pk: false }),
  'autoincremento en una clave compuesta': conCampo({ tipo: 'INTEGER', pk: true, nulo: false }),
  'índice con el nombre de otro': conIndice(
    conIndice(conTablas('a', 'b'), ['id'], { nombre: 'ix' }),
    ['id'],
    { nombre: 'IX' },
    't1',
  ),
  'índice con el nombre de una tabla': conIndice(conTablas('a', 'b'), ['id'], { nombre: 'B' }),
  'índice parcial con la fecha de hoy': conIndice(conCampo({ tipo: 'DATE' }), ['x'], {
    postgres: { metodo: 'btree', donde: 'x > CURRENT_DATE' },
  }),
  'condición con REGEXP': conCheck(conCampo({ tipo: 'TEXT' }), "x REGEXP '^a'"),
};

const errores = (c: ContenidoDiagrama) => revisarSqlite(c).filter((p) => p.nivel === 'error');
const plantillas = plantillasDe('sqlite');

/** Ejecuta el script en una base en memoria, y mete una fila con todos sus valores por defecto. */
function ejecutar(c: ContenidoDiagrama) {
  const base = new Sqlite(':memory:');
  base.exec(generarSqlite(c));
  return base;
}

test('las relaciones van dentro de cada tabla, y los índices después', () => {
  const c = haciaUnico({ tipo: 'TEXT' });
  expect(generarSqlite(c)).toBe(`PRAGMA foreign_keys = ON;

BEGIN;

CREATE TABLE a (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  x TEXT UNIQUE
);

CREATE TABLE b (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  y TEXT,
  FOREIGN KEY (y) REFERENCES a (x)
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX ix_b_y ON b (y);

COMMIT;
`);
});

test.each([...Object.entries(VALIDOS), ...plantillas])('SQLite crea: %s', (_, c) => {
  expect(errores(c)).toEqual([]);
  expect(contenidoDiagrama.safeParse(c).success).toBe(true);
  const base = ejecutar(c);
  const { n } = base
    .prepare(
      "SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
    )
    .get() as { n: number };
  expect(n).toBe(c.tablas.length);
  // Una relación que apunta mal solo falla al usarla.
  expect(base.pragma('foreign_key_check')).toEqual([]);
  expect(base.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }]);
});

test.each(Object.entries(INVALIDOS))('con errores: %s', (caso, c) => {
  const antes = errores(c);
  expect(antes.length).toBeGreaterThan(0);
  for (const p of antes) {
    if (p.arreglo) expect(errores(p.arreglo.aplicar(c)).length).toBeLessThan(antes.length);
  }
  if (caso === 'defecto de texto en un número') return;
  expect(() => {
    const base = ejecutar(c);
    base.exec('INSERT INTO b DEFAULT VALUES; DELETE FROM a; INSERT INTO a DEFAULT VALUES;');
    base.exec('INSERT INTO b (y) VALUES (1)');
  }).toThrow();
});

test('los valores por defecto quedan como se escribieron', () => {
  const base = ejecutar(VALIDOS['valores por defecto'] as ContenidoDiagrama);
  base.exec('INSERT INTO defectos DEFAULT VALUES');
  const fila = base.prepare('SELECT * FROM defectos').get() as Record<string, unknown>;
  expect(fila).toMatchObject({
    c1: 1500,
    c2: -999.99,
    c3: 1,
    c4: "l'eña \\ 1",
    c5: 'null',
    c6: '',
    c8: 'activo',
    c9: "b'c",
    c10: '2024-02-29',
    c14: '2026-01-31 08:30:00',
    c16: '{"a": "b\'c"}',
    c17: Buffer.from([0x1f, 0x2e]),
    c18: null,
  });
  expect(fila.c15).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
});

test('una lista de valores y un JSON se comprueban de verdad', () => {
  const c = conCampo({ nombre: 'j', tipo: 'JSON' }, conCampo({ tipo: 'ENUM', valores: ['a'] }));
  const base = ejecutar(c);
  base.exec(`INSERT INTO a (x, j) VALUES ('a', '{}'), (NULL, NULL)`);
  expect(() => base.exec("INSERT INTO a (x) VALUES ('b')")).toThrow(/CHECK/);
  expect(() => base.exec("INSERT INTO a (j) VALUES ('{')")).toThrow(/CHECK/);
});

test('la fecha de modificación se pone sola, y respeta la que se escriba', () => {
  const con = (nombre: string) =>
    ejecutar(
      conCampo({
        nombre,
        tipo: 'DATETIME',
        postgres: { lista: false, actualizar: true },
      }),
    );
  for (const nombre of ['rowid', 'cambio']) {
    const base = con(nombre);
    base.pragma('recursive_triggers = ON');
    base.exec(`INSERT INTO a ("${nombre}") VALUES ('2020-01-01'); UPDATE a SET id = 7;`);
    const leer = () => base.prepare(`SELECT "${nombre}" AS f FROM a`).pluck().get();
    expect(leer()).toMatch(/^202[6-9]|^20[3-9]/);
    base.exec(`UPDATE a SET "${nombre}" = '2021-01-01'`);
    expect(leer()).toBe('2021-01-01');
  }
});

/** SQLite no guarda aparte los comentarios, y al importar no se leen. DEFAULT NULL es lo normal. */
const sinComentarios = (script: string) =>
  script
    .split('\n')
    .filter((x) => !/^\s*--/.test(x))
    .join('\n')
    .replace(' DEFAULT NULL', '');

test.each([...Object.entries(VALIDOS), ...plantillas])(
  'un script de Esquemia se importa y vuelve a salir igual: %s',
  (_, c) => {
    const script = generarSqlite(c);
    const { contenido, avisos } = importarSql('sqlite', script, diagramaVacio('sqlite'));
    expect(generarSqlite(contenido)).toBe(sinComentarios(script));
    expect(avisos).toEqual([]);
    // Y lo que SQLite guarda de él también.
    const guardado = ejecutar(c)
      .prepare('SELECT sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY rowid')
      .pluck()
      .all()
      .join(';\n');
    const copia = importarSql('sqlite', guardado, diagramaVacio('sqlite'));
    expect(generarSqlite(copia.contenido)).toBe(sinComentarios(script));
    expect(copia.avisos).toEqual([]);
  },
);

test('lee lo que otras herramientas escriben', () => {
  const { contenido, avisos } = importarSql(
    'sqlite',
    `PRAGMA foreign_keys=OFF;
BEGIN TRANSACTION;
CREATE TABLE IF NOT EXISTS "auth_user" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "is_staff" bool NOT NULL,
  "joined" datetime NOT NULL, "data" text NOT NULL CHECK ((JSON_VALID("data") OR "data" IS NULL)));
INSERT INTO auth_user VALUES(1,1,'x; CREATE TABLE no (id int);','{}');
CREATE TABLE [Track] ([TrackId] INTEGER, [Name] NVARCHAR(200) DEFAULT "sin nombre" COLLATE NOCASE, precio NUMERIC(10,2) DEFAULT -1.5,
  largo UNSIGNED BIG INT, x, raro geometria, UserId INT REFERENCES auth_user ON DELETE CASCADE,
  PRIMARY KEY([TrackId] AUTOINCREMENT), UNIQUE([Name]) ON CONFLICT IGNORE) STRICT;
CREATE INDEX i1 ON Track(Name DESC) WHERE precio > 0;
CREATE INDEX i2 ON Track(lower(Name));
CREATE VIRTUAL TABLE busca USING fts5(titulo, cuerpo);
CREATE TRIGGER t1 AFTER INSERT ON Track BEGIN INSERT INTO busca VALUES (1, 2); DELETE FROM busca; END;
CREATE VIEW v AS SELECT 1;
COMMIT;`,
    diagramaVacio('sqlite'),
  );
  expect(contenido.tablas.map((t) => [t.nombre, t.campos.map((c) => c.tipo)])).toEqual([
    ['auth_user', ['INTEGER', 'BOOLEAN', 'DATETIME', 'TEXT']],
    ['Track', ['INTEGER', 'VARCHAR', 'NUMERIC', 'INTEGER', 'TEXT', 'TEXT', 'INTEGER']],
  ]);
  const track = contenido.tablas[1];
  expect(track?.campos[0]).toMatchObject({ pk: true, autoincremento: true });
  expect(track?.campos[1]).toMatchObject({ unico: true, porDefecto: 'sin nombre' });
  expect(track?.campos[2]?.porDefecto).toBe('-1.5');
  expect(track?.indices).toMatchObject([{ nombre: 'i1', postgres: { donde: 'precio > 0' } }]);
  expect(contenido.relaciones).toMatchObject([{ alBorrar: 'CASCADE', alActualizar: 'NO ACTION' }]);
  expect(errores(contenido)).toEqual([]);
  expect(avisos.map((a) => a.mensaje)).toEqual([
    'Track.x: no dice su tipo, y queda como TEXT.',
    'Track.raro: el tipo GEOMETRIA no está en Esquemia, y queda como TEXT.',
    'Track: el índice i2 usa una expresión, y no se importa.',
    'Track: sus campos quedan sin COLLATE NOCASE.',
    'Track: sus índices con DESC quedan en el orden normal.',
    'El diagrama solo guarda tablas. No se importa: 1 tabla virtual, 1 disparador, 1 vista.',
  ]);
});

test('un diagrama nuevo empieza con los tipos de SQLite', () => {
  const [t] = crearTabla(diagramaVacio('sqlite'), 0, 0).tablas;
  expect(t?.campos).toMatchObject([{ tipo: 'INTEGER', autoincremento: true, sinSigno: false }]);
});

test.each(plantillas)('la plantilla %s no tiene problemas ni tablas encimadas', (_, c) => {
  expect(revisarSqlite(c)).toEqual([]);
  for (const a of c.tablas) {
    expect(c.tablas.filter((b) => a !== b && seTocan(cajaTabla(a), cajaTabla(b)))).toEqual([]);
  }
});
