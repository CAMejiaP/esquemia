import {
  agregarCampoMongo,
  agregarIndiceMongo,
  type Campo,
  type CampoMongo,
  type ContenidoDiagrama,
  cambiarBase,
  cambiarCampo,
  cambiarIndice,
  cambiarTabla,
  crearColeccion,
  diagramaVacio,
  type Indice,
  relacionarColecciones,
} from '../src/index.ts';

type Datos = Partial<Omit<Campo, 'mongo'>> & { mongo?: Partial<CampoMongo> };

/** Colecciones con sus nombres e ids `t0`, `t1`… */
export const conColecciones = (...nombres: string[]): ContenidoDiagrama =>
  nombres.reduce(
    (c, nombre, i) => cambiarTabla(crearColeccion(c, i * 300, 0, `t${i}`), `t${i}`, { nombre }),
    diagramaVacio(),
  );

/** Agrega un campo con un id conocido a la primera colección. */
export function con(c: ContenidoDiagrama, id: string, datos: Datos = {}, padre?: string) {
  const antes = new Set(c.tablas[0]?.campos.map((x) => x.id));
  const nuevo = agregarCampoMongo(c, 't0', padre ?? null, { nombre: id, ...datos });
  return {
    ...nuevo,
    tablas: nuevo.tablas.map((t, i) =>
      i ? t : { ...t, campos: t.campos.map((x) => (antes.has(x.id) ? x : { ...x, id })) },
    ),
  };
}

const uno = (datos: Datos) => con(conColecciones('a'), 'x', datos);

export function conIndice(
  c: ContenidoDiagrama,
  campos: string[],
  mongo: Partial<Indice['mongo']> = {},
  datos: Partial<Indice> = {},
) {
  const nuevo = agregarIndiceMongo(c, 't0');
  const id = nuevo.tablas[0]?.indices.at(-1)?.id ?? '';
  return cambiarIndice(nuevo, 't0', id, {
    campos,
    ...datos,
    mongo: { descendentes: [], texto: false, caduca: '', ...mongo },
  });
}

const renombrar = (nombre: string) => cambiarTabla(conColecciones('a'), 't0', { nombre });
const dosListas = () => {
  let c = con(conColecciones('a'), 'l1', { tipo: 'object', mongo: { lista: true } });
  c = con(c, 'l2', { tipo: 'string', mongo: { lista: true } });
  return con(c, 'dentro', {}, 'l1');
};
const anidados = () => {
  let c = con(conColecciones('a'), 'direccion', { tipo: 'object' });
  c = con(c, 'ciudad', { nulo: false, unico: true }, 'direccion');
  c = con(c, 'lugar', { tipo: 'object', mongo: { lista: true } }, 'direccion');
  return con(c, 'altura', { tipo: 'double', mongo: { minimo: '-10.5' } }, 'lugar');
};

export const VALIDOS: Record<string, ContenidoDiagrama> = {
  'una colección vacía': conColecciones('a'),
  'valores por defecto': con(
    con(conColecciones('a'), 'n', { tipo: 'int', porDefecto: '0' }),
    'raro',
    { porDefecto: 'uno\n*/ throw 1;\u2028dos' },
  ),
  'nombres raros': con(renombrar('año nuevo "x" / é\\'), 'ñandú 😀 "a"\'', { nulo: false }),
  'nombres que solo cambian en mayúsculas': conColecciones('a', 'A'),
  'nombres que son palabras de JavaScript': con(renombrar('class'), 'constructor', { nulo: false }),
  'objetos y listas anidados': anidados(),
  'colección cerrada': cambiarTabla(anidados(), 't0', {
    mongo: { cerrada: true, accion: 'error' },
    comentario: 'Con "comillas" y\nlíneas',
  }),
  'solo avisar': cambiarTabla(anidados(), 't0', { mongo: { cerrada: false, accion: 'warn' } }),
  'límites de texto': uno({ mongo: { minimo: '2', maximo: '10', aceptaNull: true } }),
  'límites de int': uno({ tipo: 'int', mongo: { minimo: '-2147483648', maximo: '2147483647' } }),
  'límites de long': uno({ tipo: 'long', mongo: { maximo: '9223372036854775807' } }),
  'límites de decimal': uno({
    tipo: 'decimal',
    mongo: { minimo: '0.10', maximo: '99999999999.99' },
  }),
  'límites de number': uno({ tipo: 'number', mongo: { minimo: '0.5' } }),
  'valores permitidos y null': uno({ valores: ['a', "b'", 'c"'], mongo: { aceptaNull: true } }),
  'lista de textos': uno({
    valores: ['a', 'b'],
    mongo: {
      lista: true,
      minElementos: '1',
      maxElementos: '3',
      sinRepetir: true,
      aceptaNull: true,
    },
  }),
  'lista de cualquier cosa': uno({ tipo: 'mixed', mongo: { lista: true } }),
  patrón: uno({ mongo: { patron: '(?i)^[a-zñ]+\\.\\d{2}$' } }),
  'único que puede faltar': uno({ unico: true }),
  'único dentro de una lista': con(
    con(conColecciones('a'), 'l', { tipo: 'object', nulo: false, mongo: { lista: true } }),
    'sku',
    { nulo: false, unico: true },
    'l',
  ),
  'índice compuesto': conIndice(con(uno({}), 'y'), ['x', 'y'], { descendentes: ['y'] }),
  'índice compuesto con una lista': conIndice(dosListas(), ['dentro', 'l1']),
  'índice de texto': conIndice(con(uno({}), 'y'), ['x', 'y'], { texto: true }),
  'índice que caduca': conIndice(uno({ tipo: 'date' }), ['x'], { caduca: '3600' }),
  'caduca en el momento': conIndice(uno({ tipo: 'date' }), ['x'], { caduca: '0' }),
  'índice igual al de un campo único': conIndice(uno({ unico: true, nulo: false }), ['x']),
  'referencias de las tres clases': (['una', 'unica', 'varias'] as const).reduce(
    (c, tipo) => relacionarColecciones(c, tipo, 't0', 't1'),
    conColecciones('a', 'b'),
  ),
  'referencia a sí misma': relacionarColecciones(conColecciones('a'), 'una', 't0', 't0'),
  'elige la base': cambiarBase(conColecciones('a'), { crear: true, nombre: 'esquemia_elegida' }),
  'todos los tipos': ['string', 'int', 'long', 'double', 'decimal', 'number', 'bool', 'date']
    .concat(['objectId', 'object', 'binData', 'mixed'])
    .reduce((c, tipo) => con(c, tipo, { tipo, nulo: false }), conColecciones('a')),
};

