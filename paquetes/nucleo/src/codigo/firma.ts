import type { ClaseObjeto, ContenidoDiagrama, Objeto } from '../diagrama.ts';
import type { Pieza } from '../importar/lexico.ts';
import type { Motor } from '../motor.ts';
import { type Cabecera, cabeceraDe } from '../objetos.ts';
import type { MotorSql } from '../tipos.ts';
import { analizar } from '../uso.ts';
import { nombreEscrito } from './palabras.ts';
import { DOLARES, palabra, piezasDeCodigo, signo } from './piezas.ts';

/** Lo que dice el principio de una función, un procedimiento o un trigger, y cómo cambiarlo ahí. */

export interface Parametro {
  nombre: string;
  tipo: string;
  modo: 'entra' | 'sale' | 'ambos';
}

export interface Tramo {
  desde: number;
  hasta: number;
}

export interface ParametroEscrito extends Parametro, Tramo {
  /** El nombre como está en el texto, sin comillas. */
  escrito: string;
  /** Dónde está el nombre. PostgreSQL admite parámetros sin él. */
  enNombre: Tramo | null;
  enTipo: Tramo;
  /** Tiene un valor si no se le da otro, o recibe todos los que falten. */
  opcional: boolean;
}

export interface Firma {
  cabecera: Cabecera;
  parametros: ParametroEscrito[];
  /** Los paréntesis de los parámetros, si los tiene. */
  abre: number | null;
  cierra: number | null;
  /** Dónde empieza lo que sigue a los parámetros. */
  fin: number;
  /** Lo que devuelve una función. */
  devuelve: (Tramo & { texto: string }) | null;
}

const FIN_DEVUELVE: Record<MotorSql, RegExp> = {
  mysql: /^(DETERMINISTIC|NOT|READS|MODIFIES|CONTAINS|NO|COMMENT|SQL|LANGUAGE|BEGIN|RETURN)$/,
  mariadb: /^(DETERMINISTIC|NOT|READS|MODIFIES|CONTAINS|NO|COMMENT|SQL|LANGUAGE|BEGIN|RETURN)$/,
  postgresql:
    /^(LANGUAGE|AS|IMMUTABLE|STABLE|VOLATILE|STRICT|CALLED|SECURITY|EXTERNAL|COST|ROWS|PARALLEL|SET|LEAKPROOF|NOT|WINDOW|SUPPORT|TRANSFORM|BEGIN|RETURN)$/,
  sqlserver: /^(AS|WITH|BEGIN|RETURN|EXTERNAL)$/,
  oracle:
    /^(IS|AS|DETERMINISTIC|PARALLEL_ENABLE|RESULT_CACHE|PIPELINED|AGGREGATE|AUTHID|ACCESSIBLE|SQL_MACRO)$/,
  sqlite: /^$/,
};

/** La cabecera del objeto y el número de la pieza que sigue a su nombre. */
export function cabeceraEn(
  motor: MotorSql,
  sql: string,
  clase: ClaseObjeto,
): { cabecera: Cabecera; piezas: readonly Pieza[]; sigue: number } | null {
  const piezas = piezasDeCodigo(motor, sql);
  for (let i = 0; i < piezas.length; i++) {
    if (palabra(piezas[i]) !== 'CREATE' || (i && !signo(piezas[i - 1], ';'))) continue;
    const cabecera = cabeceraDe(piezas.slice(i, i + 60));
    if (cabecera?.clase !== clase) continue;
    const sigue = piezas.findIndex((p) => p.desde === cabecera.desde) + 1;
    return { cabecera, piezas, sigue };
  }
  return null;
}

const MODOS = /^(IN|OUT|INOUT|VARIADIC|NOCOPY)$/;

