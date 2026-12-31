import { parecido } from '../codigo/palabras.ts';
import { tr } from '../idioma.ts';
import { Codigo, type Valor } from '../mongo.ts';
import { leerConLugares } from '../tuberia.ts';
import type { Tramo } from './modelo.ts';
import { ACUMULADORES, EXPRESIONES, FILTROS, PASOS } from './operadores-mongo.ts';

/** Los pasos y operadores que MongoDB no aceptaría, con lo que cada uno recibe. */

export interface FalloMongo extends Tramo {
  que: string;
  como: string;
  /** Con qué cambiar lo que está ahí. */
  cambio?: string;
}

interface Dato {
  nombre: string;
  tipos: string[];
  opcional: boolean;
  varios: boolean;
  junto: boolean;
}
interface Operador {
  nombre: string;
  /** `object` lleva sus datos con nombre, `array` una lista y `single` un valor. */
  forma: string;
  datos: Dato[];
}

const leerDatos = (nombres: string): Dato[] =>
  nombres
    .split(' ')
    .map((nombre) => ({ nombre, tipos: [], opcional: true, varios: false, junto: false }));

const leer = (texto: string): ReadonlyMap<string, Operador> =>
  new Map(
    texto
      .trim()
      .split('\n')
      .map((linea) => {
        const [nombre = '', forma = '', ...datos] = linea.split(' ');
        return [
          nombre,
          {
            nombre,
            forma,
            datos: datos.map((x) => {
              const [, suyo = '', marcas = '', tipos = ''] = /^(\w+)([?*+]*):(.*)$/.exec(x) ?? [];
              return {
                nombre: suyo,
                tipos: tipos.split('|'),
                opcional: marcas.includes('?'),
                varios: marcas.includes('*'),
                junto: marcas.includes('+'),
              };
            }),
          },
        ];
      }),
  );
const [PASO, EXPRESION, ACUMULADOR, FILTRO] = [PASOS, EXPRESIONES, ACUMULADORES, FILTROS].map(
  leer,
) as [
  ReturnType<typeof leer>,
  ReturnType<typeof leer>,
  ReturnType<typeof leer>,
  ReturnType<typeof leer>,
];

type Objeto = { [clave: string]: Valor };
const esObjeto = (x: unknown): x is Objeto =>
  typeof x === 'object' && x !== null && !Array.isArray(x) && !(x instanceof Codigo);
const esNumero = (x: Valor | undefined) =>
  typeof x === 'number' || (x instanceof Codigo && /^(-?[\d.]|Number|Double)/.test(x.texto));
const valorDe = (x: Valor | undefined) =>
  typeof x === 'number'
    ? x
    : x instanceof Codigo
      ? Number(/-?[\d.]+(?:e[+-]?\d+)?/i.exec(x.texto)?.[0] ?? Number.NaN)
      : Number.NaN;
const escrito = (x: Valor) =>
  typeof x === 'string' ? `"${x}"` : x instanceof Codigo ? x.texto : String(x);
/** En $group van con un valor. En otros pasos admiten una lista. */
const UNO_SOLO = /^\$(sum|avg|min|max|stdDevPop|stdDevSamp)$/;
const DEL_SISTEMA =
  'ROOT CURRENT NOW CLUSTER_TIME REMOVE DESCEND PRUNE KEEP SEARCH_META USER_ROLES'.split(' ');
const conOperador = (x: Objeto) => Object.keys(x).some((k) => k.startsWith('$'));

