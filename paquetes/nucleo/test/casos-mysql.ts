import {
  agregarCampo,
  agregarFechas,
  agregarIndice,
  buscarTabla,
  type Campo,
  type ContenidoDiagrama,
  cambiarAcciones,
  cambiarBase,
  cambiarCampo,
  cambiarIndice,
  cambiarTabla,
  crearTabla,
  diagramaVacio,
  type Relacion,
  relacionarCampos,
  relacionarTablas,
  type Tabla,
  TIPOS_MYSQL,
} from '../src/index.ts';

export const conTablas = (...nombres: string[]) =>
  nombres.reduce<ContenidoDiagrama>(
    (c, n, i) => cambiarTabla(crearTabla(c, i * 300, 0, `t${i}`), `t${i}`, { nombre: n }),
    diagramaVacio(),
  );
const tabla = (c: ContenidoDiagrama, id: string) => buscarTabla(c, id) as Tabla;
const campo = (c: ContenidoDiagrama, t: string, nombre: string) =>
  tabla(c, t).campos.find((x) => x.nombre === nombre) as Campo;
const cambiar = (c: ContenidoDiagrama, t: string, nombre: string, datos: Partial<Campo>) =>
  cambiarCampo(c, t, campo(c, t, nombre).id, datos);

/** Una tabla `a` con su `id` y un campo `x`. */
export const conCampo = (datos: Partial<Campo>, c = conTablas('a')) =>
  agregarCampo(c, 't0', { nombre: 'x', parametros: '', ...datos });
export const conIndice = (
  c: ContenidoDiagrama,
  campos: string[],
  datos: { unico?: boolean } = {},
) => {
  const nuevo = agregarIndice(c, 't0');
  const id = tabla(nuevo, 't0').indices.at(-1)?.id ?? '';
  return cambiarIndice(nuevo, 't0', id, {
    ...datos,
    campos: campos.map((n) => campo(nuevo, 't0', n).id),
  });
};
export const conCheck = (c: ContenidoDiagrama, expresion: string, nombre = '', t = 't0') =>
  cambiarTabla(c, t, {
    restricciones: [
      ...tabla(c, t).restricciones,
      { id: `r${tabla(c, t).restricciones.length}`, nombre, expresion },
    ],
  });

function tienda(): ContenidoDiagrama {
  let c = conTablas('rol', 'usuario', 'perfil', 'producto', 'etiqueta', 'empleado', 'nota');
  c = agregarCampo(c, 't0', { nombre: 'nombre', parametros: '50', nulo: false, unico: true });
  c = relacionarTablas(c, 'uno-muchos', 't0', 't1');
  c = relacionarTablas(c, 'uno-uno', 't1', 't2');
  c = relacionarTablas(c, 'muchos-muchos', 't3', 't4');
  const intermedia = c.tablas.at(-1)?.id as string;
  // Consigo misma, y hacia una clave compuesta.
  c = relacionarTablas(c, 'uno-muchos', 't5', 't5');
  c = cambiarAcciones(c, c.relaciones.at(-1)?.id as string, { alBorrar: 'SET NULL' });
  c = relacionarTablas(c, 'uno-uno', intermedia, 't6');
  c = agregarFechas(c, 't3');
  c = agregarCampo(c, 't3', {
    nombre: 'precio',
    tipo: 'DECIMAL',
    parametros: '12,2',
    nulo: false,
    porDefecto: '0',
  });
  return conCheck(c, 'precio >= 0 AND `fecha_modificacion` >= fecha_creacion', 'precio_ok', 't3');
}

function todosLosTipos(): ContenidoDiagrama {
  return TIPOS_MYSQL.reduce(
    (c, t) =>
      agregarCampo(c, 't0', {
        nombre: `c_${t.nombre}`,
        tipo: t.nombre,
        parametros: t.inicial ?? '',
        valores: t.parametros === 'valores' ? ['uno', "d'os", 'c\\3'] : [],
      }),
    conTablas('tipos'),
  );
}

