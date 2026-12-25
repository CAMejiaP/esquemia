import {
  agregarCampo,
  type Campo,
  type ContenidoDiagrama,
  cambiarAcciones,
  relacionarTablas,
} from '../src/index.ts';
import { casosInvalidos, casosValidos, type Datos, taller } from './casos-comunes.ts';

const { conTablas, conCampo, conIndice, conCheck } = taller('oracle');
export const texto: Partial<Campo> = { tipo: 'VARCHAR2', parametros: '255' };
export const actualizar = { lista: false, actualizar: true };

export const DATOS: Datos = {
  texto,
  entero: { tipo: 'NUMBER', parametros: '10' },
  decimal: { tipo: 'NUMBER', parametros: '12,2' },
  lista: 'ENUM',
  largo: 128,
  condicion:
    "LENGTH(x) > 3 AND x NOT LIKE '%)%' AND SUBSTR(x, 1, 1) <> 'z' AND REGEXP_LIKE(x, '^a')",
  defectos: [
    [{ tipo: 'NUMBER' }, '-9223372036854775808'],
    [{ tipo: 'NUMBER', parametros: '5,2' }, '-999.99'],
    [{ tipo: 'BINARY_DOUBLE' }, '1.5e3'],
    [{ tipo: 'BINARY_FLOAT' }, '-3.4e38'],
    [{ tipo: 'BOOLEAN' }, 'true'],
    [texto, "l'eña \\ 1 & más"],
    [texto, 'uno;\n/\n#dos\n\n@tres'],
    [texto, "'null'"],
    [texto, "''"],
    [{ tipo: 'VARCHAR2', parametros: '1' }, '😀'],
    [{ tipo: 'NVARCHAR2', parametros: '3' }, 'ñ😀'],
    [texto, "(LOWER('A' || 'B'))"],
    [{ tipo: 'CHAR', parametros: '6' }, 'activo'],
    [{ tipo: 'CLOB' }, 'largo'],
    [{ tipo: 'ENUM', valores: ['a', "b'c"] }, "b'c"],
    [{ tipo: 'DATE' }, '2024-02-29'],
    [{ tipo: 'DATE' }, '2024-02-29 08:30'],
    [{ tipo: 'DATE' }, 'SYSDATE'],
    [{ tipo: 'TIMESTAMP', parametros: '3' }, '2026-01-31T08:30:00.123'],
    [{ tipo: 'TIMESTAMP' }, 'now()'],
    [{ tipo: 'TIMESTAMP' }, '(CURRENT_TIMESTAMP)'],
    [{ tipo: 'TIMESTAMP WITH TIME ZONE' }, 'SYSTIMESTAMP'],
    [{ tipo: 'TIMESTAMP WITH TIME ZONE', parametros: '0' }, '2026-01-31'],
    [{ tipo: 'INTERVAL DAY TO SECOND' }, "(INTERVAL '8:30' HOUR TO MINUTE)"],
    [{ tipo: 'RAW', parametros: '16' }, 'SYS_GUID()'],
    [{ tipo: 'RAW', parametros: '2' }, '0x1f2e'],
    [{ tipo: 'BLOB' }, '0x1f2e'],
    [{ tipo: 'JSON' }, '{"a": "b\'c"}'],
    [{ tipo: 'NUMBER' }, 'NULL'],
  ],
};

