import type { ContenidoDiagrama } from '../src/index.ts';
import { casosInvalidos, casosValidos, type Datos, taller } from './casos-comunes.ts';

const { conTablas, cambiar, conCampo, conIndice, conCheck } = taller('sqlite');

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

export const VALIDOS: Record<string, ContenidoDiagrama> = {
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

export const INVALIDOS: Record<string, ContenidoDiagrama> = {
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
