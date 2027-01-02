import type { ContenidoDiagrama, Objeto } from '../diagrama.ts';
import { ErrorLectura, type Pieza } from '../importar/lexico.ts';
import type { Motor } from '../motor.ts';
import { cabeceraDe, partesDe, sqlDe, vistaMongo } from '../objetos.ts';
import type { MotorSql } from '../tipos.ts';

/**
 * Si dos objetos dicen lo mismo aunque no estén escritos igual. La base reescribe lo que guarda:
 * MySQL y PostgreSQL agregan paréntesis, la tabla de cada campo y conversiones. Si se duda, son
 * distintos: lo peor que pasa entonces es que el script lo vuelva a crear igual.
 */

type Ficha = {
  clase: 'nombre' | 'texto' | 'otro';
  partes: string[];
  /** Iba entre comillas: es un nombre aunque se escriba como una palabra de SQL. */
  citado?: boolean;
};

const CRUDAS = new Set(['MATERIALIZED', 'RECURSIVE', 'CONSTRAINT', 'TEMP', 'TEMPORARY']);
/** Palabras que pueden ir antes de un paréntesis sin que sea la llamada a una función. */
const NO_FUNCION = new Set(
  'on and or not in where when then else select from join by having as case values using exists any all union over is like between if elsif return set limit offset distinct with into check'.split(
    ' ',
  ),
);
/** Otras formas de decir lo mismo. */
const IGUALES: Record<string, string> = {
  integer: 'int',
  int4: 'int',
  int8: 'bigint',
  int2: 'smallint',
  boolean: 'bool',
  decimal: 'numeric',
  float8: 'double',
};
const SOBRAN = new Set(['as', 'inner', 'outer', 'asc']);
/** Lo que PostgreSQL supone de una función si no se dice. */
const DE_SIEMPRE = new Set([
  'volatile',
  'called on null input',
  'security invoker',
  'parallel unsafe',
  'not leakproof',
]);
const ENTEROS = /^(tiny|small|medium|big)?int$/;
const CLAUSULA =
  /^(returns|language|immutable|stable|volatile|strict|called|security|cost|rows|parallel|set|window|leakproof|support|transform)$/;

const PRIORIDAD: Record<string, number> = { or: 1, xor: 2, and: 3, not: 4 };
const COMPARAN = new Set(['=', '<', '>', 'is', 'like', 'ilike', 'in', 'between', 'regexp', '~']);

const otra = (valor: string): Ficha => ({ clase: 'otro', partes: [valor] });
const es = (f: Ficha | undefined, valor: string) =>
  f?.clase !== 'texto' && !f?.citado && f?.partes.join('.') === valor;
const suelto = (f: Ficha | undefined) =>
  f?.clase === 'nombre' && f.partes.length === 1 ? (f.partes[0] ?? '') : '';
/** Una palabra que no iba entre comillas. */
const suelta = (f: Ficha | undefined) => (f?.citado ? '' : suelto(f));

/** Junta `esquema.tabla.campo` en una sola ficha. */
function fichas(motor: MotorSql, piezas: Pieza[]): Ficha[] {
  const escribir = (p: Pieza) =>
    motor === 'postgresql'
      ? p.valor
      : // En Oracle, "Total" entre comillas no es lo mismo que TOTAL.
        motor === 'oracle' && p.clase === 'nombre' && p.valor !== p.valor.toUpperCase()
        ? `"${p.valor}"`
        : p.valor.toLowerCase();
  const lista: Ficha[] = [];
  for (let i = 0; i < piezas.length; i++) {
    const p = piezas[i] as Pieza;
    if (p.clase === 'texto') {
      lista.push({ clase: 'texto', partes: [p.valor] });
      continue;
    }
    if (p.clase === 'numero' || p.clase === 'signo') {
      if (p.valor !== ';') lista.push(otra(p.valor));
      continue;
    }
    const partes = [escribir(p)];
    while (piezas[i + 1]?.valor === '.' && piezas[i + 1]?.clase === 'signo' && piezas[i + 2]) {
      partes.push(escribir(piezas[i + 2] as Pieza));
      i += 2;
    }
    if (partes.length === 1) partes[0] = IGUALES[partes[0] ?? ''] ?? partes[0] ?? '';
    lista.push({ clase: 'nombre', partes, ...(p.clase === 'nombre' && { citado: true }) });
  }
  return lista;
}

