import type { Color, ContenidoDiagrama } from './diagrama.ts';
import {
  ANCHO_TABLA,
  alturaCampo,
  type Caja,
  cajaTabla,
  envolver,
  ladosRelacion,
} from './geometria.ts';

type CajaColor = Caja & { color: Color };

/** Lo justo para reconocer un diagrama de un vistazo, sin mandar todo su contenido. */
export interface Miniatura {
  marco: Caja;
  areas: CajaColor[];
  tablas: CajaColor[];
  /** Puntos de cada relación: x1, y1, x2, y2. */
  lineas: [number, number, number, number][];
}

/** Con más tablas ya no se distinguen en una tarjeta. */
const MAXIMO = 80;

export function crearMiniatura(c: ContenidoDiagrama): Miniatura | null {
  if (!c.tablas.length) return null;
  const visibles = new Map(c.tablas.slice(0, MAXIMO).map((t) => [t.id, t]));
  const tablas = [...visibles.values()].map((t) => ({ ...cajaTabla(t), color: t.color }));
  const areas = (c.areas ?? [])
    .slice(0, MAXIMO)
    .map(({ x, y, ancho, alto, color }) => ({ x, y, ancho, alto, color }));
  const lineas = c.relaciones.flatMap((r): Miniatura['lineas'] => {
    const origen = visibles.get(r.origen);
    const destino = visibles.get(r.destino);
    if (!origen || !destino) return [];
    const lados = ladosRelacion(origen.x, destino.x);
    const [par] = r.pares;
    return [
      [
        origen.x + (lados.origen === 'der' ? ANCHO_TABLA : 0),
        alturaCampo(origen, par?.origen),
        destino.x + (lados.destino === 'der' ? ANCHO_TABLA : 0),
        alturaCampo(destino, par?.destino),
      ],
    ];
  });
  return { marco: envolver([...tablas, ...areas], 40), areas, tablas, lineas };
}
