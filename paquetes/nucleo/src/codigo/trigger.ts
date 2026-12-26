import type { ContenidoDiagrama } from '../diagrama.ts';
import type { Pieza } from '../importar/lexico.ts';
import type { Motor } from '../motor.ts';
import type { MotorSql } from '../tipos.ts';
import { cabeceraEn, type Tramo } from './firma.ts';
import { nombreEscrito } from './palabras.ts';
import { DOLARES, esNombre, palabra, piezasDeCodigo, signo } from './piezas.ts';

/** Cuándo se ejecuta un trigger y qué vigila, y cómo cambiarlo en su texto. */

export type Momento = 'BEFORE' | 'AFTER' | 'INSTEAD OF';
export type Evento = 'INSERT' | 'UPDATE' | 'DELETE';
export const EVENTOS: readonly Evento[] = ['INSERT', 'UPDATE', 'DELETE'];

export interface CabeceraTrigger {
  /** Nulo si no lo dice (SQLite), o si son varios (Oracle). */
  momento: Momento | null;
  enMomento: Tramo;
  /** Los que se pueden marcar, y los que no como TRUNCATE, con su texto completo. */
  eventos: { evento: string; texto: string }[];
  enEventos: Tramo;
  tabla: string;
  enTabla: Tramo;
}

/** Los que solo admiten un evento por trigger. */
const UN_EVENTO: Motor[] = ['mysql', 'mariadb', 'sqlite'];
export const variosEventos = (motor: Motor) => !UN_EVENTO.includes(motor);

/** Los momentos que admite cada motor sobre una tabla o sobre una vista. */
export function momentosDe(motor: Motor, sobreVista = false): readonly Momento[] {
  if (motor === 'sqlserver') return sobreVista ? ['INSTEAD OF'] : ['AFTER', 'INSTEAD OF'];
  return sobreVista ? ['INSTEAD OF'] : ['BEFORE', 'AFTER'];
}

/** Si un trigger puede vigilar una vista. */
export const vigilaVistas = (motor: Motor) => motor !== 'mysql' && motor !== 'mariadb';

function leerEventos(sql: string, piezas: readonly Pieza[], separa: string) {
  const partes: Pieza[][] = [[]];
  for (const p of piezas) {
    if (palabra(p) === separa || signo(p, separa)) partes.push([]);
    else partes.at(-1)?.push(p);
  }
  return partes.flatMap((x) => {
    const [primera, ultima] = [x[0], x.at(-1)];
    if (!primera || !ultima) return [];
    return [{ evento: palabra(primera), texto: sql.slice(primera.desde, ultima.hasta) }];
  });
}

/** Lee la cabecera de un trigger. Nula si es de los que no vigilan una tabla. */
export function leerTrigger(motor: MotorSql, sql: string): CabeceraTrigger | null {
  const lugar = cabeceraEn(motor, sql, 'trigger');
  if (!lugar) return null;
  const { piezas, sigue, cabecera } = lugar;
  /** El último nombre de `esquema.tabla` a partir de `i`. */
  const nombreEn = (i: number) => {
    let n = i;
    while (signo(piezas[n + 1], '.') && esNombre(piezas[n + 2])) n += 2;
    return n;
  };
  const tramo = (a: number, b: number): Tramo => ({
    desde: piezas[a]?.desde ?? sql.length,
    hasta: piezas[b]?.hasta ?? sql.length,
  });
  if (motor === 'sqlserver') {
    if (palabra(piezas[sigue]) !== 'ON') return null;
    const n = nombreEn(sigue + 1);
    const tabla = piezas[n];
    if (!esNombre(tabla)) return null;
    let i = n + 1;
    while (i < piezas.length && !/^(FOR|AFTER|INSTEAD|AS)$/.test(palabra(piezas[i]))) i++;
    if (palabra(piezas[i]) === 'AS' || i >= piezas.length) return null;
    const enLugar = palabra(piezas[i]) === 'INSTEAD';
    const primero = enLugar ? i + 2 : i + 1;
    let fin = primero;
    while (fin < piezas.length && !/^(AS|WITH|NOT)$/.test(palabra(piezas[fin]))) fin++;
    return {
      momento: enLugar ? 'INSTEAD OF' : 'AFTER',
      enMomento: tramo(i, primero - 1),
      eventos: leerEventos(sql, piezas.slice(primero, fin), ','),
      enEventos: tramo(primero, fin - 1),
      tabla: tabla.valor,
      enTabla: { desde: tabla.desde, hasta: tabla.hasta },
    };
  }
  const primera = palabra(piezas[sigue]);
  const momento =
    primera === 'INSTEAD'
      ? 'INSTEAD OF'
      : primera === 'BEFORE' || primera === 'AFTER'
        ? primera
        : null;
  // Los que juntan varios momentos de Oracle: `FOR INSERT ON tabla COMPOUND TRIGGER`.
  const compuesto = motor === 'oracle' && primera === 'FOR';
  if (!momento && !compuesto && motor !== 'sqlite') return null;
  const primero = sigue + (momento === 'INSTEAD OF' ? 2 : momento || compuesto ? 1 : 0);
  let on = primero;
  while (on < piezas.length && palabra(piezas[on]) !== 'ON') {
    if (/^(BEGIN|FOR|EXECUTE)$/.test(palabra(piezas[on])) || signo(piezas[on], ';')) return null;
    on++;
  }
  const n = nombreEn(on + 1);
  const tabla = piezas[n];
  if (!esNombre(tabla) || on === primero) return null;
  const eventos = leerEventos(sql, piezas.slice(primero, on), 'OR');
  // `AFTER LOGON ON DATABASE`, y los que vigilan una tabla anidada.
  if (!eventos.some((x) => (EVENTOS as readonly string[]).includes(x.evento))) return null;
  return {
    momento,
    enMomento: momento
      ? tramo(sigue, primero - 1)
      : { desde: cabecera.hasta, hasta: cabecera.hasta },
    eventos,
    enEventos: tramo(primero, on - 1),
    tabla: tabla.valor,
    enTabla: { desde: tabla.desde, hasta: tabla.hasta },
  };
}