const DEFECTOS: [Partial<Campo>, string][] = [
  [{ tipo: 'INT' }, '-2147483648'],
  [{ tipo: 'BIGINT', sinSigno: true }, '18446744073709551615'],
  [{ tipo: 'DECIMAL', parametros: '5,2' }, '-999.99'],
  [{ tipo: 'DOUBLE' }, '1.5e3'],
  [{ tipo: 'BOOLEAN' }, 'true'],
  [{ tipo: 'BIT', parametros: '4' }, '0101'],
  [{ tipo: 'VARCHAR', parametros: '20' }, "l'eña \\ 1"],
  [{ tipo: 'VARCHAR', parametros: '20' }, "'activo'"],
  [{ tipo: 'VARCHAR', parametros: '20' }, "''"],
  [{ tipo: 'CHAR', parametros: '36' }, '(UUID())'],
  [{ tipo: 'TEXT' }, 'hola'],
  [{ tipo: 'ENUM', valores: ['a', 'b'] }, 'b'],
  [{ tipo: 'SET', valores: ['a', 'b'] }, 'a,b'],
  [{ tipo: 'DATE' }, '2024-02-29'],
  [{ tipo: 'DATE' }, 'CURRENT_DATE'],
  [{ tipo: 'TIME' }, '08:30'],
  [{ tipo: 'TIME' }, 'CURRENT_TIME'],
  [{ tipo: 'DATETIME' }, '2026-01-31 08:30:00'],
  [{ tipo: 'DATETIME', parametros: '3' }, 'now()'],
  [{ tipo: 'TIMESTAMP', parametros: '6' }, 'CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'],
  [{ tipo: 'TIMESTAMP' }, 'ON UPDATE CURRENT_TIMESTAMP'],
  [{ tipo: 'YEAR' }, '2026'],
  [{ tipo: 'JSON' }, '{"a": "b\'c"}'],
  [{ tipo: 'BINARY', parametros: '16' }, '(UUID_TO_BIN(UUID()))'],
  [{ tipo: 'BLOB' }, 'x'],
  [{ tipo: 'POINT' }, '(POINT(0, 0))'],
  [{ tipo: 'INT' }, 'NULL'],
];

function nombresRaros(): ContenidoDiagrama {
  let c = conTablas('select', 'co`mi"llas', 'año nuevo', 'x'.repeat(64), `${'x'.repeat(63)}y`);
  c = relacionarTablas(c, 'uno-muchos', 't0', 't1');
  c = relacionarTablas(c, 'uno-muchos', 't1', 't2');
  c = relacionarTablas(c, 'uno-muchos', 't3', 't0');
  c = relacionarTablas(c, 'uno-muchos', 't4', 't0');
  // El campo que crea la relación pasa de 64 letras.
  const largos = tabla(c, 't0').campos.filter((x) => x.nombre.length > 64);
  largos.forEach((x, i) => {
    c = cambiarCampo(c, 't0', x.id, { nombre: `${'z'.repeat(62)}_${i}` });
  });
  c = cambiarTabla(c, 't0', { comentario: "It's\nun \\ comentario" });
  c = cambiar(c, 't0', 'id', { comentario: 'clave; -- no es un comentario SQL' });
  c = agregarCampo(c, 't0', { nombre: 'order by', unico: true });
  return cambiarBase(c, { crear: true, nombre: 'mi `base`', intercalacion: 'utf8mb4_bin' });
}

function claveReordenada(): ContenidoDiagrama {
  let c = conTablas('a', 'b', 'c');
  c = relacionarTablas(c, 'muchos-muchos', 't0', 't1');
  const m = c.tablas.at(-1) as Tabla;
  c = relacionarTablas(c, 'uno-muchos', m.id, 't2');
  return {
    ...c,
    tablas: c.tablas.map((t) => (t.id === m.id ? { ...t, campos: [...t.campos].reverse() } : t)),
  };
}

