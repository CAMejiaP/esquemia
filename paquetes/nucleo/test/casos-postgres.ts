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
  type Indice,
  type Relacion,
  relacionarCampos,
  relacionarTablas,
  type Tabla,
  TIPOS_POSTGRES,
} from '../src/index.ts';

export const conTablas = (...nombres: string[]) =>
  nombres.reduce<ContenidoDiagrama>(
    (c, n, i) => cambiarTabla(crearTabla(c, i * 300, 0, `t${i}`), `t${i}`, { nombre: n }),
    diagramaVacio('postgresql'),
  );
export const tabla = (c: ContenidoDiagrama, id: string) => buscarTabla(c, id) as Tabla;
export const campo = (c: ContenidoDiagrama, t: string, nombre: string) =>
  tabla(c, t).campos.find((x) => x.nombre === nombre) as Campo;
const cambiar = (c: ContenidoDiagrama, t: string, nombre: string, datos: Partial<Campo>) =>
  cambiarCampo(c, t, campo(c, t, nombre).id, datos);
const LISTA = { postgres: { lista: true, actualizar: false } };

/** Una tabla `a` con su `id` y un campo `x`. */
export const conCampo = (datos: Partial<Campo>, c = conTablas('a')) =>
  agregarCampo(c, 't0', { nombre: 'x', ...datos });
