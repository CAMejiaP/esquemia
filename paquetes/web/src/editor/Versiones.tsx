import { type ContenidoDiagrama, versionesMinimas } from '@esquemia/nucleo';
import { useDeferredValue, useMemo } from 'react';
import { useEditor } from './contexto.ts';

/** Lo que no funciona en todas las versiones del motor. Solo aparece si el diagrama lo usa. */
export function Versiones() {
  const { motor, contenido } = useEditor();
  const diferido = useDeferredValue<ContenidoDiagrama>(contenido);
  const minimas = useMemo(() => versionesMinimas(motor, diferido), [motor, diferido]);
  return minimas.map((v) => (
    <p key={v.mensaje} className="nota">
      {v.mensaje}
    </p>
  ));
}