export const VALIDOS: Record<string, ContenidoDiagrama> = {
  'fecha que se actualiza en una tabla llamada como otro tipo': conCampo(
    { tipo: 'TIMESTAMP WITH TIME ZONE', parametros: '3', postgres: actualizar },
    conTablas('timestamp'),
  ),
  ...casosValidos('oracle', DATOS),
  'muchas cascadas a la misma tabla': (() => {
    let c = conTablas('a', 'b', 'c');
    for (const [uno, otra] of [
      ['t0', 't1'],
      ['t0', 't2'],
      ['t1', 't2'],
      ['t2', 't2'],
    ] as const) {
      c = relacionarTablas(c, 'uno-muchos', uno, otra);
      c = cambiarAcciones(c, c.relaciones.at(-1)?.id ?? '', { alBorrar: 'CASCADE' });
    }
    return c;
  })(),
  'fecha que se actualiza sola': [
    'DATE',
    'TIMESTAMP',
    'TIMESTAMP WITH TIME ZONE',
    'TIMESTAMP WITH LOCAL TIME ZONE',
  ].reduce(
    (c, tipo, i) =>
      conCampo(
        { nombre: ['uno', "l'eña dos", 'date', 'año'][i] ?? '', tipo, postgres: actualizar },
        c,
      ),
    conTablas('a'),
  ),
  'índice que se llama como una tabla': conIndice(conCampo(DATOS.entero), ['x'], { nombre: 'a' }),
  'índice con zona horaria': conIndice(conCampo({ tipo: 'TIMESTAMP WITH TIME ZONE' }), ['x']),
  'índice largo': conIndice(
    conCampo(
      { nombre: 'y', tipo: 'VARCHAR2', parametros: '590' },
      conCampo({ tipo: 'VARCHAR2', parametros: '4000' }),
    ),
    ['x', 'y'],
  ),
  'lista con muchos valores': conCampo({
    tipo: 'ENUM',
    valores: Array.from({ length: 200 }, (_, i) => `${'v'.repeat(20)}${i}`),
  }),
  'condición con un nombre entre comillas': conCheck(
    conCampo({ ...DATOS.entero, nombre: 'date' }),
    '"date" > 0 AND "ID" > 0 AND id < 9',
  ),
};

export const INVALIDOS: Record<string, ContenidoDiagrama> = {
  ...casosInvalidos('oracle', DATOS),

  'nombre muy largo': conTablas('ñ'.repeat(65)),
  'CLOB único': conCampo({ tipo: 'CLOB', unico: true }),
  'BLOB en un índice': conIndice(conCampo({ tipo: 'BLOB' }), ['x']),
  'zona horaria única': conCampo({ tipo: 'TIMESTAMP WITH TIME ZONE', unico: true }),
  'índice repetido': conIndice(conTablas('a'), ['id']),
  'el mismo índice en dos tablas': conIndice(
    conIndice(
      agregarCampo(conCampo(DATOS.entero, conTablas('a', 'b')), 't1', { nombre: 'y' }),
      ['x'],
      { nombre: 'ix' },
    ),
    ['y'],
    { nombre: 'IX' },
    't1',
  ),
  'dos restricciones con el mismo nombre': conCheck(
    conCheck(conTablas('a', 'b'), 'id > 0', 'r'),
    'id > 0',
    'R',
    't1',
  ),
  'condición con la fecha de hoy': conCheck(conCampo({ tipo: 'DATE' }), 'x < SYSDATE'),
  'palabra reservada sin comillas': conCheck(
    conCampo({ ...DATOS.entero, nombre: 'number' }),
    'number > 0',
  ),
  'comillas que no son como se guardó': conCheck(conCampo(DATOS.entero), '"x" > 0'),
  'símbolos de otro lenguaje en una condición': conCheck(conCampo(DATOS.entero), 'x > :x'),
  'nombre con # sin comillas': conCheck(conCampo({ ...DATOS.entero, nombre: '#x' }), '#x > 0'),
  'nombre que empieza con un número': conCheck(
    conCampo({ ...DATOS.entero, nombre: '9n' }),
    '9n > 0',
  ),
  'tipo donde iría un campo': conCheck(conTablas('a'), 'number IS NULL'),
  'fecha que se actualiza en una tabla llamada como su tipo': conCampo(
    { tipo: 'TIMESTAMP', postgres: actualizar },
    conTablas('timestamp'),
  ),
  'fecha que se actualiza en una tabla llamada como la clave': conCampo(
    { tipo: 'DATE', postgres: actualizar },
    conTablas('NUMBER'),
  ),
  'dos autoincrementos': (() => {
    const c = conCampo(DATOS.entero);
    const [t] = c.tablas;
    if (!t) throw new Error();
    const campos = t.campos.map((x) => ({ ...x, autoincremento: true, nulo: false }));
    return { ...c, tablas: [{ ...t, campos }] };
  })(),
  'dos relaciones iguales': (() => {
    const c = relacionarTablas(conTablas('a', 'b'), 'uno-muchos', 't0', 't1');
    return { ...c, relaciones: c.relaciones.flatMap((r) => [r, { ...r, id: 'otra' }]) };
  })(),
  'texto demasiado largo': conCampo({ tipo: 'VARCHAR2', parametros: '4001' }),
};
