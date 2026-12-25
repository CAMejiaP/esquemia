import {
  ANCHO_TABLA,
  alturaCampo,
  type Color,
  ladosRelacion,
  type Motor,
  type Relacion,
  type Tabla,
  type TipoRelacion,
  tr,
} from '@esquemia/nucleo';
import { getSmoothStepPath, Position } from '@xyflow/react';

/** Cómo se dibuja una relación. El lienzo y la imagen usan lo mismo. */

const EN_SQL = {
  'uno-uno': { color: 'azul', texto: '1:1' },
  'uno-muchos': { color: 'verde', texto: '1:N' },
  'muchos-muchos': { color: 'naranja', texto: 'N:M' },
} as const;

/** Cada tipo tiene su color y su texto, para distinguirlos de un vistazo. */
const DISENO = {
  mysql: EN_SQL,
  postgresql: EN_SQL,
  // Una referencia es una flecha hacia el documento cuyo _id se guarda.
  mongodb: {
    'uno-uno': { color: 'azul', texto: 'única' },
    'uno-muchos': { color: 'verde', texto: '_id' },
    'muchos-muchos': { color: 'naranja', texto: '[_id]' },
  },
} as const satisfies Record<Motor, Record<TipoRelacion, { color: Color; texto: string }>>;

export function diseno(motor: Motor, tipo: TipoRelacion): { color: Color; texto: string } {
  const { color, texto } = DISENO[motor][tipo];
  return { color, texto: texto === 'única' ? tr(texto) : texto };
}

/** Una relación opcional va en línea cortada. */
export const CORTADA = '6 5';

/** Tramo recto de una relación al salir de su tabla, donde cabe la burbuja. */
const SEPARACION = 40;

export const etiqueta = (texto: string) => ({
  ancho: Math.max(34, 12 + texto.length * 7),
  alto: 20,
});

/** Punta de flecha que toca la tabla, y punto del que sale una referencia. */
export function flecha({ x, y, lado }: Punta) {
  const hacia = lado === Position.Left ? -1 : 1;
  return `M${x + 5 * hacia} ${y}l${14 * hacia} -8v16z`;
}
export const salida = ({ x, y, lado }: Punta) => ({
  cx: x + (lado === Position.Left ? -11 : 11),
  cy: y,
  r: 5,
});

/** Centro y medidas de la burbuja 1, N o 0..1. */
export function burbuja(x: number, y: number, lado: Position, texto: string) {
  const ancho = texto.length > 1 ? 32 : 20;
  const afuera = 7 + ancho / 2;
  return { x: lado === Position.Left ? x - afuera : x + afuera, y, ancho, alto: 20 };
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
