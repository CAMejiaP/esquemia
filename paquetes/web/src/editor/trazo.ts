import {
  ANCHO_TABLA,
  alturaCampo,
  buscarTabla,
  type Caja,
  type ContenidoDiagrama,
  cajaTabla,
  ladosRelacion,
  type Motor,
  madresDe,
  type Relacion,
  type Tabla,
  type TipoRelacion,
  tr,
} from '@esquemia/nucleo';
import { getSmoothStepPath, Position } from '@xyflow/react';

/** Cómo se dibuja una relación. El lienzo, su tarjeta y la imagen usan lo mismo. */

const EN_SQL = { 'uno-uno': '1:1', 'uno-muchos': '1:N', 'muchos-muchos': 'N:M' } as const;
/** Una referencia es una flecha hacia el documento cuyo _id se guarda. */
const EN_MONGO = { 'uno-uno': 'única', 'uno-muchos': '_id', 'muchos-muchos': '[_id]' } as const;

/** El tipo en una palabra. */
export function textoDeTipo(motor: Motor, tipo: TipoRelacion): string {
  const texto = (motor === 'mongodb' ? EN_MONGO : EN_SQL)[tipo];
  return texto === 'única' ? tr(texto) : texto;
}

/** Una relación opcional va en línea cortada. */
export const CORTADA = '6 5';

/** Tramo recto de una relación al salir de su tabla, donde cabe la pata de gallo. */
const SEPARACION = 32;

export const etiqueta = (texto: string) => ({
  ancho: Math.max(34, 12 + texto.length * 7),
  alto: 20,
});

const afuera = (lado: Position) => (lado === Position.Left ? -1 : 1);

/** Punta de flecha que toca la tabla, y punto del que sale una referencia. */
export const flecha = ({ x, y, lado }: Punta) => `M${x} ${y}l${11 * afuera(lado)} -5.5v11z`;
export const salida = ({ x, y, lado }: Punta) => ({ cx: x + 4 * afuera(lado), cy: y, r: 3.5 });

export type Cuantos = 'uno' | 'cero-uno' | 'muchos';

/** Pata de gallo: dos rayas es uno, raya y círculo es uno o ninguno, y tres dedos es muchos. */
export function pata({ x, y, lado }: Punta, cuantos: Cuantos) {
  const h = afuera(lado);
  const raya = (d: number) => `M${x + d * h} ${y - 5}v10`;
  if (cuantos === 'muchos')
    return { rayas: `M${x} ${y - 6}L${x + 12 * h} ${y}L${x} ${y + 6}${raya(16)}` };
  return cuantos === 'uno'
    ? { rayas: raya(7) + raya(11) }
    : { rayas: raya(7), circulo: { cx: x + 14 * h, cy: y, r: 3.5 } };
}

export interface Punta {
  x: number;
  y: number;
  lado: Position;
}

export function camino(a: Punta, b: Punta) {
  const [linea, x, y] = getSmoothStepPath({
    sourceX: a.x,
    sourceY: a.y,
    sourcePosition: a.lado,
    targetX: b.x,
    targetY: b.y,
    targetPosition: b.lado,
    borderRadius: 10,
    offset: SEPARACION,
  });
  return { linea, x, y };
}

const PUNTA = 13;
/** La mitad de la franja con el nombre de una tabla. */
const NOMBRE = 15;

/** La línea que va de una tabla a aquella de la que hereda, con un triángulo vacío en esta. */
export function trazoHerencia(hija: Caja, madre: Caja): { linea: string; punta: string } {
  const [x1, x2] = [hija, madre].map((c) => c.x + c.ancho / 2) as [number, number];
  const [bajoHija, bajoMadre] = [hija.y + hija.alto, madre.y + madre.alto];
  // Con espacio entre las dos va de costado, a la altura de los nombres: no cruza otras hijas.
  const derecha = hija.x >= madre.x + madre.ancho + 60;
  if (derecha || hija.x + hija.ancho + 60 <= madre.x) {
    const h = derecha ? 1 : -1;
    const borde = derecha ? madre.x + madre.ancho : madre.x;
    const [y1, y2] = [hija.y + NOMBRE, madre.y + NOMBRE];
    return {
      linea: `M${derecha ? hija.x : hija.x + hija.ancho} ${y1}H${borde + 34 * h}V${y2}H${borde + PUNTA * h}`,
      punta: `M${borde} ${y2}l${PUNTA * h} -8v16z`,
    };
  }
  if (bajoHija + 2 * PUNTA <= madre.y) {
    const medio = Math.max(madre.y - 34, bajoHija + 6);
    return {
      linea: `M${x1} ${bajoHija}V${medio}H${x2}V${madre.y - PUNTA}`,
      punta: `M${x2} ${madre.y}l8 ${-PUNTA}h-16z`,
    };
  }
  // Las hijas de una misma tabla comparten el tramo del medio. Si se tapan a lo alto, va por debajo.
  const abajo = hija.y >= bajoMadre + 2 * PUNTA;
  const medio = abajo ? Math.min(bajoMadre + 34, hija.y - 6) : Math.max(bajoHija, bajoMadre) + 34;
  return {
    linea: `M${x1} ${abajo ? hija.y : bajoHija}V${medio}H${x2}V${bajoMadre + PUNTA}`,
    punta: `M${x2} ${bajoMadre}l8 ${PUNTA}h-16z`,
  };
}

/** Cada tabla con las que hereda, y dónde está cada una. */
export const herencias = (c: ContenidoDiagrama, cajaDe: (t: Tabla) => Caja = cajaTabla) =>
  c.tablas.flatMap((hija) =>
    madresDe(hija).flatMap((id) => {
      const madre = buscarTabla(c, id);
      if (!madre) return [];
      const ids = [hija.id, madre.id];
      return [{ id: ids.join(), ids, ...trazoHerencia(cajaDe(hija), cajaDe(madre)) }];
    }),
  );

export function trazo(origen: Tabla, destino: Tabla, r: Relacion) {
  const [par] = r.pares;
  const lados = ladosRelacion(origen.x, destino.x);
  const punta = (t: Tabla, lado: 'izq' | 'der', campoId: string | undefined): Punta => ({
    x: lado === 'izq' ? t.x : t.x + ANCHO_TABLA,
    y: alturaCampo(t, campoId),
    lado: lado === 'izq' ? Position.Left : Position.Right,
  });
  const a = punta(origen, lados.origen, par?.origen);
  const b = punta(destino, lados.destino, par?.destino);
  return { a, b, ...camino(a, b) };
}