export const conIndice = (
  c: ContenidoDiagrama,
  campos: string[],
  {
    metodo = 'btree',
    donde = '',
    ...datos
  }: Partial<Indice> & Partial<NonNullable<Indice['postgres']>> = {},
  t = 't0',
) => {
  const nuevo = agregarIndice(c, t);
  const id = tabla(nuevo, t).indices.at(-1)?.id ?? '';
  return cambiarIndice(nuevo, t, id, {
    ...datos,
    campos: campos.map((n) => campo(nuevo, t, n).id),
    postgres: { metodo, donde },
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
  c = agregarCampo(c, 't0', { nombre: 'nombre', nulo: false, unico: true });
  c = relacionarTablas(c, 'uno-muchos', 't0', 't1');
  c = relacionarTablas(c, 'uno-uno', 't1', 't2');
  c = relacionarTablas(c, 'muchos-muchos', 't3', 't4');
  const intermedia = c.tablas.at(-1)?.id as string;
  // Consigo misma, y hacia una clave compuesta.
  c = relacionarTablas(c, 'uno-muchos', 't5', 't5');
  c = cambiarAcciones(c, c.relaciones.at(-1)?.id as string, { alBorrar: 'SET NULL' });
  c = relacionarTablas(c, 'uno-uno', intermedia, 't6');
  c = agregarFechas(agregarFechas(c, 't3'), 't1');
  c = agregarCampo(c, 't3', {
    nombre: 'precio',
    tipo: 'numeric',
    parametros: '12,2',
    nulo: false,
    porDefecto: '0',
  });
  return conCheck(c, 'precio >= 0 AND "fecha_modificacion" >= Fecha_Creacion', 'precio_ok', 't3');
}

const todosLosTipos = (lista: boolean) =>
  TIPOS_POSTGRES.filter((t) => !t.oculto).reduce(
    (c, t) =>
      agregarCampo(c, 't0', {
        nombre: `c_${t.nombre}`,
        tipo: t.nombre,
        parametros: t.inicial ?? '',
        valores: t.parametros === 'valores' ? ['uno', "d'os", 'c\\3', 'con, coma'] : [],
        postgres: { lista, actualizar: false },
      }),
    conTablas('tipos'),
  );

/** Se crean y además se insertan: hay valores que PostgreSQL solo rechaza al usarlos. */
const DEFECTOS: [Partial<Campo>, string][] = [
  [{ tipo: 'integer' }, '-2147483648'],
  [{ tipo: 'smallint' }, '+32767'],
  [{ tipo: 'bigint' }, '-9223372036854775808'],
  [{ tipo: 'numeric', parametros: '5,2' }, '-999.994'],
  [{ tipo: 'numeric', parametros: '2,2' }, '0.99'],
  [{ tipo: 'numeric' }, '123456789012345678901234567890.123'],
  [{ tipo: 'real' }, '1.5e3'],
  [{ tipo: 'double precision' }, '1e300'],
  [{ tipo: 'boolean' }, 'true'],
  [{ tipo: 'bit', parametros: '4' }, '0101'],
  [{ tipo: 'varbit' }, "b'01'"],
  [{ tipo: 'varchar', parametros: '20' }, "l'eña \\ 1"],
  [{ tipo: 'text' }, "'activo'"],
  [{ tipo: 'text' }, "''"],
  [{ tipo: 'text' }, 'now()'],
  [{ tipo: 'char', parametros: '3' }, 'abc'],
  [{ tipo: 'enum', valores: ['a', 'b'] }, 'b'],
  [{ tipo: 'date' }, '2024-02-29'],
  [{ tipo: 'date' }, 'CURRENT_DATE'],
  [{ tipo: 'time' }, '08:30'],
  [{ tipo: 'time' }, 'LOCALTIME'],
  [{ tipo: 'time' }, 'current_time(3)'],
  [{ tipo: 'timestamptz' }, '2026-01-31 08:30:00-06'],
  [{ tipo: 'timestamptz' }, '2026-01-31T08:30:00Z'],
  [{ tipo: 'timestamptz' }, '2026-01-31'],
  [{ tipo: 'timestamptz', parametros: '3' }, 'now()'],
  [{ tipo: 'timestamp' }, 'CURRENT_TIMESTAMP(3)'],
  [{ tipo: 'timestamp' }, "(now() AT TIME ZONE 'utc')"],
  [{ tipo: 'interval' }, '1 day 02:30'],
  [{ tipo: 'interval' }, '30 minutes'],
  [{ tipo: 'uuid' }, 'gen_random_uuid()'],
  [{ tipo: 'uuid' }, '00000000-0000-0000-0000-000000000000'],
  [{ tipo: 'jsonb' }, '{"a": "b\'c"}'],
  [{ tipo: 'bytea' }, '\\x1F2e'],
  [{ tipo: 'inet' }, "('127.0.0.1')"],
  [{ tipo: 'int4range' }, "('[1,5)')"],
  [{ tipo: 'integer', ...LISTA }, '{1, 2,null}'],
  [{ tipo: 'text', ...LISTA }, '{}'],
  [{ tipo: 'text', ...LISTA }, '(\'{"a,b"}\')'],
  [{ tipo: 'text', ...LISTA }, "(ARRAY['a', 'b'])"],
  [{ tipo: 'enum', valores: ['a', 'b c'], ...LISTA }, '{a,b c}'],
  [{ tipo: 'bit', parametros: '2', ...LISTA }, '{01,10}'],
  [{ tipo: 'integer' }, 'NULL'],
];

function nombresRaros(): ContenidoDiagrama {
  let c = conTablas('select', 'co`mi"llas', 'año nuevo', 'x'.repeat(63), `${'x'.repeat(62)}y`);
  // En PostgreSQL, las mayúsculas y el espacio final distinguen.
  c = cambiarTabla(crearTabla(c, 0, 0, 't5'), 't5', { nombre: 'SELECT ' });
  c = relacionarTablas(c, 'uno-muchos', 't0', 't1');
  c = relacionarTablas(c, 'uno-muchos', 't1', 't2');
  c = relacionarTablas(c, 'uno-muchos', 't3', 't0');
  c = relacionarTablas(c, 'uno-muchos', 't4', 't0');
  // El campo que crea la relación pasa de 63 letras.
  const largos = tabla(c, 't0').campos.filter((x) => x.nombre.length > 63);
  largos.forEach((x, i) => {
    c = cambiarCampo(c, 't0', x.id, { nombre: `${'z'.repeat(61)}_${i}` });
  });
  c = cambiarTabla(c, 't0', { comentario: "It's\nun \\ comentario 😀" });
  c = cambiar(c, 't0', 'id', { comentario: 'clave; -- no es un comentario SQL' });
  c = agregarCampo(c, 't0', { nombre: 'order by', unico: true });
  c = agregarCampo(c, 't0', { nombre: 'ID', tipo: 'enum', valores: ['', 'ñ'] });
  c = agregarCampo(c, 't3', { nombre: 'ñ'.repeat(31), tipo: 'enum', valores: ['a'] });
  c = agregarCampo(c, 't4', { nombre: 'ñ'.repeat(31), tipo: 'enum', valores: ['a'] });
  const actualizar = { tipo: 'date', postgres: { lista: false, actualizar: true } };
  c = agregarCampo(c, 't0', { nombre: 'cam$$bio "x"', ...actualizar });
  c = agregarCampo(c, 't1', { nombre: 'y'.repeat(63), ...actualizar });
  c = agregarCampo(c, 't1', { nombre: `${'y'.repeat(62)}z`, ...actualizar });
  return cambiarBase(c, { crear: true, nombre: 'mi "esquema"' });
}

const enumCompartido = (() => {
  let c = conTablas('estado', 'pedido', 'estado_id');
  c = cambiar(c, 't0', 'id', { tipo: 'enum', valores: ['a', 'b'] });
  c = relacionarTablas(c, 'uno-muchos', 't0', 't1');
  c = cambiar(c, 't1', 'estado_id', { porDefecto: 'a' });
  return c;
})();

export const VALIDOS: Record<string, ContenidoDiagrama> = {
  tienda: tienda(),
  'todos los tipos': todosLosTipos(false),
  'listas de todos los tipos': todosLosTipos(true),
  'uuid ordenado por fecha': conCampo({ tipo: 'uuid', porDefecto: '(uuidv7())' }),
  'valores por defecto': DEFECTOS.reduce(
    (c, [datos, porDefecto], i) => agregarCampo(c, 't0', { ...datos, nombre: `c${i}`, porDefecto }),
    conTablas('defectos'),
  ),
  'nombres raros': nombresRaros(),
  'clave foránea hacia un enum': enumCompartido,
  'clave compuesta reordenada': (() => {
    let c = relacionarTablas(conTablas('a', 'b', 'c'), 'muchos-muchos', 't0', 't1');
    const m = c.tablas.at(-1) as Tabla;
    c = relacionarTablas(c, 'uno-muchos', m.id, 't2');
    return {
      ...c,
      tablas: c.tablas.map((t) => (t.id === m.id ? { ...t, campos: [...t.campos].reverse() } : t)),
    };
  })(),
  'varios autoincrementos': conCampo({ tipo: 'integer', autoincremento: true, nulo: false }),
  'condición con funciones': conCheck(
    conCampo({ nombre: 'Mi x' }),
    `char_length("Mi x") > 3 AND "Mi x" NOT ILIKE '%)%' AND "Mi x" ~ '^\\w' AND "Mi x"::varchar(3) COLLATE "C" <> 'it''s' AND id BETWEEN 1 AND 10 AND extract(year FROM now()) > 2000`,
  ),
  'condición con tipos escritos': conCheck(
    conCampo({ tipo: 'date' }),
    "a.x >= date '2020-01-01' AND CAST(x AS timestamp) < now() + interval '1 year'",
  ),
  'índices propios': (() => {
    let c = conCampo({ tipo: 'jsonb' });
    c = agregarCampo(c, 't0', { nombre: 'l', tipo: 'integer', ...LISTA });
    c = agregarCampo(c, 't0', { nombre: 'b', tipo: 'tsvector' });
    c = agregarCampo(c, 't0', { nombre: 'r', tipo: 'tstzrange' });
    c = agregarCampo(c, 't0', { nombre: 'p', tipo: 'point' });
    c = conIndice(c, ['x', 'l', 'b'], { metodo: 'gin' });
    c = conIndice(c, ['b', 'r', 'p'], { metodo: 'gist', donde: 'p IS NOT NULL' });
    return conIndice(c, ['id', 'r'], { unico: true, donde: 'id > 5' });
  })(),
  'sin clave primaria': cambiar(conCampo({}), 't0', 'id', { pk: false, autoincremento: false }),
  'tabla sin campos': {
    ...diagramaVacio('postgresql'),
    tablas: [{ ...tabla(conTablas('a'), 't0'), campos: [] }],
  },
  'mismos nombres de restricción en dos tablas': conCheck(
    conCheck(conTablas('a', 'b'), '1 = 1', 'ok'),
    '1 = 1',
    'ok',
    't1',
  ),
};

const relacionada = relacionarTablas(conTablas('a', 'b'), 'uno-muchos', 't0', 't1');
const haciaUnico = (() => {
  let c = conCampo({ tipo: 'integer', unico: true }, conTablas('a', 'b'));
  c = agregarCampo(c, 't1', { nombre: 'y', tipo: 'integer' });
  c = relacionarCampos(
    c,
    { tabla: 't1', campo: campo(c, 't1', 'y').id },
    { tabla: 't0', campo: campo(c, 't0', 'x').id },
  ) as ContenidoDiagrama;
  return cambiar(c, 't0', 'x', { unico: false });
})();

/** El revisor los marca como error, y PostgreSQL los rechaza al crear o al insertar. */
export const INVALIDOS: Record<string, ContenidoDiagrama> = {
  'tabla repetida': cambiarTabla(conTablas('a', 'b'), 't1', { nombre: 'a' }),
  'tabla llamada como la clave de otra': conTablas('a', 'a_pkey'),
  'tabla sin nombre': conTablas(''),
  'campo repetido': cambiar(conCampo({}), 't0', 'x', { nombre: 'id' }),
  'campo del sistema': conCampo({ nombre: 'xmin' }),
  'varchar de cero': conCampo({ tipo: 'varchar', parametros: '0' }),
  'numeric con demasiada precisión': conCampo({ tipo: 'numeric', parametros: '1001' }),
  'enum con valores iguales': conCampo({ tipo: 'enum', valores: ['a', 'a'] }),
  'enum con un valor muy largo': conCampo({ tipo: 'enum', valores: ['ñ'.repeat(32)] }),
  'defecto fuera de rango': conCampo({ tipo: 'smallint', porDefecto: '32768' }),
  'defecto de texto en un número': conCampo({ tipo: 'integer', porDefecto: 'hola' }),
  'defecto numeric que no cabe': conCampo({
    tipo: 'numeric',
    parametros: '4,2',
    porDefecto: '99.995',
  }),
  'defecto real que no cabe': conCampo({ tipo: 'real', porDefecto: '1e39' }),
  'defecto más largo que el campo': conCampo({
    tipo: 'varchar',
    parametros: '2',
    porDefecto: 'abc',
  }),
  'defecto fuera del enum': conCampo({ tipo: 'enum', valores: ['a'], porDefecto: 'b' }),
  'fecha que no existe': conCampo({ tipo: 'date', porDefecto: '2025-02-29' }),
  'hora imposible': conCampo({ tipo: 'timestamptz', porDefecto: '2025-02-20 25:00' }),
  'intervalo inventado': conCampo({ tipo: 'interval', porDefecto: '3 lunas' }),
  'uuid a medias': conCampo({ tipo: 'uuid', porDefecto: '1234' }),
  'json mal escrito': conCampo({ tipo: 'jsonb', porDefecto: '{a}' }),
  'bit de otro largo': conCampo({ tipo: 'bit', parametros: '3', porDefecto: '01' }),
  'lista sin llaves': conCampo({ tipo: 'integer', porDefecto: '1,2', ...LISTA }),
  'lista con un elemento malo': conCampo({ tipo: 'integer', porDefecto: '{1,b}', ...LISTA }),
  'lista con un elemento vacío': conCampo({ tipo: 'text', porDefecto: '{a,,b}', ...LISTA }),
  'NULL en un campo obligatorio': conCampo({ tipo: 'integer', nulo: false, porDefecto: 'NULL' }),
  'defecto sin cerrar': conCampo({ tipo: 'integer', porDefecto: '(1))((2)' }),
  'json único': conCampo({ tipo: 'json', unico: true }),
  'punto en un índice': conIndice(conCampo({ tipo: 'point' }), ['x']),
  'GIN en un número': conIndice(conCampo({ tipo: 'integer' }), ['x'], { metodo: 'gin' }),
  'GiST en un texto': conIndice(conCampo({}), ['x'], { metodo: 'gist' }),
  'índice sin campos': conIndice(conTablas('a'), []),
  'índices repetidos entre tablas': conIndice(
    conIndice(conTablas('a', 'b'), ['id'], { nombre: 'ix' }),
    ['id'],
    { nombre: 'ix' },
    't1',
  ),
  'índice llamado como una tabla': conIndice(conTablas('a', 'b'), ['id'], { nombre: 'b' }),
  'índice parcial con la fecha de hoy': conIndice(conCampo({ tipo: 'timestamptz' }), ['x'], {
    donde: 'x > now()',
  }),
  'índice parcial con un campo que no existe': conIndice(conTablas('a'), ['id'], {
    donde: 'y > 1',
  }),
  'relación a un campo no único': haciaUnico,
  'relación a un único parcial': conIndice(haciaUnico, ['x'], { unico: true, donde: 'x > 0' }),
  'relación a media clave': cambiar(
    agregarCampo(relacionada, 't0', { nombre: 'x', tipo: 'integer' }),
    't0',
    'x',
    { pk: true },
  ),
  'condición sin cerrar': conCheck(conTablas('a'), '(1 = 1'),
  'condición con un campo que no existe': conCheck(conTablas('a'), 'precio > 0'),
  'condición con mayúsculas sin comillas': conCheck(conCampo({ nombre: 'Precio' }), "Precio > ''"),
  'condición con una consulta': conCheck(conTablas('a'), 'id > (SELECT 1)'),
  'condición con una suma de filas': conCheck(conTablas('a'), 'count(id) > 1'),
  'restricciones con el mismo nombre': conCheck(
    conCheck(conTablas('a'), '1 = 1', 'ok'),
    '1 = 1',
    'ok',
  ),
  'esquema sin nombre': cambiarBase(conTablas('a'), { crear: true }),
  'esquema del sistema': cambiarBase(conTablas('a'), { crear: true, nombre: 'pg_mio' }),
  'clave foránea hacia dos tipos': (() => {
    const c = cambiar(
      relacionarTablas(conTablas('a', 'b', 'c'), 'uno-muchos', 't0', 't1'),
      't2',
      'id',
      { tipo: 'text' },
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

/** PostgreSQL los acepta, pero no harían lo que se ve en el diagrama. */
export const ENGANOSOS: Record<string, ContenidoDiagrama> = {
  'nombre recortado': conTablas('a'.repeat(64)),
  'nombre recortado por los acentos': conTablas('ñ'.repeat(32)),
  'numeric con más decimales que cifras': conCampo({ tipo: 'numeric', parametros: '3,5' }),
  'enum sin valores': conCampo({ tipo: 'enum' }),
};