export const VALIDOS: Record<string, ContenidoDiagrama> = {
  tienda: tienda(),
  'todos los tipos': todosLosTipos(),
  'valores por defecto': DEFECTOS.reduce(
    (c, [datos, porDefecto], i) =>
      agregarCampo(c, 't0', { parametros: '', ...datos, nombre: `c${i}`, porDefecto }),
    conTablas('defectos'),
  ),
  'nombres raros': nombresRaros(),
  'clave compuesta reordenada': claveReordenada(),
  'español distingue la ñ': cambiarBase(conCampo({ tipo: 'ENUM', valores: ['ano', 'año'] }), {
    intercalacion: 'utf8mb4_es_0900_ai_ci',
  }),
  'índice en el límite': conIndice(conCampo({ parametros: '768' }), ['x'], { unico: true }),
  'fila en el límite': conCampo({ parametros: '16382' }),
  'condición con funciones': conCheck(
    conCampo({ parametros: '20' }),
    "CHAR_LENGTH(x) > 3 AND x NOT LIKE '%)%' AND x REGEXP '^[a-z]' AND CAST(x AS CHAR(3)) IS NOT NULL",
  ),
  'nombres que solo difieren en un acento': relacionarTablas(
    relacionarTablas(conTablas('año', 'mes', 'ano'), 'uno-muchos', 't1', 't0'),
    'uno-muchos',
    't1',
    't2',
  ),
  'sin clave primaria': cambiar(conCampo({ tipo: 'INT' }), 't0', 'id', {
    pk: false,
    autoincremento: false,
  }),
};

const repetirTabla = cambiarTabla(conTablas('a', 'b'), 't1', { nombre: 'a' });
const relacionada = relacionarTablas(conTablas('a', 'b'), 'uno-muchos', 't0', 't1');
const aNoUnico = (() => {
  let c = conCampo({ tipo: 'INT', unico: true }, conTablas('a', 'b'));
  c = agregarCampo(c, 't1', { nombre: 'y', tipo: 'INT', parametros: '' });
  c = relacionarCampos(
    c,
    { tabla: 't1', campo: campo(c, 't1', 'y').id },
    { tabla: 't0', campo: campo(c, 't0', 'x').id },
  ) as ContenidoDiagrama;
  return cambiar(c, 't0', 'x', { unico: false });
})();

