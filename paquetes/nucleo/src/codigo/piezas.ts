import { ErrorLectura, leerPieza, type Pieza, saltarBlancos } from '../importar/lexico.ts';
import { LEXICOS } from '../importar/lexicos.ts';
import type { MotorSql } from '../tipos.ts';

/**
 * Lee un texto que quizá está a medio escribir. No falla: lo que quedó sin cerrar llega hasta el
 * final de su línea. Conserva los puntos y coma, y entra en el cuerpo de las funciones de PostgreSQL.
 */

/** Las comillas `$$` de PostgreSQL quedan como un signo a cada lado del cuerpo. */
export const DOLARES = '$$';

export const palabra = (p: Pieza | undefined) =>
  p?.clase === 'palabra' ? p.valor.toUpperCase() : '';
export const signo = (p: Pieza | undefined, x: string) => p?.clase === 'signo' && p.valor === x;
export const esNombre = (p: Pieza | undefined): p is Pieza =>
  p?.clase === 'palabra' || p?.clase === 'nombre';

function abierta(sql: string, desde: number, motor: MotorSql): Pieza {
  const letra = sql[desde] as string;
  const { comillaNombre, corchetes } = LEXICOS[motor];
  if (motor === 'postgresql' && letra === '$') {
    const hasta = desde + (/^\$\w*\$/.exec(sql.slice(desde))?.[0].length ?? 1);
    return { clase: 'signo', valor: DOLARES, desde, hasta };
  }
  if (comillaNombre.includes(letra) || (corchetes && letra === '[')) {
    const valor = /^[\p{L}\p{N}_$#]*/u.exec(sql.slice(desde + 1))?.[0] ?? '';
    return { clase: 'nombre', valor, desde, hasta: desde + 1 + valor.length };
  }
  const fin = sql.indexOf('\n', desde);
  const hasta = fin < 0 ? sql.length : fin;
  return { clase: 'texto', valor: sql.slice(desde + 1, hasta), desde, hasta };
}

function leer(motor: MotorSql, sql: string, base: number, piezas: Pieza[]) {
  const poner = (p: Pieza) => piezas.push({ ...p, desde: p.desde + base, hasta: p.hasta + base });
  for (let i = 0; ; ) {
    try {
      i = saltarBlancos(sql, i, LEXICOS[motor]);
    } catch (e) {
      if (e instanceof ErrorLectura) return;
      throw e;
    }
    if (i >= sql.length) return;
    let pieza: Pieza;
    try {
      pieza = leerPieza(sql, i, LEXICOS[motor], true);
    } catch (e) {
      if (!(e instanceof ErrorLectura)) throw e;
      pieza = abierta(sql, i, motor);
    }
    i = pieza.hasta;
    const marca =
      motor === 'postgresql' && pieza.clase === 'texto' && /^\$\w*\$/.exec(sql.slice(pieza.desde));
    const antes = piezas.at(-1);
    if (!marca || !(/^(AS|DO)$/.test(palabra(antes)) || palabra(piezas.at(-2)) === 'LANGUAGE')) {
      poner(pieza);
      continue;
    }
    const [desde, hasta] = [pieza.desde + marca[0].length, pieza.hasta - marca[0].length];
    poner({ clase: 'signo', valor: DOLARES, desde: pieza.desde, hasta: desde });
    leer(motor, sql.slice(desde, hasta), base + desde, piezas);
    poner({ clase: 'signo', valor: DOLARES, desde: hasta, hasta: pieza.hasta });
  }
}

/** Se piden varias veces por cada tecla, las del objeto y las de las vistas que usa. */
const LEIDAS = new Map<string, readonly Pieza[]>();
const MAXIMO_LEIDAS = 40;

/** Las piezas de un texto. */
export function piezasDeCodigo(motor: MotorSql, sql: string): readonly Pieza[] {
  const clave = `${motor}:${sql}`;
  const leidas = LEIDAS.get(clave);
  if (leidas) return leidas;
  const piezas: Pieza[] = [];
  leer(motor, sql, 0, piezas);
  const [primera] = LEIDAS.keys();
  if (LEIDAS.size >= MAXIMO_LEIDAS && primera !== undefined) LEIDAS.delete(primera);
  LEIDAS.set(clave, piezas);
  return piezas;
}

/** Si en `pos` se está escribiendo un comentario o un texto, donde no hay nada que sugerir. */
export function fueraDelCodigo(motor: MotorSql, sql: string, pos: number): boolean {
  const piezas = piezasDeCodigo(motor, sql);
  let desde = 0;
  for (const p of piezas) {
    if (p.desde >= pos) break;
    if (p.hasta > pos) return p.clase === 'texto';
    if (p.clase === 'texto' && p.hasta === pos) {
      const cierra = sql[pos - 1] === sql[p.desde] && p.hasta - p.desde > 1;
      if (!cierra && motor !== 'oracle') return true;
    }
    desde = p.hasta;
  }
  // Si después de los blancos y los comentarios se llega justo aquí, se está fuera de ellos.
  try {
    return saltarBlancos(`${sql.slice(0, pos)}x`, desde, LEXICOS[motor]) !== pos;
  } catch {
    return true;
  }
}

/** La línea de una posición, desde 1. */
export const lineaEn = (sql: string, pos: number) => {
  let n = 1;
  for (let i = sql.indexOf('\n'); i >= 0 && i < pos; i = sql.indexOf('\n', i + 1)) n++;
  return n;
};
