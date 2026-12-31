import {
  type ContenidoDiagrama,
  type FotoBase,
  type Motor,
  nombreMotor,
  type ResultadoEnsayo,
} from '@esquemia/nucleo';
import { useEffect, useRef, useState } from 'react';
import { pedir } from '../api.ts';
import { seRevisa } from '../revisar/leer.ts';
import { type RevisionTodo, revisarTodo } from '../revisar/todo.ts';
import { useSesion } from '../sesion.tsx';
import { enNavegador, ensayarAqui, versionAqui } from './probar.ts';

export type EstadoEnsayo =
  | { tipo: 'quieto' }
  | { tipo: 'sin motor' }
  | { tipo: 'corriendo' }
  /** Con qué script y con qué lectura se ensayó: si algo ya es otro, el resultado no sirve. */
  | { tipo: 'listo'; resultado: ResultadoEnsayo; script: string; de: string }
  /** Con un motor que aquí no se ejecuta: lo que se encontró al leerlo. */
  | { tipo: 'revisado'; revision: RevisionTodo; script: string }
  | { tipo: 'error'; mensaje: string };

/** Ensaya un script en una base de usar y tirar: en la página, o en el servidor. */
export function useEnsayo(diagrama: number, motor: Motor) {
  const { motoresDePrueba } = useSesion();
  // Si la instalación tiene un motor de prueba, es de la versión que eligió quien la administra.
  const aqui = enNavegador(motor) && !motoresDePrueba.includes(motor);
  const [estado, setEstado] = useState<EstadoEnsayo>({ tipo: 'quieto' });
  const corriendo = useRef<AbortController>(null);
  // Al cerrar el script no queda nada corriendo.
  useEffect(() => () => corriendo.current?.abort(), []);

  /** Hace algo que se puede detener. Lo que se había empezado antes ya no cuenta. */
  const hacer = async <T>(
    trabajo: (señal: AbortSignal) => Promise<T>,
    alTerminar: (x: T) => EstadoEnsayo,
  ): Promise<T | null> => {
    corriendo.current?.abort();
    const cancelar = new AbortController();
    corriendo.current = cancelar;
    setEstado({ tipo: 'corriendo' });
    try {
      const resultado = await trabajo(cancelar.signal);
      if (cancelar.signal.aborted) return null;
      setEstado(alTerminar(resultado));
      return resultado;
    } catch (e) {
      if (!cancelar.signal.aborted) setEstado({ tipo: 'error', mensaje: (e as Error).message });
      return null;
    }
  };

  /** Sin `foto` se ensaya el script que crea todo. */
  const ensayar = async (
    foto: FotoBase | undefined,
    despues: ContenidoDiagrama,
    script: string,
    de = '',
  ): Promise<ResultadoEnsayo | null> => {
    if (!aqui && !motoresDePrueba.includes(motor)) {
      setEstado({ tipo: 'sin motor' });
      return null;
    }
    const pedido = { motor, ...(foto && { foto }), despues };
    return hacer(
      (señal) =>
        aqui
          ? ensayarAqui(pedido, señal)
          : pedir<ResultadoEnsayo>('POST', `/diagramas/${diagrama}/ensayar`, pedido, señal),
      (resultado) => ({ tipo: 'listo', resultado, script, de }),
    );
  };
  const revisar = (c: ContenidoDiagrama, script: string) =>
    hacer(
      (señal) => revisarTodo(diagrama, motor, c, script, señal),
      (revision) => ({ tipo: 'revisado', revision, script }),
    );
  const detener = () => {
    corriendo.current?.abort();
    setEstado({ tipo: 'quieto' });
  };
  return {
    estado,
    ensayar,
    revisar,
    detener,
    /** En qué se ejecuta. */
    version: aqui ? versionAqui(motor) : nombreMotor(motor),
    /** Aquí no hay dónde ejecutarlo, pero sí se puede leer. */
    soloRevisa: seRevisa(motor) && !motoresDePrueba.includes(motor),
  };
}