/** Busca el paréntesis que cierra el que está en `i`. */
function cierre(lista: Ficha[], i: number): number {
  let nivel = 0;
  for (let j = i; j < lista.length; j++) {
    if (es(lista[j], '(')) nivel++;
    else if (es(lista[j], ')') && --nivel === 0) return j;
  }
  return lista.length - 1;
}

function prioridad(f: Ficha | undefined): number {
  if (!f || f.clase === 'texto' || f.citado) return 0;
  const valor = f.partes.join('.');
  if (Object.hasOwn(PRIORIDAD, valor)) return PRIORIDAD[valor] ?? 0;
  if (COMPARAN.has(valor)) return 5;
  if (/^[|&^#]$/.test(valor)) return 6;
  if (/^[+-]$/.test(valor)) return 7;
  return /^([*/%]|div|mod)$/.test(valor) ? 8 : 0;
}

/** Lo que hay directamente entre un paréntesis y el que lo cierra. */
interface Grupo {
  abre: number;
  /** La prioridad más baja de sus operadores. */
  minima: number;
  entre: boolean;
  /** Es una lista o una consulta. */
  aparte: boolean;
}

/** Quita los paréntesis que no cambian lo que dice la expresión. De una pasada: pueden ser miles. */
function sinParentesis(lista: Ficha[]): Ficha[] {
  const quitar = new Set<number>();
  const abiertos: Grupo[] = [];
  lista.forEach((f, i) => {
    if (es(f, '(')) {
      abiertos.push({ abre: i, minima: 9, entre: false, aparte: false });
      return;
    }
    if (es(f, ')')) {
      const grupo = abiertos.pop();
      if (grupo && sobran(lista, grupo, i)) quitar.add(grupo.abre).add(i);
      return;
    }
    const grupo = abiertos.at(-1);
    if (!grupo) return;
    if (es(f, ',') || /^(select|with)$/.test(suelta(f))) grupo.aparte = true;
    const suya = es(f, 'and') && grupo.entre ? 5 : prioridad(f);
    if (es(f, 'between')) grupo.entre = true;
    else if (es(f, 'and')) grupo.entre = false;
    if (suya) grupo.minima = Math.min(grupo.minima, suya);
  });
  return lista.filter((_, i) => !quitar.has(i));
}

function sobran(lista: Ficha[], { abre, minima, aparte }: Grupo, cierra: number): boolean {
  const antes = lista[abre - 1];
  const nombre = suelta(antes) || (antes?.clase === 'nombre' ? 'x' : '');
  if (nombre && !NO_FUNCION.has(nombre) && !prioridad(antes)) return false;
  if (/^(in|join|values|over|using|any|all)$/.test(nombre) || aparte) return false;
  const [izquierda, derecha] = [prioridad(antes), prioridad(lista[cierra + 1])];
  // `(a AND b) AND c` y `a AND (b AND c)` dicen lo mismo; `a - (b - c)`, no.
  const encadena = minima === izquierda && (minima === 1 || minima === 3);
  return (minima > izquierda || encadena) && minima >= derecha;
}

/** Las conversiones de PostgreSQL: `'x'::text`, `a::character varying(20)`. */
function sinConversiones(lista: Ficha[]): Ficha[] {
  const queda: Ficha[] = [];
  for (let i = 0; i < lista.length; i++) {
    if (!es(lista[i], ':') || !es(lista[i + 1], ':')) {
      queda.push(lista[i] as Ficha);
      continue;
    }
    i += 2;
    const tipo = suelta(lista[i]);
    // Un número negativo se guarda como `'-1'::integer`.
    const antes = queda.at(-1);
    const [, signo, numero] =
      (antes?.clase === 'texto' && /^(-?)(\d+(?:\.\d+)?)$/.exec(antes.partes[0] ?? '')) || [];
    if (numero && /^(int|bigint|smallint|numeric|double|real)$/.test(tipo)) {
      queda.splice(-1, 1, ...(signo ? [otra('-')] : []), otra(numero));
    }
    if (/^(character|bit)$/.test(tipo) && es(lista[i + 1], 'varying')) i++;
    if (tipo === 'double' && es(lista[i + 1], 'precision')) i++;
    if (es(lista[i + 1], '(')) i = cierre(lista, i + 1);
    if (/^time/.test(tipo) && /^with(out)?$/.test(suelta(lista[i + 1]))) i += 3;
    while (es(lista[i + 1], '[') && es(lista[i + 2], ']')) i += 2;
  }
  return queda;
}

/** Lo que cada motor escribe a su manera. */
function comunes(lista: Ficha[], nivel = 0): Ficha[] {
  const queda: Ficha[] = [];
  for (let i = 0; i < lista.length; i++) {
    const f = lista[i] as Ficha;
    const palabra = suelta(f);
    // `id AS id` es lo mismo que `id`.
    if (palabra === 'as') {
      const [antes, alias] = [queda.at(-1), suelto(lista[i + 1])];
      if (alias && antes?.clase === 'nombre' && antes.partes.at(-1) === alias) i++;
      continue;
    }
    if (SOBRAN.has(palabra)) continue;
    // MariaDB dice el ancho de los números: `int(11)`.
    if (ENTEROS.test(palabra) && es(lista[i + 1], '(') && es(lista[i + 3], ')')) {
      queda.push(f);
      i += 3;
      continue;
    }
    // El juego de caracteres que MySQL pone antes de un texto.
    if (/^_[a-z]+\d*[a-z]*\d*$/.test(palabra) && lista[i + 1]?.clase === 'texto') continue;
    if (es(f, '!') && es(lista[i + 1], '=')) {
      queda.push(otra('<'), otra('>'));
      i++;
      continue;
    }
    // `count(*)` se guarda en MySQL como `count(0)`.
    if (es(f, '0') && es(queda.at(-1), '(') && es(queda.at(-2), 'count')) {
      queda.push(otra('*'));
      continue;
    }
    if (es(f, '~') && es(lista[i + 1], '~')) {
      if (es(queda.at(-1), '!')) queda.splice(-1, 1, { clase: 'nombre', partes: ['not'] });
      queda.push({ clase: 'nombre', partes: ['like'] });
      i++;
      continue;
    }
    // `= ANY (ARRAY[…])` es como PostgreSQL guarda `IN (…)`.
    if (nivel < 10 && es(f, '=') && es(lista[i + 1], 'any') && es(lista[i + 3], 'array')) {
      const fin = cierre(lista, i + 2);
      queda.push({ clase: 'nombre', partes: ['in'] }, otra('('));
      queda.push(
        ...comunes(
          lista.slice(i + 5, fin).filter((x) => !es(x, ']') && !es(x, '[')),
          nivel + 1,
        ),
        otra(')'),
      );
      i = fin;
      continue;
    }
    queda.push(f);
  }
  return queda;
}

/** Una función de PostgreSQL: la base escribe sus opciones en otro orden. */
function funcionPostgres(lista: Ficha[]): Ficha[] {
  const abre = lista.findIndex((f) => es(f, '('));
  if (abre < 0) return lista;
  const fin = cierre(lista, abre);
  const clausulas: Ficha[][] = [];
  for (const f of lista.slice(fin + 1)) {
    if (f.clase === 'texto' || CLAUSULA.test(suelta(f)) || !clausulas.length) clausulas.push([f]);
    else clausulas.at(-1)?.push(f);
  }
  const escrita = (x: Ficha[]) => x.map((f) => f.partes.join('.')).join(' ');
  // Los parámetros son de entrada si no se dice otra cosa.
  const parametros = lista
    .slice(0, fin + 1)
    .filter((f, i) => !es(f, 'in') || !/^[(,]$/.test(lista[i - 1]?.partes[0] ?? ''));
  return [
    ...parametros,
    ...clausulas
      .filter((x) => !DE_SIEMPRE.has(escrita(x)))
      // LANGUAGE puede ir entre comillas.
      .map((x) => (es(x[0], 'language') && x[1] ? [x[0] as Ficha, otra(x[1].partes[0] ?? '')] : x))
      .map((x) =>
        x.map((f) => (f.clase === 'texto' ? { ...f, partes: [f.partes[0]?.trim() ?? ''] } : f)),
      )
      .sort((a, b) => (escrita(a) < escrita(b) ? -1 : 1))
      .flat(),
  ];
}

/** `INSERT OR UPDATE` y `UPDATE OR INSERT` son lo mismo, y sin FOR EACH va una vez por sentencia. */
function triggerPostgres(lista: Ficha[]): Ficha[] {
  const desde = lista.findIndex((f) => /^(before|after|of)$/.test(suelta(f))) + 1;
  const on = lista.findIndex((f) => es(f, 'on'));
  const eventos: Ficha[][] = [[]];
  for (const f of lista.slice(desde, on)) {
    if (es(f, 'or')) eventos.push([]);
    else eventos.at(-1)?.push(f);
  }
  eventos.sort((a, b) => ((suelta(a[0]) ?? '') < (suelta(b[0]) ?? '') ? -1 : 1));
  return [...lista.slice(0, desde), ...eventos.flat(), ...lista.slice(on)].flatMap(
    (f, i, todas) => {
      const palabra = suelta(f);
      if (palabra === 'each') return [];
      if (palabra === 'procedure') return [{ ...f, partes: ['function'] }];
      if (palabra === 'statement') return [];
      if (palabra === 'for' && /^(each|statement)$/.test(suelta(todas[i + 1]))) {
        return suelta(todas[i + 1]) === 'statement' || es(todas[i + 2], 'statement') ? [] : [f];
      }
      return [f];
    },
  );
}

function sentencia(motor: MotorSql, piezas: Pieza[]): Ficha[] {
  const cabecera = cabeceraDe(piezas);
  if (!cabecera) return fichas(motor, piezas);
  const nombre = piezas.findIndex((p) => p.desde === cabecera.desde);
  const opciones = piezas
    .slice(1, nombre)
    .filter((p) => CRUDAS.has(p.valor.toUpperCase()))
    .map((p) => otra(p.valor.toLowerCase()));
  let lista = fichas(motor, piezas.slice(nombre));
  if (motor === 'postgresql') {
    lista = sinConversiones(lista);
    if (cabecera.clase === 'trigger') lista = triggerPostgres(lista);
    if (cabecera.clase === 'funcion' || cabecera.clase === 'procedimiento') {
      return [otra(cabecera.clase), ...funcionPostgres(lista.filter((f) => !es(f, 'as')))];
    }
  }
  return [otra(cabecera.clase), ...opciones, ...sinParentesis(comunes(lista))];
}

/** `c.id` puede estar escrito solo como `id`, pero no como `p.id`. */
function mismaFicha(a: Ficha | undefined, b: Ficha | undefined): boolean {
  if (!a || !b) return false;
  if (a.clase === 'texto' || b.clase === 'texto') {
    return a.clase === b.clase && a.partes[0] === b.partes[0];
  }
  const [corta, larga] =
    a.partes.length < b.partes.length ? [a.partes, b.partes] : [b.partes, a.partes];
  return corta.every((x, i) => x === larga[larga.length - corta.length + i]);
}

function leer(motor: MotorSql, sql: string): Ficha[][] {
  return partesDe(motor, sql)
    .map((p) => sentencia(motor, p))
    .sort((a, b) => ((a[0]?.partes[0] ?? '') < (b[0]?.partes[0] ?? '') ? -1 : 1));
}

/**
 * Si dos sentencias dicen lo mismo. Al guardar una vista, la base cambia el `*` por los campos que
 * la tabla tenía entonces.
 */
function mismas(a: Ficha[], b: Ficha[]): boolean {
  let [i, j] = [0, 0];
  const saltar = (lista: Ficha[], desde: number) => {
    let k = desde;
    while (k < lista.length && (lista[k]?.clase === 'nombre' || es(lista[k], ','))) {
      if (es(lista[k], 'from')) return k;
      k++;
    }
    return -1;
  };
  while (i < a.length && j < b.length) {
    const deTodo = es(a[i - 1], 'select') && es(b[j - 1], 'select');
    if (deTodo && es(a[i], '*') !== es(b[j], '*')) {
      const [conLista, k] = es(a[i], '*') ? [b, j] : [a, i];
      const fin = saltar(conLista, k);
      if (fin < 0) return false;
      if (conLista === b) [i, j] = [i + 1, fin];
      else [i, j] = [fin, j + 1];
      continue;
    }
    if (!mismaFicha(a[i], b[j])) return false;
    i++;
    j++;
  }
  return i === a.length && j === b.length;
}

/** Si dos textos crean lo mismo. */
export function mismoSql(motor: MotorSql, a: string, b: string): boolean {
  if (a === b) return true;
  try {
    const [unas, otras] = [leer(motor, a), leer(motor, b)];
    return unas.length === otras.length && unas.every((x, i) => mismas(x, otras[i] ?? []));
  } catch (e) {
    if (e instanceof ErrorLectura) return false;
    throw e;
  }
}

/** Si un objeto de la base hace lo mismo que el del diagrama. */
export function mismoObjeto(
  motor: Motor,
  [enBase, uno]: [ContenidoDiagrama, Objeto],
  [enDiagrama, otro]: [ContenidoDiagrama, Objeto],
): boolean {
  if (uno.clase !== otro.clase) return false;
  if (motor === 'mongodb') return vistaMongo(enBase, uno) === vistaMongo(enDiagrama, otro);
  return mismoSql(motor, sqlDe(motor, enBase, uno), sqlDe(motor, enDiagrama, otro));
}
