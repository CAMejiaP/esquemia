import {
  type ContenidoDiagrama,
  cambiosMenores,
  conMarcas,
  type Diferencia,
  juntar,
  type Motor,
  mismaEstructura,
  type Original,
} from '@esquemia/nucleo';
import { useDeferredValue, useMemo, useRef } from 'react';
import type { Marcas } from '../editor/contexto.ts';
import { conDetalle } from './conDetalle.ts';
import { tambienCambia } from './estado.tsx';

/**
 * Con más tablas, comparar antes de dibujar cada tecla se notaría: se compara después, y en el lienzo se
 * marca lo que cambia sin pintar lo que se quita, que iría atrasado.
 */
const TABLAS_AL_MOMENTO = 100;

export interface CambiosPropuesta {
  cambios: Diferencia[];
  /** Lo que también cambia y no sale en la lista, dicho en una frase. */
  menores: string;
  vacia: boolean;
  /** Cambió lo mismo que alguien ya cambió en el original. */
  choca: boolean;
  /** Para el lienzo: qué le pasa a cada cosa, y el diagrama con lo que se quita. */
  marcado: { contenido: ContenidoDiagrama | null; marcas: Marcas } | null;
}

const NADA: CambiosPropuesta = {
  cambios: [],
  menores: '',
  vacia: true,
  choca: false,
  marcado: null,
};

const igualesMarcas = (a: Marcas, b: Marcas) =>
  a.size === b.size &&
  [...a].every(([id, x]) => {
    const y = b.get(id);
    return y?.marca === x.marca && y.antes === x.antes;
  });

/** Lo que lleva cambiado la copia que se está editando. */
export function useCambiosPropuesta(
  motor: Motor,
  original: Original | null | undefined,
  actual: ContenidoDiagrama,
): CambiosPropuesta {
  const diferido = useDeferredValue(actual);
  const grande = actual.tablas.length > TABLAS_AL_MOMENTO;
  const contenido = grande ? diferido : actual;
  const previas = useRef<Marcas>(new Map());
  return useMemo(() => {
    if (!original) return NADA;
    const { partida } = original;
    const antes = partida ?? original.contenido;
    if (mismaEstructura(antes, contenido)) return NADA;
    const { cambios, marcas, contenido: conQuitado } = conMarcas(motor, antes, contenido);
    const nuevas = conDetalle(marcas, cambios, antes, contenido);
    // Si no cambian, las tablas no se vuelven a dibujar con cada letra.
    if (!igualesMarcas(previas.current, nuevas)) previas.current = nuevas;
    return {
      cambios,
      menores: tambienCambia(cambiosMenores(motor, antes, contenido)),
      vacia: false,
      choca: !!partida && juntar(motor, partida, original.contenido, contenido).choques.length > 0,
      marcado: { contenido: grande ? null : conQuitado, marcas: previas.current },
    };
  }, [motor, original, contenido, grande]);
}