function leerParametro(
  motor: MotorSql,
  sql: string,
  suyas: readonly Pieza[],
): ParametroEscrito | null {
  let quedan = suyas;
  const modos = new Set<string>();
  const quitarModos = () => {
    while (MODOS.test(palabra(quedan[0])) && quedan.length > 1) {
      modos.add(palabra(quedan[0]));
      quedan = quedan.slice(1);
    }
  };
  quitarModos();
  const [primera] = quedan;
  if (!primera) return null;
  // En PostgreSQL el nombre es opcional: `f(int)`.
  const sinNombre = motor === 'postgresql' && quedan.length === 1;
  if (!sinNombre) quedan = quedan.slice(1);
  quitarModos();
  if (motor === 'sqlserver') {
    if (palabra(quedan[0]) === 'AS') quedan = quedan.slice(1);
    if (quedan.some((p) => /^(OUTPUT|OUT)$/.test(palabra(p)))) modos.add('INOUT');
  }
  const corte = quedan.findIndex(
    (p, i) =>
      /^(DEFAULT|OUTPUT|OUT|READONLY)$/.test(palabra(p)) ||
      signo(p, '=') ||
      (signo(p, ':') && signo(quedan[i + 1], '=')),
  );
  const delTipo = corte < 0 ? quedan : quedan.slice(0, corte);
  const [desde, hasta] = [delTipo[0], delTipo.at(-1)];
  const ultima = suyas.at(-1);
  if (!desde || !hasta || !ultima) return null;
  const ambos = modos.has('INOUT') || (modos.has('IN') && modos.has('OUT'));
  return {
    nombre: sinNombre ? '' : primera.valor,
    escrito: sinNombre
      ? ''
      : primera.clase === 'nombre'
        ? primera.valor
        : sql.slice(primera.desde, primera.hasta),
    tipo: sql.slice(desde.desde, hasta.hasta),
    modo: ambos ? 'ambos' : modos.has('OUT') ? 'sale' : 'entra',
    desde: suyas[0]?.desde ?? 0,
    hasta: ultima.hasta,
    enNombre: sinNombre ? null : { desde: primera.desde, hasta: primera.hasta },
    enTipo: { desde: desde.desde, hasta: hasta.hasta },
    opcional:
      modos.has('VARIADIC') ||
      quedan.some((p) => palabra(p) === 'DEFAULT' || signo(p, '=') || signo(p, ':')),
  };
}

/** Los parámetros y lo que devuelve una función o un procedimiento. */
export function leerFirma(motor: MotorSql, sql: string, clase: ClaseObjeto): Firma | null {
  const lugar = cabeceraEn(motor, sql, clase);
  if (!lugar || (clase !== 'funcion' && clase !== 'procedimiento')) return null;
  const { cabecera, piezas, sigue } = lugar;
  const conParentesis = signo(piezas[sigue], '(');
  // En SQL Server, un procedimiento no necesita paréntesis.
  const sueltos = motor === 'sqlserver' && clase === 'procedimiento' && !conParentesis;
  const partes: Pieza[][] = [[]];
  let cierra: number | null = null;
  let i = sigue;
  if (conParentesis || sueltos) {
    let nivel = 0;
    if (conParentesis) i++;
    for (; i < piezas.length; i++) {
      const p = piezas[i] as Pieza;
      if (signo(p, '(')) nivel++;
      if (signo(p, ')') && --nivel < 0) {
        cierra = p.desde;
        i++;
        break;
      }
      const fuera = !nivel && (signo(p, ';') || signo(p, DOLARES));
      const acaba =
        sueltos &&
        !nivel &&
        /^(AS|WITH|FOR|BEGIN)$/.test(palabra(p)) &&
        partes.at(-1)?.length !== 1;
      if (fuera || acaba) break;
      if (!nivel && signo(p, ',')) partes.push([]);
      else partes.at(-1)?.push(p);
    }
  }
  const parametros = partes.flatMap((x) => leerParametro(motor, sql, x) ?? []);
  const fin =
    cierra !== null
      ? cierra + 1
      : sueltos
        ? (parametros.at(-1)?.hasta ?? cabecera.hasta)
        : cabecera.hasta;
  let devuelve: Firma['devuelve'] = null;
  const DEVUELVE = motor === 'oracle' ? 'RETURN' : 'RETURNS';
  if (clase === 'funcion' && palabra(piezas[i]) === DEVUELVE) {
    let nivel = 0;
    let ultima: Pieza | undefined;
    const primera = piezas[i + 1];
    for (let j = i + 1; j < piezas.length; j++) {
      const p = piezas[j] as Pieza;
      if (!nivel && (FIN_DEVUELVE[motor].test(palabra(p)) || signo(p, ';') || signo(p, DOLARES)))
        break;
      if (signo(p, '(')) nivel++;
      if (signo(p, ')')) nivel--;
      ultima = p;
    }
    if (primera && ultima) {
      const { desde } = primera;
      const { hasta } = ultima;
      devuelve = { desde, hasta, texto: sql.slice(desde, hasta) };
    } else {
      const fin = piezas[i]?.hasta ?? sql.length;
      devuelve = { desde: fin, hasta: fin, texto: '' };
    }
  }
  return {
    cabecera,
    parametros,
    abre: conParentesis ? (piezas[sigue]?.desde ?? null) : null,
    cierra,
    fin,
    devuelve,
  };
}