/** Revisa los pasos de una vista. Lanza si no se pueden leer. */
export function revisarTuberia(texto: string): FalloMongo[] {
  const { valor: tuberia, lugares } = leerConLugares(texto);
  const fallos: FalloMongo[] = [];
  const NADA: Tramo = { desde: 0, hasta: 1 };
  const en = (x: Valor | undefined, clave: string | number, si: Tramo = NADA): Tramo =>
    (typeof x === 'object' && lugares.get(x)?.get(String(clave))) || si;
  const decir = (donde: Tramo, que: string, como: string, cambio?: string) => {
    fallos.push({ desde: donde.desde, hasta: donde.hasta, que, como, ...(cambio && { cambio }) });
  };

  const noExiste = (nombre: string, donde: Tramo, hay: Iterable<string>, paso = false) => {
    const otro = parecido(nombre, hay);
    decir(
      donde,
      paso
        ? tr('MongoDB no tiene el paso {palabra}', { palabra: nombre })
        : tr('MongoDB no tiene el operador {palabra}', { palabra: nombre }),
      otro
        ? tr('¿Era {otro}?', { otro })
        : tr('Revisa cómo está escrito. Al escribir $ aparecen los que hay.'),
      otro ?? undefined,
    );
  };
  const pideObjeto = (nombre: string, donde: Tramo, op?: Operador) =>
    decir(
      donde,
      tr('{palabra} lleva sus datos entre llaves', { palabra: nombre }),
      op?.datos.length
        ? tr('Recibe estos: {datos}.', { datos: op.datos.map((x) => x.nombre).join(', ') })
        : tr('Se escribe {palabra}: { … }.', { palabra: nombre }),
    );
  const pideLista = (nombre: string, donde: Tramo) =>
    decir(
      donde,
      tr('{palabra} lleva una lista', { palabra: nombre }),
      tr('Va entre corchetes: {palabra}: [ … ].', { palabra: nombre }),
    );
  const pideNumero = (nombre: string, donde: Tramo) =>
    decir(
      donde,
      tr('{palabra} lleva un número', { palabra: nombre }),
      tr('Se escribe sin comillas, como {palabra}: 10.', { palabra: nombre }),
    );
  const otroTipo = (nombre: string, x: Valor, donde: Tramo) =>
    decir(
      donde,
      tr('{palabra} no puede recibir {valor}', { palabra: nombre, valor: escrito(x) }),
      typeof x === 'string'
        ? tr('Si es un campo, empieza con $, como "$precio". Si es un número, va sin comillas.')
        : tr('Mira qué recibe: aquí esperaba un valor de otro tipo.'),
    );
  const desconocido = (nombre: string, clave: string, donde: Tramo, op: Operador) => {
    const hay = op.datos.map((x) => x.nombre);
    const otro = parecido(clave, hay);
    decir(
      donde,
      tr('{palabra} no recibe {dato}', { palabra: nombre, dato: clave }),
      otro ? tr('¿Era {otro}?', { otro }) : tr('Recibe estos: {datos}.', { datos: hay.join(', ') }),
      otro ?? undefined,
    );
  };
  const falta = (nombre: string, dato: string, donde: Tramo) =>
    decir(
      donde,
      tr('A {palabra} le falta {dato}', { palabra: nombre, dato }),
      tr('Agrégalo entre sus llaves: ese dato es obligatorio.'),
    );

  /** Los que toman cualquier valor y pasan por alto el que no les sirve. */
  const TOLERANTES = /^\$(sum|avg|min|max|stdDev\w+|covariance\w+|to(Upper|Lower|String)|concat)$/;

  /** Los datos que no son un cálculo: solo admiten un objeto, o sí y no. */
  const estricto = (v: Valor, tipos: readonly string[]) =>
    (tipos.every((t) => /^(object|sortBy|range)$/.test(t)) && !esObjeto(v)) ||
    (tipos.every((t) => t === 'bool') && typeof v === 'string');

  /** Si un valor escrito tal cual puede ser de ese tipo. De un campo o un cálculo no se sabe. */
  function cabe(v: Valor | undefined, tipos: readonly string[]): boolean {
    const suyos = tipos.map((t) => t.replace(/^resolvesTo/, '').toLowerCase());
    if (typeof v === 'string' && !v.startsWith('$')) {
      return !suyos.every((t) =>
        /^(number|int|long|double|decimal|array|date|timestamp|objectid)$/.test(t),
      );
    }
    if (esNumero(v)) return !suyos.every((t) => /^(string|array|date|timestamp|objectid)$/.test(t));
    return true;
  }

  const cuantos = (nombre: string, donde: Tramo, n: number, hay: number, oMas = false) =>
    decir(
      donde,
      tr('{palabra} no lleva esa cantidad de valores', { palabra: nombre }),
      oMas
        ? tr('Lleva {n} o más, y aquí hay {hay}.', { n, hay })
        : tr('Lleva {n}, y aquí hay {hay}.', { n, hay }),
    );

  /** Lo que recibe un operador: sus datos, cuántos son y de qué tipo. */
  function datos(op: Operador, v: Valor | undefined, donde: Tramo): void {
    const { nombre, forma, datos: pide } = op;
    if (v === undefined || (TOLERANTES.test(nombre) && !esObjeto(v) && !Array.isArray(v))) return;
    if (forma === 'object') {
      if (nombre === '$cond' && Array.isArray(v)) {
        if (v.length !== 3) cuantos(nombre, donde, 3, v.length);
        return;
      }
      if (!esObjeto(v)) {
        // Algunos admiten el valor suelto en lugar de su objeto.
        if (pide.length && pide.filter((x) => !x.opcional).length !== 1) {
          pideObjeto(nombre, donde, op);
        }
        return;
      }
      if (conOperador(v)) return;
      if (!pide.some((x) => x.varios || x.junto)) {
        for (const k of Object.keys(v)) {
          if (!pide.some((x) => x.nombre === k)) desconocido(nombre, k, en(v, k, donde), op);
        }
      }
      for (const x of pide) {
        const dado = v[x.nombre];
        if (dado === undefined) {
          if (!x.opcional && !x.varios) falta(nombre, x.nombre, donde);
        } else if (!cabe(dado, x.tipos) || estricto(dado, x.tipos))
          otroTipo(`${nombre}.${x.nombre}`, dado, en(v, x.nombre));
      }
      return;
    }
    if (forma === 'array') {
      if (esObjeto(v) && pide.length > 1 && !conOperador(v)) {
        for (const k of Object.keys(v)) {
          if (!pide.some((x) => x.nombre === k)) desconocido(nombre, k, en(v, k, donde), op);
        }
        for (const x of pide) {
          if (!x.opcional && !(x.nombre in v)) falta(nombre, x.nombre, donde);
        }
        return;
      }
      const minimo = pide.filter((x) => !x.opcional && !x.varios).length;
      const maximo = pide.some((x) => x.varios) ? Number.POSITIVE_INFINITY : pide.length;
      const n = Array.isArray(v) ? v.length : 1;
      if (n < minimo || n > maximo) {
        cuantos(nombre, donde, minimo, n, minimo !== maximo);
      } else if (Array.isArray(v) && maximo !== Number.POSITIVE_INFINITY) {
        v.forEach((x, i) => {
          if (!cabe(x, pide[i]?.tipos ?? [])) otroTipo(nombre, x, en(v, i, donde));
        });
      }
      return;
    }
    const [unico] = pide;
    if (!unico || pide.length > 1 || unico.varios) return;
    const admiteLista = unico.tipos.some((t) => /array|any|^expression$|query|path/i.test(t));
    if (Array.isArray(v) && v.length > 1 && !admiteLista) {
      cuantos(nombre, donde, 1, v.length);
    } else if (!cabe(v, unico.tipos)) otroTipo(nombre, v, donde);
  }

  const solo = (nombre: string, donde: Tramo) =>
    decir(
      donde,
      tr('{palabra} va solo en sus llaves', { palabra: nombre }),
      tr('Pon lo demás afuera, o en otro objeto.'),
    );

  /** Las variables que se pueden usar en este punto, sin su `$$`. */
  let variables: ReadonlySet<string> = new Set(DEL_SISTEMA);
  function conVariables(nuevas: Iterable<string>, hacer: () => void): void {
    const antes = variables;
    variables = new Set([...antes, ...nuevas]);
    hacer();
    variables = antes;
  }
  const nombreDe = (x: Valor | undefined, si: string) => (typeof x === 'string' ? x : si);
  /** Los cálculos que ponen nombre a cada elemento, y qué dato lo usa. */
  function propias(nombre: string, v: Objeto): [dentro: string, nuevas: string[]] | null {
    const uno = [nombreDe(v.as, 'this'), 'IDX', nombreDe(v.arrayIndexAs, 'IDX')];
    if (nombre === '$let' && esObjeto(v.vars)) return ['in', Object.keys(v.vars)];
    if (nombre === '$map') return ['in', uno];
    if (nombre === '$filter') return ['cond', uno];
    if (nombre === '$reduce') return ['in', [...uno, nombreDe(v.valueAs, 'value')]];
    return null;
  }

  function expresion(x: Valor | undefined, donde: Tramo, hay = [EXPRESION]): void {
    if (typeof x === 'string' && x.startsWith('$$')) {
      const nombre = x.slice(2).split('.')[0] ?? '';
      if (variables.has(nombre)) return;
      const otra = parecido(nombre, variables);
      decir(
        donde,
        tr('No hay una variable {palabra}', { palabra: `$$${nombre}` }),
        otra
          ? tr('¿Era {otro}?', { otro: `$$${otra}` })
          : tr('Un campo lleva un solo $. Con dos, es una variable de $let, $map, $filter o let.'),
      );
      return;
    }
    if (Array.isArray(x)) {
      for (const [i, y] of x.entries()) expresion(y, en(x, i, donde));
      return;
    }
    if (!esObjeto(x)) return;
    const claves = Object.keys(x);
    const suya = claves.find((k) => k.startsWith('$'));
    if (suya === undefined) {
      for (const k of claves) expresion(x[k], en(x, k, donde));
      return;
    }
    const aqui = en(x, suya, donde);
    if (claves.length > 1) {
      solo(suya, aqui);
      return;
    }
    const op = hay.map((o) => o.get(suya)).find(Boolean);
    if (!op) {
      noExiste(
        suya,
        aqui,
        hay.flatMap((o) => [...o.keys()]),
      );
      return;
    }
    datos(op, x[suya], aqui);
    const v = x[suya];
    const nuevas = esObjeto(v) ? propias(suya, v) : null;
    if (esObjeto(v) && nuevas) {
      for (const [k, y] of Object.entries(v)) {
        conVariables(k === nuevas[0] ? nuevas[1] : [], () => expresion(y, en(v, k, aqui)));
      }
    } else if (suya !== '$literal') expresion(v, aqui);
  }

  function filtro(x: Valor | undefined, donde: Tramo): void {
    if (!esObjeto(x)) return;
    for (const [k, v] of Object.entries(x)) {
      const aqui = en(x, k, donde);
      if (k === '$expr') expresion(v, aqui);
      else if (/^\$(and|or|nor)$/.test(k)) {
        if (!Array.isArray(v) || !v.length) pideLista(k, aqui);
        else for (const [i, y] of v.entries()) filtro(y, en(v, i, aqui));
      } else if (k.startsWith('$')) {
        if (!FILTRO.has(k) && k !== '$options') noExiste(k, aqui, FILTRO.keys());
        if (/^\$(in|nin|all)$/.test(k) && !Array.isArray(v)) pideLista(k, aqui);
        if (k === '$not') vacios(v, k, aqui);
        if (/^\$(not|elemMatch)$/.test(k)) filtro(v, aqui);
      } else if (esObjeto(v) && conOperador(v)) {
        for (const y of Object.keys(v)) {
          if (!y.startsWith('$')) noExiste(y, en(v, y, aqui), FILTRO.keys());
        }
        filtro(v, aqui);
      }
    }
  }

  function vacios(x: Valor | undefined, nombre: string, donde: Tramo): void {
    if (!esObjeto(x)) return;
    if (!Object.keys(x).length) {
      decir(
        donde,
        tr('{palabra} no puede quedar vacío', { palabra: nombre }),
        tr('Agrega adentro al menos un campo.'),
      );
    }
    for (const [k, y] of Object.entries(x)) {
      if (!k.startsWith('$')) vacios(y, k, en(x, k, donde));
    }
  }

  const sinAcumular = (campo: string, donde: Tramo) =>
    decir(
      donde,
      tr('{palabra} necesita una operación que junte valores', { palabra: campo }),
      tr('Escríbelo como total: { $sum: "$precio" }. Solo _id va sin operación.'),
    );

  function ventana(campo: string, y: Valor, donde: Tramo): void {
    const { window: w, ...resto } = esObjeto(y) ? y : ({} as Objeto);
    const [f = ''] = Object.keys(resto);
    const op = ACUMULADOR.get(f) ?? EXPRESION.get(f);
    if (Object.keys(resto).length !== 1 || !op) sinAcumular(campo, donde);
    else {
      datos(op, resto[f], en(y, f, donde));
      expresion(resto[f], en(y, f, donde));
    }
    if (w === undefined) return;
    const opcion = esObjeto(w) && Object.keys(w).find((k) => !/^(documents|range|unit)$/.test(k));
    if (esObjeto(w) && opcion) {
      const op = { nombre: 'window', forma: '', datos: leerDatos('documents range unit') };
      desconocido('window', opcion, en(w, opcion, donde), op);
      return;
    }
    const limites = esObjeto(w) ? [w.documents, w.range].filter((x) => x !== undefined) : [];
    if (!esObjeto(w) || limites.some((x) => !Array.isArray(x) || x.length !== 2)) {
      decir(
        en(y, 'window', donde),
        tr('La ventana no está completa'),
        tr('Lleva dos límites: window: { documents: ["unbounded", "current"] }.'),
      );
    }
  }

  function orden(x: Valor | undefined, donde: Tramo): void {
    if (!esObjeto(x)) return;
    for (const [c, y] of Object.entries(x)) {
      if (Math.abs(valorDe(y)) === 1 || (esObjeto(y) && '$meta' in y)) continue;
      decir(
        en(x, c, donde),
        tr('El orden de {campo} es 1 o -1', { campo: c }),
        tr('1 es de menor a mayor, y -1 de mayor a menor.'),
      );
    }
  }

  /** `$project` deja o quita campos, no las dos cosas. Solo `_id` va aparte. */
  function mezcla(x: Objeto, donde: Tramo): void {
    const quita = (y: Valor) => y === false || (esNumero(y) && valorDe(y) === 0);
    const deja = (y: Valor) => y === true || (esNumero(y) && valorDe(y) !== 0);
    const suyos = Object.entries(x).filter(([c]) => c !== '_id');
    const fuera = suyos.find(([, y]) => quita(y));
    if (!fuera || !suyos.some(([, y]) => deja(y) || typeof y === 'string')) return;
    decir(
      en(x, fuera[0], donde),
      tr('$project no puede dejar unos campos y quitar otros'),
      tr(
        'Deja solo los que quieres con 1, o quita los que sobran con 0. Solo _id se puede mezclar.',
      ),
    );
  }

  function paso(p: Valor, donde: Tramo): void {
    const [entrada] = esObjeto(p) ? Object.entries(p) : [];
    if (!esObjeto(p) || !entrada || Object.keys(p).length !== 1) {
      decir(
        donde,
        tr('Cada paso lleva una sola operación, como { $match: { … } }'),
        tr('Separa los pasos: cada uno va en sus propias llaves.'),
      );
      return;
    }
    const [k, v] = entrada;
    const aqui = en(p, k, donde);
    const op = PASO.get(k);
    if (!op) {
      noExiste(k, aqui, PASO.keys(), true);
      return;
    }
    if (
      /^\$(project|addFields|set|group|match|facet|sort|setWindowFields|lookup)$/.test(k) &&
      !esObjeto(v)
    ) {
      pideObjeto(k, aqui, k === '$lookup' ? op : undefined);
      return;
    }
    if (/^\$(limit|skip)$/.test(k)) {
      if (!esNumero(v) || valorDe(v) < (k === '$limit' ? 1 : 0)) pideNumero(k, aqui);
      return;
    }
    if (k === '$unwind') {
      const campo = esObjeto(v) ? v.path : v;
      if (typeof campo !== 'string' || !campo.startsWith('$')) {
        decir(
          aqui,
          tr('$unwind lleva el nombre de una lista, con $ al principio'),
          tr('Se escribe $unwind: "$productos".'),
        );
        return;
      }
    }
    datos(op, v, aqui);
    if (/^\$(project|sort)$/.test(k)) vacios(v, k, aqui);
    if (!esObjeto(v)) return;
    if (k === '$lookup') {
      if (v.let !== undefined && !esObjeto(v.let)) pideObjeto('let', en(v, 'let', aqui));
      if (v.pipeline === undefined || v.localField !== undefined || v.foreignField !== undefined) {
        for (const x of ['localField', 'foreignField']) if (v[x] === undefined) falta(k, x, aqui);
      }
    }
    if (k === '$project') mezcla(v, aqui);
    if (k === '$setWindowFields') orden(v.sortBy, en(v, 'sortBy', aqui));
    if (k === '$setWindowFields' && esObjeto(v.output)) {
      for (const [c, y] of Object.entries(v.output)) ventana(c, y, en(v.output, c, aqui));
    }
    if (k === '$match') filtro(v, aqui);
    else if (k === '$facet') for (const [c, y] of Object.entries(v)) todos(y, c, en(v, c, aqui));
    else if (k === '$group') {
      for (const [c, y] of Object.entries(v)) {
        const suyo = en(v, c, aqui);
        if (c === '_id') {
          expresion(y, suyo);
          continue;
        }
        const [f, ...mas] = esObjeto(y) ? Object.keys(y) : [];
        if (f === undefined || mas.length || !f.startsWith('$')) sinAcumular(c, suyo);
        else if (!ACUMULADOR.has(f)) {
          if (EXPRESION.has(f)) sinAcumular(c, suyo);
          else noExiste(f, en(y, f, suyo), ACUMULADOR.keys());
        } else if (esObjeto(y) && Array.isArray(y[f]) && UNO_SOLO.test(f)) {
          cuantos(f, en(y, f, suyo), 1, (y[f] as Valor[]).length);
        } else expresion(y, suyo, [ACUMULADOR]);
      }
    } else if (/^\$(project|addFields|set|replaceWith|sortByCount)$/.test(k)) {
      expresion(v, aqui, [EXPRESION, FILTRO]);
    } else if (k === '$replaceRoot') expresion(v.newRoot, aqui, [EXPRESION, FILTRO]);
    else if (k === '$sort') orden(v, aqui);
    if (v.pipeline !== undefined) {
      const suyas = esObjeto(v.let) ? Object.keys(v.let) : [];
      if (esObjeto(v.let)) expresion(v.let, aqui);
      conVariables(suyas, () => todos(v.pipeline as Valor, 'pipeline', en(v, 'pipeline', aqui)));
    }
  }
  function todos(x: Valor, nombre: string, donde: Tramo): void {
    if (!Array.isArray(x)) pideLista(nombre, donde);
    else for (const [i, y] of x.entries()) paso(y, en(x, i, donde));
  }
  todos(tuberia, 'pipeline', NADA);
  return fallos.sort((a, b) => a.desde - b.desde);
}
