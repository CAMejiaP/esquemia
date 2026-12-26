import type { ContenidoDiagrama, Objeto } from '../diagrama.ts';
import { tr } from '../idioma.ts';
import type { Pieza } from '../importar/lexico.ts';
import { enCodigo } from '../revision-objetos.ts';
import type { MotorSql } from '../tipos.ts';
import { type Sentencia, sentenciasDe } from './consulta.ts';
import type { FalloExplicado } from './fallos.ts';
import { esNombre, palabra, piezasDeCodigo, signo } from './piezas.ts';

/** Dónde está el problema, para las reglas que buscan por qué el motor no entendió un texto. */

export interface Lugar {
  motor: MotorSql;
  c: ContenidoDiagrama;
  o: Objeto;
  piezas: readonly Pieza[];
  sentencias: readonly Sentencia[];
  /** La línea de cada pieza. */
  lineas: readonly number[];
  /** La línea que dijo el motor. */
  linea: number | undefined;
  /** La pieza que señaló, o -1. */
  donde: number;
  /** Las demás iguales a la que señaló: no dice cuál de todas es. */
  posibles: readonly number[];
  /** Dijo que el texto se acabó, y no dónde está el problema. */
  sinFin: boolean;
}

export type Regla = (x: Lugar) => FalloExplicado | undefined;
export type Cambio = [desde: number, hasta: number, texto: string];

export const deMysql = (m: MotorSql) => m === 'mysql' || m === 'mariadb';
/** Los que tienen `IF … THEN … END IF`. */
export const conThen = (m: MotorSql) => m !== 'sqlserver' && m !== 'sqlite';
export const w = (x: Lugar, i: number) => palabra(x.piezas[i]);
export const es = (x: Lugar, i: number, s: string) => signo(x.piezas[i], s);
export const lineaDe = (x: Lugar, i: number) => x.lineas[i] ?? 1;
export const deRutina = (x: Lugar) => x.o.clase !== 'vista';
export const sentenciaDe = (x: Lugar, i: number) =>
  x.sentencias.find((s) => s.desde <= i && i <= s.hasta);

export function dicho(
  x: Lugar,
  i: number,
  que: string,
  como: string,
  arreglo?: { etiqueta: string; cambios: Cambio[] },
): FalloExplicado {
  const { sql } = x.o;
  const nuevo = [...(arreglo?.cambios ?? [])]
    .sort((a, b) => b[0] - a[0])
    .reduce((s, [desde, hasta, texto]) => s.slice(0, desde) + texto + s.slice(hasta), sql);
  return {
    que,
    como,
    linea: lineaDe(x, i),
    ...(arreglo && {
      arreglo: {
        etiqueta: arreglo.etiqueta,
        aplicar: enCodigo(x.o, { desde: 0, hasta: sql.length }, nuevo),
      },
    }),
  };
}
export const poner = (...cambios: Cambio[]) => ({ etiqueta: tr('Ponerlo'), cambios });
export const quitar = (...cambios: Cambio[]) => ({ etiqueta: tr('Quitarlo'), cambios });
export const cambiar = (nombre: string, ...cambios: Cambio[]) => ({
  etiqueta: tr('Cambiar por {nombre}', { nombre }),
  cambios,
});
/** Los lugares del texto, para no repetir de qué pieza salen. */
export const [antesDe, trasDe] = [
  (x: Lugar, i: number, texto: string): Cambio => {
    const desde = x.piezas[i]?.desde ?? 0;
    return [desde, desde, texto];
  },
  (x: Lugar, i: number, texto: string): Cambio => {
    const hasta = x.piezas[i]?.hasta ?? 0;
    return [hasta, hasta, texto];
  },
];
export const enVezDe = (x: Lugar, i: number, texto: string, hasta = i): Cambio => [
  x.piezas[i]?.desde ?? 0,
  x.piezas[hasta]?.hasta ?? 0,
  texto,
];

/** Las piezas que el motor pudo estar mirando: su sentencia, o las de las líneas vecinas. */
export function vistas(x: Lugar): number[] {
  const todas = x.piezas.map((_, i) => i);
  if (x.sinFin && x.linea === undefined) return todas;
  const suya = sentenciaDe(x, x.donde);
  if (suya) return todas.filter((i) => i >= suya.desde && i <= suya.hasta);
  const cerca = (i: number) => Math.abs(lineaDe(x, i) - (x.linea ?? 0)) <= 1;
  // Las sentencias van una tras otra: cada pieza está en una como mucho.
  return x.sentencias.flatMap((s) => {
    const suyas = todas.slice(s.desde, s.hasta + 1);
    return suyas.some(cerca) ? suyas : [];
  });
}

export function lugarDe(motor: MotorSql, c: ContenidoDiagrama, o: Objeto, linea?: number): Lugar {
  const piezas = o.armado ? [] : piezasDeCodigo(motor, o.sql);
  const sentencias = o.armado ? [] : sentenciasDe(motor, o.sql, piezas);
  // De una pasada: contarlas para cada pieza tarda segundos en un texto largo.
  let visto = 0;
  let cuenta = 1;
  const lineas = piezas.map((p) => {
    for (; visto < p.desde; visto++) if (o.sql[visto] === '\n') cuenta++;
    return cuenta;
  });
  return { motor, c, o, piezas, sentencias, lineas, linea, donde: -1, posibles: [], sinFin: false };
}

/** Una pieza por su nombre, para los motores que no dicen la línea. */
export const enNombre = (x: Lugar, nombre: string) =>
  x.piezas.findIndex(
    (p, i) =>
      p.valor.toLowerCase() === nombre.toLowerCase() &&
      esNombre(p) &&
      palabra(x.piezas[i - 1]) !== 'AS',
  );