/** Los parámetros de una función o un procedimiento, tal como están escritos. */
export const parametrosDe = (motor: MotorSql, o: Objeto): Parametro[] =>
  (leerFirma(motor, o.sql, o.clase)?.parametros ?? []).map(({ nombre, tipo, modo }) => ({
    nombre,
    tipo,
    modo,
  }));

const cambiar = (sql: string, { desde, hasta }: Tramo, texto: string) =>
  sql.slice(0, desde) + texto + sql.slice(hasta);

/** Si un texto puede ser un tipo: sin comentarios, sin nada abierto y sin otra sentencia. */
function esTipo(motor: MotorSql, texto: string): boolean {
  let nivel = 0;
  let fin = 0;
  for (const p of piezasDeCodigo(motor, texto)) {
    if (texto.slice(fin, p.desde).trim()) return false;
    fin = p.hasta;
    if (signo(p, '(')) nivel++;
    else if (signo(p, ')')) nivel--;
    else if (p.clase === 'signo' && !/^[,.[\]%]$/.test(p.valor)) return false;
    if (nivel < 0 || p.valor.startsWith('$')) return false;
    if (/^(BEGIN|END|AS|IS|RETURN|DEFAULT)$/.test(palabra(p))) return false;
    // Lo que va entre comillas tiene que estar cerrado.
    const escrito = texto.slice(p.desde, p.hasta);
    const cierre = escrito[0] === '[' ? ']' : escrito.at(-1) === escrito[0] ? escrito[0] : '';
    const citado = p.clase === 'texto' || p.clase === 'nombre';
    if (citado && (escrito.length < 2 || escrito.at(-1) !== cierre)) return false;
  }
  return !nivel && fin === texto.length && fin > 0;
}

/** Un nombre de parámetro como se escribe en cada motor, sin comillas si no le hacen falta. */
export function nombreDeParametro(motor: MotorSql, nombre: string): string {
  const limpio = nombre.trim();
  if (motor === 'sqlserver') {
    return `@${limpio.replace(/^@+/, '').replace(/[^\p{L}\p{N}_#$]/gu, '_')}`;
  }
  // Sin comillas da igual cómo se escriba, y así se puede usar de cualquier forma en el código.
  return nombreEscrito(motor, limpio, false);
}

/** Si dos nombres de parámetro son el mismo para el motor. */
export const mismoParametro = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Un nombre que todavía no usa ningún parámetro. */
export function parametroLibre(firma: Firma): string {
  const usados = new Set(firma.parametros.map((p) => p.nombre.replace(/^@/, '').toLowerCase()));
  let n = firma.parametros.length + 1;
  while (usados.has(`p_${n}`)) n++;
  return `p_${n}`;
}