const profundo = () => {
  let c = con(conColecciones('a'), 'n0', { tipo: 'object' });
  for (let i = 1; i < 100; i++) c = con(c, `n${i}`, { tipo: 'object' }, `n${i - 1}`);
  return c;
};

/** El servidor rechaza estos scripts. */
export const INVALIDOS: Record<string, ContenidoDiagrama> = {
  'colección sin nombre': renombrar(''),
  'colección con $': renombrar('a$b'),
  'colección con punto al inicio': renombrar('.a'),
  'colección de MongoDB': renombrar('system.a'),
  'nombre larguísimo': renombrar('ñ'.repeat(130)),
  'base con espacio': cambiarBase(conColecciones('a'), { crear: true, nombre: 'mi base' }),
  'patrón sin cerrar': uno({ mongo: { patron: '(a' } }),
  'valores repetidos': uno({ valores: ['a', 'a'] }),
  'índice sin campos': conIndice(uno({}), []),
  'índice reservado': conIndice(uno({}), ['x'], {}, { nombre: '_id_' }),
  'índices con el mismo nombre': conIndice(
    conIndice(con(uno({}), 'y'), ['x'], {}, { nombre: 'z' }),
    ['y'],
    {},
    { nombre: 'z' },
  ),
  'índices iguales': conIndice(conIndice(uno({}), ['x']), ['x']),
  'único dos veces': conIndice(uno({ unico: true, nulo: false }), ['x'], {}, { unico: true }),
  'dos índices de texto': conIndice(conIndice(con(uno({}), 'y'), ['x'], { texto: true }), ['y'], {
    texto: true,
  }),
  'caduca con dos campos': conIndice(con(uno({ tipo: 'date' }), 'y'), ['x', 'y'], { caduca: '5' }),
  'caduca demasiado': conIndice(uno({ tipo: 'date' }), ['x'], { caduca: '3000000000' }),
  'demasiado profundo': profundo(),
};

/** El servidor los acepta, pero el resultado no sería el que se dibujó. */
export const ENGANOSOS: Record<string, ContenidoDiagrama> = {
  'colecciones repetidas': conColecciones('a', 'a'),
  'campo sin nombre': uno({ nombre: '' }),
  'campo con punto': cambiarCampo(uno({}), 't0', 'x', { nombre: 'a.b' }),
  'campo con $': cambiarCampo(uno({}), 't0', 'x', { nombre: '$a' }),
  'campos repetidos': cambiarCampo(con(uno({}), 'y'), 't0', 'y', { nombre: 'x' }),
  'límite que no cabe': uno({ tipo: 'int', mongo: { maximo: '2147483648' } }),
  'límite que no es número': uno({ tipo: 'decimal', mongo: { minimo: 'abc' } }),
  'índice con dos listas': conIndice(dosListas(), ['dentro', 'l2']),
  'el índice de _id': (() => {
    const c = uno({});
    return conIndice(c, [c.tablas[0]?.campos[0]?.id ?? '']);
  })(),
};
