import type { ContenidoDiagrama, FotoBase, Motor, ResultadoEnsayo } from '@esquemia/nucleo';
import { useEffect, useRef, useState } from 'react';
import { pedir } from '../api.ts';
import { useSesion } from '../sesion.tsx';
import { enNavegador, ensayarAqui } from './probar.ts';

export type EstadoEnsayo =
  | { tipo: 'quieto' }
  | { tipo: 'sin motor' }
  | { tipo: 'corriendo' }
  /** Con qué script y con qué lectura se ensayó: si algo ya es otro, el resultado no sirve. */
  | { tipo: 'listo'; resultado: ResultadoEnsayo; script: string; de: string }
  | { tipo: 'error'; mensaje: string };

/** Ensaya un script de cambios en una base de usar y tirar: en la página, o en el servidor. */
export function useEnsayo(diagrama: number, motor: Motor) {
  const { motoresDePrueba } = useSesion();
  // Si la instalación tiene un motor de prueba, es de la versión que eligió quien la administra.
  const aqui = enNavegador(motor) && !motoresDePrueba.includes(motor);
  const [estado, setEstado] = useState<EstadoEnsayo>({ tipo: 'quieto' });
  const corriendo = useRef<AbortController>(null);
  // Al cerrar el script no queda nada corriendo.
  useEffect(() => () => corriendo.current?.abort(), []);

  const ensayar = async (
    foto: FotoBase,
    despues: ContenidoDiagrama,
    script: string,
    de: string,
  ): Promise<ResultadoEnsayo | null> => {
    if (!aqui && !motoresDePrueba.includes(motor)) {
      setEstado({ tipo: 'sin motor' });
      return null;
    }
    corriendo.current?.abort();
    const cancelar = new AbortController();
    corriendo.current = cancelar;
    setEstado({ tipo: 'corriendo' });
    try {
      const pedido = { motor, foto, despues };
      const resultado = aqui
        ? await ensayarAqui(pedido, cancelar.signal)
        : await pedir<ResultadoEnsayo>(
            'POST',
            `/diagramas/${diagrama}/ensayar`,
            pedido,
            cancelar.signal,
          );
      if (cancelar.signal.aborted) return null;
      setEstado({ tipo: 'listo', resultado, script, de });
      return resultado;
    } catch (e) {
      if (!cancelar.signal.aborted) setEstado({ tipo: 'error', mensaje: (e as Error).message });
      return null;
    }
  };
  const detener = () => {
    corriendo.current?.abort();
    setEstado({ tipo: 'quieto' });
  };
  return { estado, ensayar, detener };
}
