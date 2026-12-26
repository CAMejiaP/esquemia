import type { ContenidoDiagrama, Relacion, Tabla } from '../diagrama.ts';
import type { MotorSql } from '../tipos.ts';
import { puedeFaltarPareja } from '../vistas.ts';
import { consultaDeVista, FIN_FROM } from './consulta.ts';
import type { Tramo } from './firma.ts';
import { nombreEscrito } from './palabras.ts';
import { palabra, piezasDeCodigo, signo } from './piezas.ts';

/** De qué tablas lee una vista escrita a mano, y cómo cambiarlas en su texto. */

export interface TablasDeVista {
  base: { nombre: string; alias: string; tabla: string | undefined } & Tramo;
  uniones: ({ nombre: string; alias: string; tabla: string | undefined } & Tramo)[];
  /** Dónde termina el FROM: ahí se suma otra tabla. */
  fin: number;
}

const DE_UNION = /^(LEFT|RIGHT|FULL|INNER|OUTER|CROSS|NATURAL|STRAIGHT_JOIN)$/;

export function leerTablasDeVista(
  motor: MotorSql,
  c: ContenidoDiagrama,
  sql: string,
): TablasDeVista | null {
  const consulta = consultaDeVista(motor, c, sql);
  if (!consulta) return null;
  const { piezas, suyas, fuentes } = consulta;
  const [primera] = fuentes;
  const pieza = primera && piezas[primera.pieza];
  if (!primera || !pieza) return null;
  // Una subconsulta en el FROM no es una tabla que se pueda elegir.
  if (
    !/^(FROM|ONLY)$/.test(palabra(piezas[primera.pieza - 1])) &&
    !signo(piezas[primera.pieza - 1], '.')
  )
    return null;
  const desde = suyas.indexOf(primera.pieza);
  const inicios: number[] = [];
  let ultima = suyas.length - 1;
  for (let n = desde + 1; n < suyas.length; n++) {
    const p = piezas[suyas[n] as number];
    const w = palabra(p);
    if (FIN_FROM.test(w) || /^(UNION|EXCEPT|INTERSECT|MINUS|WITH)$/.test(w) || signo(p, ';')) {
      ultima = n - 1;
      break;
    }
    if (w !== 'JOIN') continue;
    let m = n;
    while (DE_UNION.test(palabra(piezas[suyas[m - 1] ?? -1]))) m--;
    inicios.push(m);
  }
  const hastaDe = (n: number) => piezas[suyas[n] ?? -1]?.hasta ?? sql.length;
  const uniones = inicios.flatMap((n, k) => {
    const fin = (inicios[k + 1] ?? ultima + 1) - 1;
    const f = fuentes.find((x) => {
      const donde = suyas.indexOf(x.pieza);
      return donde > n && donde <= fin;
    });
    if (!f) return [];
    return [
      {
        nombre: f.nombre,
        alias: f.alias,
        tabla: f.tabla,
        desde: hastaDe(n - 1),
        hasta: hastaDe(fin),
      },
    ];
  });
  return {
    base: {
      nombre: primera.nombre,
      alias: primera.alias,
      tabla: primera.tabla,
      desde: pieza.desde,
      hasta: pieza.hasta,
    },
    uniones,
    fin: hastaDe(ultima),
  };
}

/** Lee de otra tabla. Lo que decía `vieja.campo` pasa a decir `nueva.campo`. */
export function cambiarBaseDeVista(
  motor: MotorSql,
  c: ContenidoDiagrama,
  sql: string,
  nombre: string,
): string {
  const leida = leerTablasDeVista(motor, c, sql);
  if (!leida || !nombre) return sql;
  const { base } = leida;
  const escrito = nombreEscrito(motor, nombre);
  const cambios: Tramo[] = [base];
  if (base.alias === base.nombre) {
    const piezas = piezasDeCodigo(motor, sql);
    piezas.forEach((p, i) => {
      const suya = p.valor.toLowerCase() === base.nombre.toLowerCase() && p.desde !== base.desde;
      if (suya && p.clase !== 'texto' && signo(piezas[i + 1], '.') && !signo(piezas[i - 1], '.')) {
        cambios.push(p);
      }
    });
  }
  return cambios
    .sort((a, b) => b.desde - a.desde)
    .reduce((x, t) => x.slice(0, t.desde) + escrito + x.slice(t.hasta), sql);
}

/** Las tablas que se pueden sumar a la vista, por las relaciones del diagrama. */
export function unionesDeVista(
  c: ContenidoDiagrama,
  leida: TablasDeVista,
): { relacion: Relacion; tabla: Tabla }[] {
  const dentro = new Set([leida.base, ...leida.uniones].flatMap((x) => x.tabla ?? []));
  return c.relaciones.flatMap((relacion) => {
    if (dentro.has(relacion.origen) === dentro.has(relacion.destino)) return [];
    const otra = dentro.has(relacion.origen) ? relacion.destino : relacion.origen;
    const tabla = c.tablas.find((t) => t.id === otra);
    return tabla ? [{ relacion, tabla }] : [];
  });
}

export function sumarTablaAVista(
  motor: MotorSql,
  c: ContenidoDiagrama,
  sql: string,
  id: string,
): string {
  const leida = leerTablasDeVista(motor, c, sql);
  const union = leida && unionesDeVista(c, leida).find((x) => x.relacion.id === id);
  if (!union) return sql;
  const { relacion: r, tabla } = union;
  const aliasDe = (t: string) =>
    [leida.base, ...leida.uniones].find((x) => x.tabla === t)?.alias ?? tabla.nombre;
  const de = (t: string, campo: string) => {
    const suyo = c.tablas.find((x) => x.id === t)?.campos.find((x) => x.id === campo);
    return `${nombreEscrito(motor, aliasDe(t))}.${nombreEscrito(motor, suyo?.nombre ?? '')}`;
  };
  const pares = r.pares.map((p) => `${de(r.destino, p.destino)} = ${de(r.origen, p.origen)}`);
  const clase = puedeFaltarPareja(c, r, tabla.id) ? 'LEFT JOIN' : 'JOIN';
  const nueva = `\n${clase} ${nombreEscrito(motor, tabla.nombre)} ON ${pares.join(' AND ')}`;
  return sql.slice(0, leida.fin) + nueva + sql.slice(leida.fin);
}

export function quitarTablaDeVista(
  motor: MotorSql,
  c: ContenidoDiagrama,
  sql: string,
  cual: number,
): string {
  const union = leerTablasDeVista(motor, c, sql)?.uniones[cual];
  return union ? sql.slice(0, union.desde) + sql.slice(union.hasta) : sql;
}
