// MONGO=mongodb://… MQL=<carpeta definitions> node revisar-mongo.ts <cuántas> <semilla>
// Revisa tuberías solo con la descripción oficial de operadores (mongodb/mql-specifications, Apache-2.0),
// y compara con MongoDB: primero sus propios ejemplos, y después esos ejemplos rotos al azar.
import { readdirSync, readFileSync } from 'node:fs';
import { MongoClient } from 'mongodb';

const { parse } = await import(
  process.env.YAML ?? '/tmp/lab/ya/node_modules/yaml/dist/index.js'
).then((m) => m.default ?? m);
const MQL = process.env.MQL ?? '';
interface Arg {
  name: string;
  type: (string | { name: string })[];
  optional?: boolean;
  variadic?: string;
  variadicMin?: number;
  mergeObject?: boolean;
}
interface Op {
  name: string;
  type: string[];
  encode: string;
  arguments?: Arg[];
  tests?: { name: string; pipeline?: Doc[] }[];
}
type Doc = Record<string, unknown>;
const leer = (d: string) =>
  new Map<string, Op>(
    readdirSync(`${MQL}/${d}`).map((f) => {
      const o = parse(readFileSync(`${MQL}/${d}/${f}`, 'utf8'));
      return [o.name, o];
    }),
  );
const PASOS = leer('stage'),
  EXPR = leer('expression'),
  ACUM = leer('accumulator'),
  FILTRO = leer('query');
const esObj = (x: unknown): x is Doc =>
  typeof x === 'object' &&
  x !== null &&
  !Array.isArray(x) &&
  Object.getPrototypeOf(x) === Object.prototype;

const { revisarTuberia } = await import('../../paquetes/nucleo/src/revisar/mongo.ts');
const revisar = (p: unknown): string[] =>
  revisarTuberia(JSON.stringify(p, null, 1)).map((x) => `${x.que} [${JSON.stringify(p, null, 1).slice(x.desde, x.hasta)}]`);

const [cuantas = '600', semilla = '1'] = process.argv.slice(2);
let a = Number(semilla) * 7919;
const azar = (n: number) => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
};
/** Rompe un sitio: una letra menos, un dato menos, un dato de más, o un valor de otro tipo. */
function romper(p: Doc[]): { como: string; p: Doc[] } {
  const q = structuredClone(p),
    sitios: [Doc, string][] = [];
  const ir = (x: unknown) => {
    if (Array.isArray(x)) x.forEach(ir);
    else if (esObj(x))
      for (const k of Object.keys(x)) {
        sitios.push([x, k]);
        ir(x[k]);
      }
  };
  ir(q);
  const [o, k] = sitios[azar(sitios.length)] as [Doc, string],
    v = o[k];
  switch (azar(4)) {
    case 0: {
      const i = 1 + azar(Math.max(1, k.length - 1));
      const n = k.slice(0, i) + k.slice(i + 1);
      const e = Object.entries(o);
      for (const [c] of e) delete o[c];
      for (const [c, y] of e) o[c === k ? n : c] = y;
      return { como: `letra ${k}`, p: q };
    }
    case 1:
      delete o[k];
      return { como: `quitar ${k}`, p: q };
    // biome-ignore lint/suspicious/noFallthroughSwitchClause: un valor suelto cambia de tipo, como abajo.
    case 2:
      if (Array.isArray(v)) {
        v.length ? v.pop() : v.push(1);
        return { como: `lista de ${k}`, p: q };
      }
      if (esObj(v)) {
        v.sobra = 1;
        return { como: `de más en ${k}`, p: q };
      } // falls through
    default:
      o[k] = typeof v === 'number' ? 'texto' : typeof v === 'string' ? 7 : 'texto';
      return { como: `otro tipo en ${k}`, p: q };
  }
}
const cliente = await new MongoClient(process.env.MONGO ?? '').connect();
const base = cliente.db('revisar');
await base.dropDatabase();
await base.collection('c').insertOne({ a: 1 });
const FUERA =
  /"\$(out|merge|search|searchMeta|vectorSearch|rankFusion|scoreFusion|score|changeStream\w*|collStats|currentOp|indexStats|list\w+|planCacheStats|shardedDataDistribution|documents|geoNear|function|accumulator|querySettings|queryStats|text|where|near\w*|meta|jsonSchema|score\w*|encStr\w*)"/;
const real = async (p: Doc[]) => {
  try {
    await base.collection('c').aggregate(p).toArray();
    return null;
  } catch (e) {
    return (e as Error).message;
  }
};
const ejemplos = [PASOS, EXPR, ACUM, FILTRO]
  .flatMap((x) => [...x.values()])
  .flatMap((o) =>
    (o.tests ?? [])
      .filter((t) => t.pipeline && !FUERA.test(JSON.stringify(t.pipeline)))
      .map((t) => ({ n: `${o.name} ${t.name}`, p: t.pipeline as Doc[] })),
  );
let falsas = 0,
  buenos = 0;
const sirven: typeof ejemplos = [];
for (const e of ejemplos) {
  const r = await real(e.p);
  if (r) continue;
  buenos++;
  sirven.push(e);
  const m = revisar(e.p);
  if (m.length) {
    falsas++;
    console.log('FALSA', e.n, m[0]);
  }
}
console.log(
  'ejemplos',
  ejemplos.length,
  '| MongoDB los acepta',
  buenos,
  '| falsas alarmas',
  falsas,
);
const n = { malos: 0, vistos: 0, buenos: 0, falsas: 0 };
for (let i = 0; i < Number(cuantas); i++) {
  const e = sirven[azar(sirven.length)] as (typeof ejemplos)[0],
    { como, p } = romper(e.p),
    r = await real(p),
    m = revisar(p);
  if (r) {
    n.malos++;
    if (m.length) n.vistos++;
    else if (process.env.VER) console.log('SIN VER', como, '|', r.slice(0, 130));
  } else {
    n.buenos++;
    if (m.length) {
      n.falsas++;
      console.log('FALSA', e.n, como, m[0]);
    }
  }
}
console.log(n);
await cliente.close();
