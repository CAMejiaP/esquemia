// MONGO=mongodb://… node mongo.ts: las mismas tuberías en mingo y en MongoDB.
import { BSON, MongoClient } from 'mongodb';

const PAQUETES = process.env.PAQUETES ?? '/tmp/lab/pk';
const { aggregate } = (await import(`${PAQUETES}/mingo/package/cjs/index.js`)).default;
const { ObjectId, Decimal128, Long } = BSON;
const id = (n: number) => new ObjectId(String(n).padStart(24, '0'));
type Doc = Record<string, unknown>;
const DATOS: Record<string, Doc[]> = {
  cliente: [
    {
      _id: id(1),
      nombre: 'Ana',
      saldo: 10,
      edad: 30,
      tags: ['a', 'b'],
      dir: { zona: 1 },
      alta: new Date('2026-01-31T10:20:30Z'),
      precio: Decimal128.fromString('1.10'),
      largo: Long.fromString('9007199254740993'),
    },
    {
      _id: id(2),
      nombre: 'luis',
      saldo: 0,
      edad: null,
      tags: [],
      dir: { zona: 2 },
      alta: new Date('2026-02-28T00:00:00Z'),
      precio: Decimal128.fromString('2.20'),
      largo: Long.fromNumber(5),
    },
    {
      _id: id(3),
      nombre: 'Eva',
      saldo: -5,
      tags: ['b'],
      alta: new Date('2025-12-31T23:59:59Z'),
      precio: Decimal128.fromString('3.30'),
      largo: Long.fromNumber(7),
    },
  ],
  pedido: [
    {
      _id: id(11),
      cliente_id: id(1),
      total: 50,
      items: [
        { p: 'x', n: 2 },
        { p: 'y', n: 1 },
      ],
    },
    { _id: id(12), cliente_id: id(1), total: 25.5, items: [{ p: 'x', n: 5 }] },
    { _id: id(13), cliente_id: id(2), total: 7, items: [] },
  ],
};
const E = (n: string, e: unknown): [string, Doc[]] => [
  n,
  [{ $sort: { _id: 1 } }, { $project: { r: e } }],
];
const CASOS: [string, Doc[]][] = [
  ['match', [{ $match: { saldo: { $gt: 0 } } }]],
  ['match nulo', [{ $match: { edad: null } }]],
  ['match arreglo', [{ $match: { tags: 'b', 'dir.zona': { $in: [1, 2] } } }]],
  ['regex', [{ $match: { nombre: /^a/i } }]],
  ['expr', [{ $match: { $expr: { $lt: ['$saldo', '$edad'] } } }]],
  ['tipo', [{ $match: { saldo: { $type: 'int' } } }]],
  ['elemMatch', []],
  [
    'lookup',
    [
      { $lookup: { from: 'pedido', localField: '_id', foreignField: 'cliente_id', as: 'p' } },
      { $addFields: { n: { $size: '$p' } } },
      { $sort: { _id: 1 } },
    ],
  ],
  [
    'lookup con tuberia',
    [
      {
        $lookup: {
          from: 'pedido',
          let: { c: '$_id' },
          pipeline: [
            { $match: { $expr: { $eq: ['$cliente_id', '$$c'] } } },
            { $project: { total: 1, _id: 0 } },
          ],
          as: 'p',
        },
      },
      { $project: { p: 1 } },
      { $sort: { _id: 1 } },
    ],
  ],
  [
    'lookup y unwind',
    [
      { $lookup: { from: 'pedido', localField: '_id', foreignField: 'cliente_id', as: 'p' } },
      { $unwind: { path: '$p', preserveNullAndEmptyArrays: true } },
      { $project: { nombre: 1, 'p.total': 1 } },
      { $sort: { _id: 1, 'p.total': 1 } },
    ],
  ],
  [
    'group',
    [
      {
        $group: {
          _id: '$dir.zona',
          s: { $sum: '$saldo' },
          m: { $avg: '$edad' },
          x: { $max: '$nombre' },
          n: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ],
  ],
  [
    'group de cliente',
    [
      { $sort: { _id: 1 } },
      {
        $group: {
          _id: null,
          f: { $first: '$nombre' },
          l: { $last: '$nombre' },
          p: { $push: '$saldo' },
          d: { $stdDevPop: '$saldo' },
        },
      },
    ],
  ],
  ['group decimal', [{ $group: { _id: null, s: { $sum: '$precio' } } }]],
  ['group largo', [{ $group: { _id: null, s: { $sum: '$largo' } } }]],
  [
    'addToSet',
    [
      { $unwind: '$tags' },
      { $group: { _id: null, t: { $addToSet: '$tags' } } },
      { $project: { t: { $sortArray: { input: '$t', sortBy: 1 } } } },
    ],
  ],
  [
    'facet',
    [
      {
        $facet: {
          a: [{ $count: 'n' }],
          b: [{ $match: { saldo: 0 } }, { $project: { nombre: 1 } }],
        },
      },
    ],
  ],
  [
    'bucket',
    [
      {
        $bucket: {
          groupBy: '$saldo',
          boundaries: [-10, 0, 10, 20],
          default: 'otro',
          output: { n: { $sum: 1 } },
        },
      },
    ],
  ],
  ['bucket sin default', [{ $bucket: { groupBy: '$saldo', boundaries: [0, 5] } }]],
  ['sortByCount', [{ $unwind: '$tags' }, { $sortByCount: '$tags' }]],
  [
    'replaceRoot',
    [
      { $match: { dir: { $exists: true } } },
      { $sort: { _id: 1 } },
      { $replaceRoot: { newRoot: '$dir' } },
    ],
  ],
  ['replaceRoot falta', [{ $replaceRoot: { newRoot: '$dir' } }]],
  [
    'unionWith',
    [
      { $project: { nombre: 1 } },
      { $unionWith: { coll: 'pedido', pipeline: [{ $project: { total: 1 } }] } },
      { $sort: { _id: 1 } },
    ],
  ],
  [
    'graphLookup',
    [
      {
        $graphLookup: {
          from: 'pedido',
          startWith: '$_id',
          connectFromField: '_id',
          connectToField: 'cliente_id',
          as: 'p',
        },
      },
      { $project: { n: { $size: '$p' } } },
      { $sort: { _id: 1 } },
    ],
  ],
  [
    'ventanas',
    [
      {
        $setWindowFields: {
          sortBy: { saldo: 1 },
          output: {
            a: { $sum: '$saldo', window: { documents: ['unbounded', 'current'] } },
            r: { $rank: {} },
          },
        },
      },
      { $project: { a: 1, r: 1 } },
      { $sort: { _id: 1 } },
    ],
  ],
  ['unset', [{ $unset: ['dir', 'tags', 'alta', 'precio', 'largo'] }, { $sort: { _id: 1 } }]],
  ['orden mixto', [{ $sort: { edad: 1, _id: 1 } }, { $project: { edad: 1 } }]],
  ['orden por letras', [{ $sort: { nombre: 1 } }, { $project: { nombre: 1 } }]],
  ['orden arreglo', [{ $sort: { tags: 1, _id: 1 } }, { $project: { tags: 1 } }]],
  ['proyeccion mezclada', [{ $project: { nombre: 1, saldo: 0 } }]],
  ['limit skip', [{ $sort: { _id: 1 } }, { $skip: 1 }, { $limit: 1 }, { $project: { _id: 1 } }]],
  E('aritmetica', { $add: ['$saldo', 1.5] }),
  E('suma nula', { $add: ['$edad', 1] }),
  E('suma de texto', { $add: ['$nombre', 1] }),
  E('dividir', { $divide: ['$saldo', 4] }),
  E('dividir cero', { $divide: [1, '$saldo'] }),
  E('mod', { $mod: ['$saldo', 3] }),
  E('decimal', { $multiply: ['$precio', 3] }),
  E('largo mas uno', { $add: ['$largo', 1] }),
  E('redondeo', [{ $round: [2.5, 0] }, { $round: [2.345, 2] }, { $trunc: [-2.7, 0] }]),
  E('concat nulo', { $concat: ['$nombre', null] }),
  E('concat numero', { $concat: ['$nombre', '$saldo'] }),
  E('mayusculas', { $toUpper: '$nombre' }),
  E('substr', { $substrCP: ['$nombre', 1, 2] }),
  E('split', { $split: ['a-b-c', '-'] }),
  E('cond', { $cond: [{ $gt: ['$saldo', 0] }, 'si', 'no'] }),
  E('ifNull', { $ifNull: ['$edad', 'sin'] }),
  E('switch', {
    // biome-ignore lint/suspicious/noThenProperty: así se escribe en MongoDB.
    $switch: { branches: [{ case: { $lt: ['$saldo', 0] }, then: 'neg' }], default: 'x' },
  }),
  E('switch sin default', {
    // biome-ignore lint/suspicious/noThenProperty: así se escribe en MongoDB.
    $switch: { branches: [{ case: { $lt: ['$saldo', 0] }, then: 'neg' }] },
  }),
  E('comparar tipos', { $cmp: ['$nombre', '$saldo'] }),
  E('eq int y doble', { $eq: ['$saldo', 10.0] }),
  E('fecha texto', { $dateToString: { date: '$alta', format: '%Y-%m-%d %H:%M' } }),
  E('fecha mas mes', { $dateAdd: { startDate: '$alta', unit: 'month', amount: 1 } }),
  E('fecha diferencia', {
    $dateDiff: { startDate: '$alta', endDate: new Date('2026-03-01T00:00:00Z'), unit: 'day' },
  }),
  E('partes de fecha', { $dateToParts: { date: '$alta' } }),
  E('semana', [{ $week: '$alta' }, { $isoWeek: '$alta' }, { $dayOfWeek: '$alta' }]),
  E('fecha trunca', { $dateTrunc: { date: '$alta', unit: 'month' } }),
  E('zona', { $dateToString: { date: '$alta', format: '%H', timezone: 'America/Guatemala' } }),
  E('map', { $map: { input: '$tags', as: 't', in: { $concat: ['$$t', '!'] } } }),
  E('filter', { $filter: { input: '$tags', cond: { $eq: ['$$this', 'b'] } } }),
  E('reduce', {
    $reduce: { input: [1, 2, 3], initialValue: 0, in: { $add: ['$$value', '$$this'] } },
  }),
  E('size de no arreglo', { $size: '$nombre' }),
  E('objectToArray', { $objectToArray: '$dir' }),
  E('toInt', { $toInt: '12' }),
  E('toInt malo', { $toInt: 'x' }),
  E('convert', { $convert: { input: 'x', to: 'int', onError: 'mal' } }),
  E('toString', [{ $toString: '$_id' }, { $toString: '$saldo' }, { $toString: '$precio' }]),
  E('type', [{ $type: '$saldo' }, { $type: '$precio' }, { $type: '$largo' }, { $type: '$noesta' }]),
  E('regexMatch', { $regexMatch: { input: '$nombre', regex: 'a$' } }),
  E('indexOf', { $indexOfCP: ['$nombre', 'a'] }),
  E('merge', { $mergeObjects: ['$dir', { x: 1 }] }),
  E('getField', { $getField: { field: 'zona', input: '$dir' } }),
  E('let', { $let: { vars: { d: { $multiply: ['$saldo', 2] } }, in: { $add: ['$$d', 1] } } }),
  ['paso mal escrito', [{ $mach: { saldo: 1 } }]],
  ['operador mal escrito', [{ $match: { saldo: { $gtt: 1 } } }]],
  ['acumulador mal escrito', [{ $group: { _id: null, t: { $summ: '$saldo' } } }]],
  E('expresion mal escrita', { $toUper: '$nombre' }),
  ['group sin id', [{ $group: { s: { $sum: 1 } } }]],
  ['group sin operacion', [{ $group: { _id: null, s: 1 } }]],
  ['campo sin dolar', [{ $unwind: 'tags' }]],
  ['limit cero', [{ $limit: 0 }]],
  ['paso con dos', [{ $match: {}, $limit: 1 }]],
  [
    'function',
    [
      { $sort: { _id: 1 } },
      {
        $project: {
          r: { $function: { body: 'function(x) { return x * 2; }', args: ['$saldo'], lang: 'js' } },
        },
      },
    ],
  ],
  [
    'densify',
    [
      { $match: { dir: { $exists: true } } },
      { $project: { _id: 0, saldo: 1 } },
      { $densify: { field: 'saldo', range: { step: 5, bounds: 'full' } } },
    ],
  ],
  [
    'fill',
    [
      { $project: { edad: 1 } },
      { $sort: { _id: 1 } },
      { $fill: { sortBy: { _id: 1 }, output: { edad: { method: 'locf' } } } },
    ],
  ],
];
CASOS[6] = [
  'elemMatch',
  [{ $unionWith: 'pedido' }, { $match: { items: { $elemMatch: { p: 'x', n: { $gt: 2 } } } } }],
];

const cliente = await new MongoClient(process.env.MONGO ?? '', {
  promoteLongs: false,
  promoteValues: false,
}).connect();
const base = cliente.db(`caso_${process.pid}`);
for (const [n, d] of Object.entries(DATOS)) await base.collection(n).insertMany(d);
/** Lo que vería la persona: 1 y 1.0 se leen igual. */
const visto = (x: unknown): unknown => {
  if (Array.isArray(x)) return x.map(visto);
  if (x === undefined) return undefined;
  if (typeof x !== 'object' || x === null) return typeof x === 'number' ? String(x) : x;
  if (x instanceof Date) return x.toISOString();
  if (x instanceof RegExp || '_bsontype' in x) return String(x);
  return Object.fromEntries(
    Object.entries(x)
      .map(([k, v]) => [k, visto(v)])
      .sort(),
  );
};
const cuenta: Record<string, number> = {};
for (const [nombre, pasos] of CASOS) {
  const intentar = async (f: () => unknown) => {
    try {
      return { r: JSON.stringify(visto(await f())) };
    } catch (e) {
      return { e: (e as Error).message.slice(0, 160) };
    }
  };
  const real = await intentar(() => base.collection('cliente').aggregate(pasos).toArray());
  const aqui = await intentar(() =>
    aggregate(structuredClone0(DATOS.cliente), pasos, {
      collectionResolver: (n: string) => structuredClone0(DATOS[n] ?? []),
      scriptEnabled: true,
    }),
  );
  const que =
    real.e && aqui.e
      ? 'los dos fallan'
      : real.e
        ? 'PASA Y EL REAL FALLA'
        : aqui.e
          ? 'FALLA Y EL REAL NO'
          : real.r === aqui.r
            ? 'igual'
            : 'DISTINTO';
  cuenta[que] = (cuenta[que] ?? 0) + 1;
  if (que !== 'igual')
    console.log(
      `${que}: ${nombre}\n   aquí: ${(aqui.e ?? aqui.r ?? '').slice(0, 260)}\n   real: ${(real.e ?? real.r ?? '').slice(0, 260)}`,
    );
}
function structuredClone0(x: unknown) {
  return BSON.EJSON.parse(BSON.EJSON.stringify(x, { relaxed: false }), { relaxed: true }) as Doc[];
}
console.log(CASOS.length, cuenta);
await base.dropDatabase();
await cliente.close();
