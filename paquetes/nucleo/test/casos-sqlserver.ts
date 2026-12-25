import {
  type Campo,
  type ContenidoDiagrama,
  cambiarAcciones,
  relacionarTablas,
  sinCascadasQueChocan,
} from '../src/index.ts';
import { casosInvalidos, casosValidos, type Datos, taller } from './casos-comunes.ts';

const { conTablas, cambiar, conCampo, conIndice, conCheck, haciaUnico } = taller('sqlserver');
export const texto: Partial<Campo> = { tipo: 'nvarchar', parametros: '255' };
export const actualizar = { lista: false, actualizar: true };
export const donde = (condicion: string) => ({ metodo: 'btree' as const, donde: condicion });

const DATOS: Datos = {
  texto,
  entero: { tipo: 'int' },
  decimal: { tipo: 'decimal', parametros: '12,2' },
  lista: 'enum',
  largo: 128,
  condicion: "LEN(x) > 3 AND x NOT LIKE '%)%' AND SUBSTRING(x, 1, 1) <> N'z'",
  defectos: [
    [{ tipo: 'bigint' }, '-9223372036854775808'],
    [{ tipo: 'tinyint' }, '255'],
    [{ tipo: 'float' }, '1.5e3'],
    [{ tipo: 'real' }, '-3.4e38'],
    [{ tipo: 'decimal', parametros: '5,2' }, '-999.99'],
    [{ tipo: 'money' }, '922337203685476.99'],
    [{ tipo: 'bit' }, 'true'],
    [texto, "l'eña \\ 1"],
    [texto, 'uno \\\ndos $(tres) \\'],
    [texto, "'null'"],
    [texto, "''"],
    [{ tipo: 'nvarchar', parametros: '2' }, '😀'],
    [texto, '(LOWER(CONVERT(varchar(36), NEWID())))'],
    [{ tipo: 'char', parametros: '6' }, 'activo'],
    [{ tipo: 'enum', valores: ['a', "b'c"] }, "b'c"],
    [{ tipo: 'date' }, '2024-02-29'],
    [{ tipo: 'date' }, 'CURRENT_DATE'],
    [{ tipo: 'time', parametros: '0' }, '08:30'],
    [{ tipo: 'time' }, 'GETDATE()'],
    [{ tipo: 'datetime2', parametros: '3' }, '2026-01-31 08:30'],
    [{ tipo: 'datetime2' }, 'now()'],
    [{ tipo: 'datetime' }, '2026-01-31 08:30:00.123456'],
    [{ tipo: 'datetime' }, '1753-01-01'],
    [{ tipo: 'datetimeoffset' }, 'CURRENT_TIMESTAMP'],
    [{ tipo: 'uniqueidentifier' }, 'NEWID()'],
    [{ tipo: 'uniqueidentifier' }, '(NEWSEQUENTIALID())'],
    [{ tipo: 'uniqueidentifier' }, '9f1c0a52-6e0c-4d55-9f43-2c2f3f7f8a10'],
    [{ tipo: 'json' }, '{"a": "b\'c"}'],
    [{ tipo: 'varbinary', parametros: '2' }, '0x1f2e'],
    [{ tipo: 'xml' }, "(N'<a/>')"],
    [{ tipo: 'int' }, 'NULL'],
  ],
};

/** Tres tablas en las que borrar en `a` llega a `c` por dos caminos. */
export const dosCaminos = () => {
  let c = conTablas('a', 'b', 'c');
  for (const [uno, otra] of [
    ['t0', 't1'],
    ['t0', 't2'],
    ['t1', 't2'],
  ] as const) {
    c = relacionarTablas(c, 'uno-muchos', uno, otra);
    c = cambiarAcciones(c, c.relaciones.at(-1)?.id ?? '', { alBorrar: 'CASCADE' });
  }
  return c;
};
const enCirculo = () => {
  let c = relacionarTablas(conTablas('a'), 'uno-muchos', 't0', 't0');
  c = cambiarAcciones(c, c.relaciones[0]?.id ?? '', { alBorrar: 'SET NULL' });
  return c;
};

