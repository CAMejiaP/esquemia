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

function revisar(tuberia: unknown): string[] {
  const m: string[] = [];
  /** ¿Puede este valor escrito tal cual ser de ese tipo? Lo que no es un literal, no se sabe. */
  const cabe = (v: unknown, tipos: string[]) => {
    const n = tipos.map((t) => t.replace(/^resolvesTo/, '').toLowerCase());
    if (typeof v === 'string' && !v.startsWith('$'))
      return !n.every(
        (t) =>
          /^(number|int|long|double|decimal|array|date|timestamp|objectid|bool)$/.test(t) &&
          t !== 'bool',
      );
    if (typeof v === 'number')
      return !n.every((t) => /^(string|array|date|timestamp|objectid)$/.test(t));
    return true;
  };
  const piezas = (op: Op, v: unknown, donde: string) => {
    const a = op.arguments ?? [];
    const uno = a.length === 1 ? (a[0] as Arg) : null;
    const t = (x: Arg) => x.type.map((y) => (typeof y === 'string' ? y : y.name));
    if (op.encode === 'object' && !esObj(v)) {
      // Los que aceptan el valor suelto en lugar del objeto.
      const pedidos = a.filter((x) => !x.optional);
      if (pedidos.length !== 1 && a.length) m.push(`${donde}: necesita un objeto`);
      return;
    }
    if (op.encode === 'object' && esObj(v)) {
      const corta = Object.keys(v).some((k) => k.startsWith('$'));
      if (corta) return;
      if (!a.some((x) => x.variadic === 'object' || x.mergeObject))
        for (const k of Object.keys(v))
          if (!a.some((x) => x.name === k)) m.push(`${donde}: no conoce ${k}`);
      for (const x of a) {
        if (!x.optional && !x.variadic && !(x.name in v)) m.push(`${donde}: falta ${x.name}`);
        else if (x.name in v && !cabe(v[x.name], t(x)))
          m.push(`${donde}: ${x.name} no puede ser ${JSON.stringify(v[x.name])}`);
      }
      return;
    }
    // Los que se escriben con lista o valor suelto también aceptan un objeto, si es otra expresión.
    if (op.encode === 'array') {
      if (esObj(v) && a.length > 1 && !Object.keys(v).some((k) => k.startsWith('$'))) {
        for (const k of Object.keys(v))
          if (!a.some((x) => x.name === k)) m.push(`${donde}: no conoce ${k}`);
        for (const x of a) if (!x.optional && !(x.name in v)) m.push(`${donde}: falta ${x.name}`);
        return;
      }
      const min = a.filter((x) => !x.optional && !x.variadic).length,
        max = a.some((x) => x.variadic) ? Infinity : a.length;
      const n = Array.isArray(v) ? v.length : 1;
      if (n < min || n > max) m.push(`${donde}: lleva ${min} valores y tiene ${n}`);
      else if (Array.isArray(v) && max !== Infinity)
        v.forEach((y, i) => {
          if (!cabe(y, t(a[i] as Arg))) m.push(`${donde}: ${JSON.stringify(y)} no sirve`);
        });
      return;
    }
    if (
      uno &&
      !uno.variadic &&
      Array.isArray(v) &&
      v.length > 1 &&
      !t(uno).some((x) => /array|any|^expression$|query|Path/i.test(x))
    )
      m.push(`${donde}: lleva un solo valor`);
    if (uno && !uno.variadic && !cabe(v, t(uno))) m.push(`${donde}: ${JSON.stringify(v)} no sirve`);
  };
  const expr = (x: unknown, ops = [EXPR]) => {
    if (Array.isArray(x)) return void x.map((y) => expr(y));
    if (!esObj(x)) return;
    const claves = Object.keys(x),
      suya = claves.find((k) => k.startsWith('$'));
    if (!suya) return void Object.values(x).map((y) => expr(y));
    if (claves.length > 1) return m.push(`${suya}: va solo en su objeto`);
    const op = ops.map((o) => o.get(suya)).find(Boolean);
    if (!op) return m.push(`no existe ${suya}`);
    piezas(op, x[suya], suya);
    if (suya !== '$literal') expr(x[suya]);
  };
  const filtro = (x: unknown) => {
    if (!esObj(x)) return;
    for (const [k, v] of Object.entries(x)) {
      if (k === '$expr') expr(v);
      else if (/^\$(and|or|nor)$/.test(k))
        Array.isArray(v) && v.length ? v.forEach(filtro) : m.push(`${k}: necesita una lista`);
      else if (k.startsWith('$')) {
        if (!FILTRO.has(k) && k !== '$options') m.push(`no existe ${k}`);
        if (/^\$(in|nin|all)$/.test(k) && !Array.isArray(v)) m.push(`${k}: necesita una lista`);
        if (/^\$(not|elemMatch)$/.test(k)) filtro(v);
      } else if (esObj(v) && Object.keys(v).some((y) => y.startsWith('$'))) {
        for (const y of Object.keys(v)) if (!y.startsWith('$')) m.push(`no existe ${y}`);
        filtro(v);
      }
    }
  };
  const vacios = (x: unknown, k: string) => {
    if (!esObj(x)) return;
    if (!Object.keys(x).length) m.push(`${k}: no puede quedar vacío`);
    for (const [c, y] of Object.entries(x)) if (!c.startsWith('$')) vacios(y, c);
  };
  const paso = (p: unknown, i: number) => {
    if (!esObj(p) || Object.keys(p).length !== 1)
      return m.push(`paso ${i + 1}: lleva un solo nombre`);
    const [k, v] = Object.entries(p)[0] as [string, unknown];
    const op = PASOS.get(k);
    if (!op) return m.push(`no existe el paso ${k}`);
    if (
      /^\$(project|addFields|set|group|match|facet|sort|setWindowFields|lookup)$/.test(k) &&
      !esObj(v)
    )
      return m.push(`${k}: necesita un objeto`);
    if (/^\$(limit|skip)$/.test(k) && !(typeof v === 'number' && v >= (k === '$limit' ? 1 : 0)))
      m.push(`${k}: necesita un número`);
    if (
      k === '$unwind' &&
      typeof (esObj(v) ? v.path : v) === 'string' &&
      !String(esObj(v) ? v.path : v).startsWith('$')
    )
      m.push('$unwind: el campo empieza con $');
    piezas(op, v, k);
    if (k === '$unwind' && typeof (esObj(v) ? v.path : v) !== 'string')
      m.push('$unwind: el campo es un texto');
    if (/^\$(project|sort)$/.test(k)) vacios(v, k);
    if (!esObj(v)) return;
    if (k === '$lookup' && 'let' in v && !esObj(v.let)) m.push('$lookup: let es un objeto');
    if (k === '$setWindowFields' && esObj(v.output))
      for (const [c, y] of Object.entries(v.output)) {
        const { window: w, ...resto } = esObj(y) ? y : {};
        const [f = ''] = Object.keys(resto);
        const op = ACUM.get(f) ?? EXPR.get(f);
        if (Object.keys(resto).length !== 1 || !op) m.push(`${c}: necesita una función de ventana`);
        else piezas(op, resto[f], f);
        if (
          w !== undefined &&
          (!esObj(w) ||
            Object.keys(w).some((x) => !/^(documents|range|unit)$/.test(x)) ||
            ['documents', 'range'].some((x) => x in w && (w[x] as unknown[])?.length !== 2))
        )
          m.push(`${c}: la ventana lleva documents o range, con dos límites`);
        expr(resto[f]);
      }
    if (k === '$match') filtro(v);
    else if (k === '$facet') Object.values(v).forEach(todos);
    else if (k === '$group')
      for (const [c, y] of Object.entries(v)) {
        if (c === '_id') expr(y);
        else if (!esObj(y) || Object.keys(y).length !== 1 || !ACUM.has(Object.keys(y)[0] as string))
          m.push(`$group: ${c} necesita un acumulador`);
        else expr(y, [ACUM]);
      }
    else if (/^\$(project|addFields|set|replaceRoot|replaceWith|sortByCount)$/.test(k))
      expr(k === '$replaceRoot' ? v.newRoot : v, [EXPR, FILTRO]);
    else if (k === '$sort')
      for (const y of Object.values(v))
        if (y !== 1 && y !== -1 && !(esObj(y) && '$meta' in y)) m.push('$sort: 1 o -1');
    if (Array.isArray(v.pipeline)) todos(v.pipeline);
  };
  const todos = (x: unknown) => {
    Array.isArray(x) ? x.forEach(paso) : m.push('necesita una lista de pasos');
  };
  todos(tuberia);
  return m;
}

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
