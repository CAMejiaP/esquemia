import type { Color, ContenidoDiagrama, Tabla } from './diagrama.ts';

/** Los de lo que se descarga. Siempre es el tema claro: suele acabar en un documento o impreso. */
export const COLOR_IMPRESO: Record<Color, string> = {
  verde: '#0b7a65',
  azul: '#2468a8',
  violeta: '#6a47b3',
  rosa: '#b03378',
  rojo: '#b52f27',
  naranja: '#b0550f',
  amarillo: '#8a6900',
  gris: '#5c6b67',
};

/** Medidas de una tabla dibujada. El editor, el orden automático y la imagen usan las mismas. */
export const ANCHO_TABLA = 240;
export const ALTO_TITULO = 30;
export const ALTO_CAMPO = 22;

export interface Caja {
  x: number;
  y: number;
  ancho: number;
  alto: number;
}

export const cajaTabla = (t: Tabla): Caja => ({
  x: t.x,
  y: t.y,
  ancho: ANCHO_TABLA,
  alto: ALTO_TITULO + t.campos.length * ALTO_CAMPO,
});

/** Todo lo que se dibuja encima de las áreas. Las vistas, funciones y demás no se dibujan. */
export const cajasDe = (c: ContenidoDiagrama): (Caja & { id: string })[] => [
  ...c.tablas.map((t) => ({ id: t.id, ...cajaTabla(t) })),
  ...(c.notas ?? []),
];

export const cajaDe = (c: ContenidoDiagrama, id: string): Caja | undefined =>
  c.areas?.find((a) => a.id === id) ?? cajasDe(c).find((x) => x.id === id);

/** Un diagrama en el que todavía no hay nada. */
export const esVacio = (c: ContenidoDiagrama) =>
  ![c.tablas, c.areas, c.notas, c.objetos, c.tipos].some((x) => x?.length);

/** No hay nada que dibujar, aunque pueda tener vistas o funciones. */
export const sinDibujo = (c: ContenidoDiagrama) =>
  ![c.tablas, c.areas, c.notas].some((x) => x?.length);

export const seTocan = (a: Caja, b: Caja) =>
  a.x < b.x + b.ancho && b.x < a.x + a.ancho && a.y < b.y + b.alto && b.y < a.y + a.alto;

/** Un elemento está en un área si su centro lo está. */
export function contiene(area: Caja, elemento: Caja): boolean {
  const x = elemento.x + elemento.ancho / 2;
  const y = elemento.y + elemento.alto / 2;
  return x > area.x && x < area.x + area.ancho && y > area.y && y < area.y + area.alto;
}

/** El área en la que está un elemento. Si hay varias encimadas, la más pequeña. */
export const areaDe = <A extends Caja>(areas: readonly A[], elemento: Caja): A | undefined =>
  areas.filter((a) => contiene(a, elemento)).sort((a, b) => a.ancho * a.alto - b.ancho * b.alto)[0];

const AIRE = 30;

/** Dónde cabe otra tabla dentro de un área, y el alto que necesita para que quepa. */
export function sitioEnArea(area: Caja, tablas: Caja[], alto: number) {
  const libre = (x: number, y: number) =>
    !tablas.some((t) =>
      seTocan(t, { x: x - 20, y: y - 20, ancho: ANCHO_TABLA + 40, alto: alto + 40 }),
    );
  const primero = area.y + AIRE + 20;
  const abajo = Math.max(primero, ...tablas.map((t) => t.y + t.alto + AIRE));
  for (let y = primero; y <= abajo; y += 10) {
    for (let x = area.x + AIRE; x + ANCHO_TABLA + AIRE <= area.x + area.ancho; x += 10) {
      const cabe = y + alto + AIRE <= area.y + area.alto;
      if ((cabe || y + 10 > abajo) && libre(x, y)) {
        return { x, y, alto: Math.max(area.alto, y + alto + AIRE - area.y) };
      }
    }
  }
  return { x: area.x + AIRE, y: abajo, alto: Math.max(area.alto, abajo + alto + AIRE - area.y) };
}

/** La caja más pequeña que las cubre a todas, con un margen. */
export function envolver(cajas: Caja[], margen = 0): Caja {
  const x = Math.min(...cajas.map((c) => c.x)) - margen;
  const y = Math.min(...cajas.map((c) => c.y)) - margen;
  return {
    x,
    y,
    ancho: Math.max(...cajas.map((c) => c.x + c.ancho)) + margen - x,
    alto: Math.max(...cajas.map((c) => c.y + c.alto)) + margen - y,
  };
}

/** Lado por el que sale la línea de cada tabla, para que no cruce la suya. */
export function ladosRelacion(xOrigen: number, xDestino: number) {
  const separadas = Math.abs(xOrigen - xDestino) > ANCHO_TABLA;
  return {
    origen: separadas && xOrigen > xDestino ? 'izq' : 'der',
    destino: separadas && xOrigen < xDestino ? 'izq' : 'der',
  } as const;
}

/** Altura a la que llega la línea de un campo. */
export function alturaCampo(t: Tabla, campoId: string | undefined): number {
  const i = t.campos.findIndex((c) => c.id === campoId);
  return t.y + ALTO_TITULO + (Math.max(i, 0) + 0.5) * ALTO_CAMPO;
}
