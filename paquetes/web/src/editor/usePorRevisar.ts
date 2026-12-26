import type { ResumenPropuesta } from '@esquemia/nucleo';
import { useCallback, useEffect, useState } from 'react';
import { EN_DEMO, pedir } from '../api.ts';

/** Las propuestas de otras personas para este diagrama que le toca revisar a quien lo ve. */
export function usePorRevisar(proyecto: number, diagrama: number) {
  const [porRevisar, setPorRevisar] = useState<ResumenPropuesta[]>([]);
  const mirar = useCallback(async () => {
    if (EN_DEMO) return;
    try {
      const todas = await pedir<ResumenPropuesta[]>('GET', `/proyectos/${proyecto}/propuestas`);
      setPorRevisar(
        todas.filter((p) => p.diagrama.id === diagrama && p.teToca && p.estado === 'revision'),
      );
    } catch {
      // Es un aviso: sin él, el editor sirve igual.
    }
  }, [proyecto, diagrama]);
  useEffect(() => {
    mirar();
    window.addEventListener('focus', mirar);
    return () => window.removeEventListener('focus', mirar);
  }, [mirar]);
  return { porRevisar, mirar };
}