export const VALIDOS: Record<string, ContenidoDiagrama> = {
  ...casosValidos('sqlserver', DATOS),
  'lista y JSON con comillas en su nombre': conCampo(
    { nombre: 'b"c]d', tipo: 'json' },
    conCampo({ nombre: 'd]e"f', tipo: 'enum', valores: ['a', "b'c"] }),
  ),
  'índice con filtro': conIndice(conCampo({ tipo: 'bit' }), ['x'], {
    unico: true,
    postgres: donde("x = 1 AND (id > 5 AND id IN (6, 7)) AND id <> CAST('8' AS int)"),
  }),
  'índice único de varios campos con y sin valor': conIndice(
    conCampo({ nombre: 'y', tipo: 'int' }, conCampo({ tipo: 'int' })),
    ['id', 'x', 'y'],
    { unico: true },
  ),
  'único opcional al que apunta otra tabla': haciaUnico({ tipo: 'int' }),
  'fecha que se actualiza sola': ['datetime2', 'datetimeoffset', 'date', 'datetime'].reduce(
    (c, tipo) => conCampo({ nombre: `f ${tipo}`, tipo, postgres: actualizar }, c),
    conTablas('a'),
  ),
  'el mismo índice en dos tablas': conIndice(
    conIndice(conTablas('a', 'b'), ['id'], { nombre: 'a' }),
    ['id'],
    { nombre: 'a' },
    't1',
  ),
  'dos caminos, ya sin chocar': sinCascadasQueChocan(dosCaminos()),
  'borrar por un camino y cambiar por otro': (() => {
    let c = relacionarTablas(conTablas('a', 'b'), 'uno-muchos', 't0', 't1');
    c = cambiarAcciones(c, c.relaciones[0]?.id ?? '', { alBorrar: 'CASCADE' });
    c = relacionarTablas(c, 'uno-muchos', 't0', 't1');
    return cambiarAcciones(c, c.relaciones[1]?.id ?? '', { alActualizar: 'CASCADE' });
  })(),
};

export const INVALIDOS: Record<string, ContenidoDiagrama> = {
  ...casosInvalidos('sqlserver', DATOS),
  'nombre muy largo': conTablas('x'.repeat(129)),
  'texto sin límite único': conCampo({ tipo: 'nvarchar', unico: true }),
  'clave de largo fijo que no cabe': conCampo({ tipo: 'nchar', parametros: '900', unico: true }),
  'índice que compara dos valores': conIndice(conCampo({ tipo: 'int' }), ['x'], {
    postgres: donde('1 = 1'),
  }),
  'índice que filtra por una forma': conIndice(
    conCampo({ nombre: 'y z', tipo: 'geography' }, conCampo({ tipo: 'int' })),
    ['x'],
    { postgres: donde('[y z] IS NOT NULL') },
  ),
  'restricción que empieza con #': conCheck(conTablas('a'), 'id > 0', '#r'),
  'variable en una condición': conCheck(conTablas('a'), 'id > @x'),
  'fecha que se actualiza en una tabla llamada inserted': conCampo(
    { tipo: 'datetime2', postgres: { lista: false, actualizar: true } },
    conTablas('inserted'),
  ),
  'xml en un índice': conIndice(conCampo({ tipo: 'xml' }), ['x']),
  'dos caminos en cascada': dosCaminos(),
  'cascada hacia la misma tabla': enCirculo(),
  'restricción que se llama como una tabla': conCheck(conTablas('a', 'b'), 'id > 0', 'B'),
  'dos restricciones con el mismo nombre': conCheck(
    conCheck(conTablas('a', 'b'), 'id > 0', 'r'),
    'id > 0',
    'R',
    't1',
  ),
  'índice que compara dos campos': conIndice(conCampo({ tipo: 'int' }), ['x'], {
    postgres: donde('x > id'),
  }),
  'índice con OR': conIndice(conCampo({ tipo: 'int' }), ['x'], {
    postgres: donde('x > 1 OR x < 0'),
  }),
  'índice con una función': conIndice(conCampo({ tipo: 'datetime2' }), ['x'], {
    postgres: donde('x > GETDATE()'),
  }),
  'índice con NULL': conIndice(conCampo({ tipo: 'int' }), ['x'], { postgres: donde('x = NULL') }),
  'fila que no cabe': conCampo(
    { nombre: 'y', tipo: 'char', parametros: '5000' },
    conCampo({ tipo: 'char', parametros: '5000' }),
  ),
  'se actualiza sola sin clave': cambiar(
    conCampo({ tipo: 'datetime2', postgres: actualizar }),
    't0',
    'id',
    { pk: false },
  ),
  'decimal con demasiadas cifras': conCampo({ tipo: 'decimal', parametros: '39,2' }),
};
