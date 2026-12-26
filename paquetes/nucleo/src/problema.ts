import type { ContenidoDiagrama } from './diagrama.ts';

export interface Problema {
  /** Un error haría fallar el script; un aviso es un consejo. */
  nivel: 'error' | 'aviso';
  mensaje: string;
  tabla?: string;
  campo?: string;
  relacion?: string;
  objeto?: string;
  /** Un tipo propio de PostgreSQL. */
  tipo?: string;
  /** La línea del texto del objeto. */
  linea?: number;
  arreglo?: { etiqueta: string; aplicar: (c: ContenidoDiagrama) => ContenidoDiagrama };
}

/** Repetidos de una lista, sin contar la primera vez que aparece cada uno. */
export function repetidos<T>(elementos: T[], clave: (x: T) => string): T[] {
  const vistos = new Set<string>();
  return elementos.filter((x) => {
    const k = clave(x);
    if (!k || vistos.has(k)) return !!k;
    vistos.add(k);
    return false;
  });
}