/** El revisor los marca como error, y MySQL los rechaza de verdad. */
export const INVALIDOS: Record<string, ContenidoDiagrama> = {
  'tabla repetida': repetirTabla,
  'tabla sin nombre': conTablas(''),
  'nombre con espacio al final': conTablas('a '),
  'nombre demasiado largo': conTablas('a'.repeat(65)),
  'tabla sin campos': {
    ...diagramaVacio(),
    tablas: [{ ...tabla(conTablas('a'), 't0'), campos: [] }],
  },
  'campo repetido salvo mayúsculas': cambiar(conCampo({ parametros: '9' }), 't0', 'x', {
    nombre: 'ID',
  }),
  'VARCHAR sin longitud': conCampo({ tipo: 'VARCHAR' }),
  'CHAR demasiado largo': conCampo({ tipo: 'CHAR', parametros: '256' }),
  'BIT demasiado largo': conCampo({ tipo: 'BIT', parametros: '65' }),
  'DECIMAL con más decimales que cifras': conCampo({ tipo: 'DECIMAL', parametros: '3,5' }),
  'DATETIME con siete decimales': conCampo({ tipo: 'DATETIME', parametros: '7' }),
  'ENUM sin valores': conCampo({ tipo: 'ENUM' }),
  'ENUM con valores iguales': conCampo({ tipo: 'ENUM', valores: ['Sí', 'si'] }),
  'SET con comas': conCampo({ tipo: 'SET', valores: ['a,b'] }),
  'fila demasiado larga': conCampo({ parametros: '16383' }),
  'defecto fuera de rango': conCampo({ tipo: 'TINYINT', porDefecto: '128' }),
  'defecto negativo en UNSIGNED': conCampo({ tipo: 'INT', sinSigno: true, porDefecto: '-1' }),
  'defecto de texto en un número': conCampo({ tipo: 'INT', porDefecto: 'hola' }),
  'defecto DECIMAL que no cabe': conCampo({
    tipo: 'DECIMAL',
    parametros: '4,2',
    porDefecto: '100',
  }),
  'defecto más largo que el campo': conCampo({ parametros: '2', porDefecto: 'abc' }),
  'defecto fuera del ENUM': conCampo({ tipo: 'ENUM', valores: ['a'], porDefecto: 'b' }),
  'defecto fuera del SET': conCampo({ tipo: 'SET', valores: ['a'], porDefecto: 'a,b' }),
  'fecha que no existe': conCampo({ tipo: 'DATE', porDefecto: '2025-02-29' }),
  'TIMESTAMP fuera de rango': conCampo({ tipo: 'TIMESTAMP', porDefecto: '2040-01-01' }),
  'NULL en un campo obligatorio': conCampo({ tipo: 'INT', nulo: false, porDefecto: 'NULL' }),
  'GEOMETRY con texto': conCampo({ tipo: 'GEOMETRY', porDefecto: 'x' }),
  'defecto sin cerrar': conCampo({ tipo: 'INT', porDefecto: '(1))((2)' }),
  'TEXT único': conCampo({ tipo: 'TEXT', unico: true }),
  'JSON en un índice': conIndice(conCampo({ tipo: 'JSON' }), ['x']),
  'índice demasiado largo': conIndice(conCampo({ parametros: '769' }), ['x']),
  'índice sin campos': conIndice(conTablas('a'), []),
  'índices repetidos': (() => {
    const c = conIndice(conIndice(conCampo({ tipo: 'INT' }), ['id', 'x']), ['x']);
    return cambiarTabla(c, 't0', {
      indices: tabla(c, 't0').indices.map((i, n) => ({ ...i, nombre: n ? 'IX' : 'ix' })),
    });
  })(),
  'autoincremento sin clave': cambiar(conCampo({ tipo: 'INT', pk: true }), 't0', 'id', {
    pk: false,
  }),
  'relación a un campo no único': aNoUnico,
  'relación a media clave': cambiar(
    agregarCampo(relacionada, 't0', { nombre: 'x', tipo: 'INT', parametros: '' }),
    't0',
    'x',
    { pk: true },
  ),
  'condición sin cerrar': conCheck(conTablas('a'), '(1 = 1'),
  'condición con un campo que no existe': conCheck(conTablas('a'), 'precio > 0'),
  'condición sobre un autoincremento': conCheck(conTablas('a'), 'id > 0'),
  'condición sobre una clave en cascada': conCheck(relacionada, '`a_id` > 0', '', 't1'),
  'restricciones con el mismo nombre': conCheck(
    conCheck(conTablas('a', 'b'), '1 = 1', 'ok'),
    '1 = 1',
    'OK',
    't1',
  ),
  'base sin nombre': cambiarBase(conTablas('a'), { crear: true }),
  'condición con la fecha de hoy': conCheck(conCampo({ tipo: 'DATE' }), 'x <= CURRENT_DATE'),
  'condición con una función variable': conCheck(conCampo({ tipo: 'DATETIME' }), 'x < now()'),
  'clave foránea hacia dos tipos': (() => {
    const c = cambiar(
      relacionarTablas(conTablas('a', 'b', 'c'), 'uno-muchos', 't0', 't1'),
      't2',
      'id',
      {
        tipo: 'VARCHAR',
        parametros: '20',
      },
    );
    const [par] = c.relaciones[0]?.pares ?? [];
    const destino = campo(c, 't2', 'id').id;
    const r = { ...(c.relaciones[0] as Relacion), id: 'r2', destino: 't2' };
    return {
      ...c,
      relaciones: [...c.relaciones, { ...r, pares: [{ origen: par?.origen ?? '', destino }] }],
    };
  })(),
};