/** Agrega un parámetro al final, o antes de los que se pueden omitir. */
export function agregarParametro(
  motor: MotorSql,
  sql: string,
  clase: ClaseObjeto,
  { nombre, tipo }: { nombre: string; tipo: string },
): string {
  const firma = leerFirma(motor, sql, clase);
  if (!firma) return sql;
  const nuevo = `${nombreDeParametro(motor, nombre)} ${tipo.trim()}`;
  const { parametros, abre } = firma;
  // PostgreSQL no admite uno obligatorio después de uno que se puede omitir.
  const antes = motor === 'postgresql' ? parametros.find((p) => p.opcional) : undefined;
  if (antes) return cambiar(sql, { desde: antes.desde, hasta: antes.desde }, `${nuevo}, `);
  const ultimo = parametros.at(-1);
  if (ultimo) {
    const anterior = sql.slice(parametros.at(-2)?.hasta ?? abre ?? 0, ultimo.desde);
    const renglon = /\n[ \t]*$/.exec(anterior)?.[0];
    const lugar = { desde: ultimo.hasta, hasta: ultimo.hasta };
    return cambiar(sql, lugar, `,${renglon ?? ' '}${nuevo}`);
  }
  if (abre !== null) return cambiar(sql, { desde: abre + 1, hasta: abre + 1 }, nuevo);
  const { hasta } = firma.cabecera;
  const suelto = motor === 'sqlserver' && clase === 'procedimiento';
  return cambiar(sql, { desde: hasta, hasta }, suelto ? `\n  ${nuevo}` : `(${nuevo})`);
}

/** El texto con otro nombre o tipo en un parámetro. Nulo si lo escrito no es un nombre o un tipo. */
export function cambiarParametro(
  motor: MotorSql,
  sql: string,
  clase: ClaseObjeto,
  cual: number,
  cambio: { nombre?: string; tipo?: string },
): string | null {
  const firma = leerFirma(motor, sql, clase);
  const p = firma?.parametros[cual];
  if (!p) return null;
  let nuevo = sql;
  let { nombre, tipo } = p;
  if (cambio.tipo !== undefined) {
    tipo = cambio.tipo.trim();
    if (!esTipo(motor, tipo)) return null;
    nuevo = cambiar(nuevo, p.enTipo, tipo);
  }
  if (cambio.nombre !== undefined) {
    const limpio = cambio.nombre.trim();
    if (!limpio.replace(/^@+/, '')) return null;
    const escrito = nombreDeParametro(motor, limpio);
    nombre = motor === 'sqlserver' ? escrito : limpio;
    const { desde } = p.enNombre ?? p.enTipo;
    nuevo = cambiar(
      nuevo,
      p.enNombre ?? { desde, hasta: desde },
      escrito + (p.enNombre ? '' : ' '),
    );
  }
  const leida = leerFirma(motor, nuevo, clase);
  const suyo = leida?.parametros[cual];
  const igual =
    suyo &&
    leida.parametros.length === firma.parametros.length &&
    leida.devuelve?.texto === firma.devuelve?.texto &&
    mismoParametro(suyo.nombre, nombre) &&
    suyo.tipo === tipo &&
    leida.parametros.every(
      (x, i) => i === cual || mismoParametro(x.nombre, firma.parametros[i]?.nombre ?? ''),
    );
  return igual ? nuevo : null;
}