const cambiar = (sql: string, { desde, hasta }: Tramo, texto: string) =>
  sql.slice(0, desde) + texto + sql.slice(hasta);

export function cambiarMomento(motor: MotorSql, sql: string, momento: Momento): string {
  const t = leerTrigger(motor, sql);
  if (!t || t.momento === momento || (!t.momento && motor !== 'sqlite')) return sql;
  return cambiar(sql, t.enMomento, t.momento ? momento : ` ${momento}`);
}

/** Qué fila devuelve la función de un trigger de PostgreSQL según lo que vigila. */
const filaDevuelta = (eventos: readonly string[]) =>
  !eventos.includes('DELETE')
    ? 'NEW'
    : eventos.some((x) => x === 'INSERT' || x === 'UPDATE')
      ? 'COALESCE(NEW, OLD)'
      : 'OLD';

/** En PostgreSQL, `RETURN NEW` al borrar devuelve una fila vacía, que cancela lo que se hacía. */
function ajustarDevuelta(sql: string, eventos: readonly string[]): string {
  const piezas = piezasDeCodigo('postgresql', sql);
  const cambios: Tramo[] = [];
  piezas.forEach((p, i) => {
    if (palabra(p) !== 'RETURN') return;
    let fin = i + 1;
    while (fin < piezas.length && !signo(piezas[fin], ';') && !signo(piezas[fin], DOLARES)) fin++;
    const [desde, hasta] = [piezas[i + 1]?.desde ?? 0, piezas[fin - 1]?.hasta ?? 0];
    if (/^(new|old|coalesce\s*\(\s*new\s*,\s*old\s*\))$/i.test(sql.slice(desde, hasta))) {
      cambios.push({ desde, hasta });
    }
  });
  return cambios.reverse().reduce((x, t) => cambiar(x, t, filaDevuelta(eventos)), sql);
}

/** Cambia qué vigila. Deja como estaban los que siguen, con sus `UPDATE OF campo`. */
export function cambiarEventos(motor: MotorSql, sql: string, eventos: readonly Evento[]): string {
  const t = leerTrigger(motor, sql);
  if (!t || !eventos.length) return sql;
  const conocido = (x: string) => (EVENTOS as readonly string[]).includes(x);
  const quedan = t.eventos.filter(
    (x) => !conocido(x.evento) || (eventos as readonly string[]).includes(x.evento),
  );
  const nuevos = eventos.filter((x) => !quedan.some((y) => y.evento === x));
  const textos = [...quedan.map((x) => x.texto), ...nuevos];
  const nuevo = cambiar(sql, t.enEventos, textos.join(motor === 'sqlserver' ? ', ' : ' OR '));
  return motor === 'postgresql' ? ajustarDevuelta(nuevo, eventos) : nuevo;
}

/** Cambia la tabla o la vista que vigila, y el momento si ahí no se puede. */
export function cambiarVigilada(
  motor: MotorSql,
  c: ContenidoDiagrama,
  sql: string,
  id: string,
): string {
  const t = leerTrigger(motor, sql);
  const tabla = c.tablas.find((x) => x.id === id);
  const vista = c.objetos?.find((x) => x.id === id && x.clase === 'vista');
  const nombre = tabla?.nombre ?? vista?.nombre;
  if (!t || !nombre) return sql;
  let nuevo = cambiar(sql, t.enTabla, nombreEscrito(motor, nombre));
  // `UPDATE OF campo`, si la otra tabla no lo tiene.
  const conCampos = t.eventos.find((x) => /^UPDATE\s+OF\b/i.test(x.texto));
  if (conCampos) {
    const piezas = piezasDeCodigo(motor, conCampos.texto).slice(2);
    const faltan = piezas.some(
      (p) =>
        esNombre(p) && !tabla?.campos.some((x) => x.nombre.toLowerCase() === p.valor.toLowerCase()),
    );
    const ahora = faltan && leerTrigger(motor, nuevo);
    if (ahora) {
      const textos = ahora.eventos.map((x) => (x.evento === 'UPDATE' ? 'UPDATE' : x.texto));
      nuevo = cambiar(nuevo, ahora.enEventos, textos.join(' OR '));
    }
  }
  const momentos = momentosDe(motor, !tabla);
  const otro = momentos.at(-1);
  return t.momento && !momentos.includes(t.momento) && otro
    ? cambiarMomento(motor, nuevo, motor === 'sqlserver' && tabla ? 'AFTER' : otro)
    : nuevo;
}
