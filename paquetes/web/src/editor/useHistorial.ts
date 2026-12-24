import type { ContenidoDiagrama } from '@esquemia/nucleo';
import { useCallback, useState } from 'react';

const MAXIMO = 200;

interface Historial {
  actual: ContenidoDiagrama;
  pasado: ContenidoDiagrama[];
  futuro: ContenidoDiagrama[];
  /** Escribir en un mismo campo cuenta como un solo cambio al deshacer. */
  fusion: string | null;
}

export type Cambio = (c: ContenidoDiagrama) => ContenidoDiagrama;

export function useHistorial(inicial: ContenidoDiagrama) {
  const [h, setH] = useState<Historial>({
    actual: inicial,
    pasado: [],
    futuro: [],
    fusion: null,
  });

  const aplicar = useCallback((cambio: Cambio, fusion: string | null = null) => {
    setH((h) => {
      const actual = cambio(h.actual);
      if (actual === h.actual) return h;
      const seguido = fusion !== null && fusion === h.fusion;
      return {
        actual,
        pasado: seguido ? h.pasado : [...h.pasado, h.actual].slice(-MAXIMO),
        futuro: [],
        fusion,
      };
    });
  }, []);

  const terminarFusion = useCallback(
    () => setH((h) => (h.fusion === null ? h : { ...h, fusion: null })),
    [],
  );

  const deshacer = useCallback(() => {
    setH((h) => {
      const anterior = h.pasado.at(-1);
      if (!anterior) return h;
      return {
        actual: anterior,
        pasado: h.pasado.slice(0, -1),
        futuro: [h.actual, ...h.futuro],
        fusion: null,
      };
    });
  }, []);

  const rehacer = useCallback(() => {
    setH((h) => {
      const [siguiente, ...resto] = h.futuro;
      if (!siguiente) return h;
      return { actual: siguiente, pasado: [...h.pasado, h.actual], futuro: resto, fusion: null };
    });
  }, []);

  return {
    contenido: h.actual,
    aplicar,
    terminarFusion,
    deshacer,
    rehacer,
    puedeDeshacer: h.pasado.length > 0,
    puedeRehacer: h.futuro.length > 0,
  };
}