export function quitarParametro(
  motor: MotorSql,
  sql: string,
  clase: ClaseObjeto,
  cual: number,
): string {
  const firma = leerFirma(motor, sql, clase);
  const p = firma?.parametros[cual];
  if (!p) return sql;
  const { parametros, abre, cierra, cabecera } = firma;
  const antes = parametros[cual - 1];
  const despues = parametros[cual + 1];
  if (antes) return cambiar(sql, { desde: antes.hasta, hasta: p.hasta }, '');
  if (despues) return cambiar(sql, { desde: p.desde, hasta: despues.desde }, '');
  // Oracle no admite unos paréntesis vacíos.
  if (motor === 'oracle' && abre !== null && cierra !== null) {
    return cambiar(sql, { desde: abre, hasta: cierra + 1 }, '');
  }
  return cambiar(sql, { desde: abre === null ? cabecera.hasta : p.desde, hasta: p.hasta }, '');
}

/**
 * Cambia el nombre de un parámetro en el cuerpo. No toca nada si una tabla que usa tiene un campo que
 * se llama igual, porque no se sabe a cuál se refiere cada texto.
 */
export function renombrarEnCuerpo(
  motor: MotorSql,
  c: ContenidoDiagrama,
  o: Objeto,
  viejo: string,
  nuevo: string,
): string {
  const firma = leerFirma(motor, o.sql, o.clase);
  if (!firma || !viejo || mismoParametro(viejo, nuevo)) return o.sql;
  if (firma.parametros.some((p) => mismoParametro(p.nombre, viejo))) return o.sql;
  if (motor !== 'sqlserver') {
    const usadas = new Set(analizar(motor, c, o).usos.map((u) => u.tabla));
    const choca = c.tablas.some(
      (t) => usadas.has(t.id) && t.campos.some((x) => mismoParametro(x.nombre, viejo)),
    );
    if (choca) return o.sql;
  }
  const piezas = piezasDeCodigo(motor, o.sql);
  const escrito = nombreDeParametro(motor, nuevo);
  let { sql } = o;
  let inicio = '';
  const lugares: Tramo[] = [];
  piezas.forEach((p, i) => {
    if (p.desde < firma.fin) return;
    if (!i || signo(piezas[i - 1], ';') || /^(BEGIN|THEN|ELSE|AS)$/.test(palabra(piezas[i - 1]))) {
      inicio = palabra(p);
    }
    if (p.clase !== 'palabra' && p.clase !== 'nombre') return;
    if (!mismoParametro(p.valor, viejo)) return;
    const [antes, sigue] = [piezas[i - 1], piezas[i + 1]];
    if (signo(antes, '.') || signo(sigue, '.') || signo(sigue, '(')) return;
    // `EXEC otro @x = …` y `otro(x => …)` nombran un parámetro del otro.
    if (signo(sigue, '=') && (/^EXEC(UTE)?$/.test(inicio) || signo(piezas[i + 2], '>'))) return;
    if (palabra(antes) === 'AS' && motor !== 'sqlserver') return;
    lugares.push(p);
  });
  for (const x of lugares.reverse()) sql = cambiar(sql, x, escrito);
  return sql;
}

/** El texto con otro tipo devuelto. Nulo si lo escrito no es un tipo. */
export function cambiarDevuelve(motor: MotorSql, sql: string, texto: string): string | null {
  const firma = leerFirma(motor, sql, 'funcion');
  const limpio = texto.trim();
  if (!firma || !esTipo(motor, limpio)) return null;
  const { devuelve, fin } = firma;
  const nuevo = devuelve
    ? cambiar(sql, devuelve, devuelve.texto ? limpio : ` ${limpio}`)
    : cambiar(
        sql,
        { desde: fin, hasta: fin },
        `\n${motor === 'oracle' ? 'RETURN' : 'RETURNS'} ${limpio}`,
      );
  return leerFirma(motor, nuevo, 'funcion')?.devuelve?.texto === limpio ? nuevo : null;
}

/** La firma de un objeto que se escribe a mano, si la tiene. */
export const firmaDe = (motor: Motor, o: Objeto): Firma | null =>
  motor === 'mongodb' || o.armado ? null : leerFirma(motor, o.sql, o.clase);
