import type { ContenidoDiagrama, Diagrama } from '@esquemia/nucleo';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ErrorPeticion, pedir } from '../api.ts';

export type EstadoGuardado =
  { tipo: 'guardado' | 'guardando' | 'conflicto' } | { tipo: 'error'; mensaje: string };

const ESPERA = 800;

/** Guardados que siguen en camino al salir del editor, para no abrir antes una versión vieja. */
const enCamino = new Map<number, Promise<void>>();
export const esperarGuardado = (id: number) => enCamino.get(id) ?? Promise.resolve();

/** Guarda el contenido poco después de cada cambio, de uno en uno. */
export function useGuardado(diagrama: Diagrama, contenido: ContenidoDiagrama) {
  const { id } = diagrama;
  const [estado, setEstado] = useState<EstadoGuardado>({ tipo: 'guardado' });
  const actual = useRef(contenido);
  const guardado = useRef(contenido);
  const revision = useRef(diagrama.revision);
  const enConflicto = useRef(false);
  actual.current = contenido;

  const guardar = useCallback((): Promise<void> => {
    const previo = enCamino.get(id);
    if (previo) return previo;
    if (actual.current === guardado.current || enConflicto.current) return Promise.resolve();
    const trabajo = (async () => {
      try {
        while (actual.current !== guardado.current && !enConflicto.current) {
          const enviado = actual.current;
          setEstado({ tipo: 'guardando' });
          const r = await pedir<{ revision: number }>('PUT', `/diagramas/${id}/contenido`, {
            revision: revision.current,
            contenido: enviado,
          });
          revision.current = r.revision;
          guardado.current = enviado;
        }
        if (!enConflicto.current) setEstado({ tipo: 'guardado' });
      } catch (e) {
        if (e instanceof ErrorPeticion && e.estado === 409) {
          enConflicto.current = true;
          setEstado({ tipo: 'conflicto' });
        } else {
          setEstado({ tipo: 'error', mensaje: (e as Error).message });
        }
      } finally {
        enCamino.delete(id);
      }
    })();
    enCamino.set(id, trabajo);
    return trabajo;
  }, [id]);

  useEffect(() => {
    if (enConflicto.current) return;
    if (contenido === guardado.current) {
      // Deshacer puede volver justo a lo guardado.
      if (!enCamino.has(id)) setEstado({ tipo: 'guardado' });
      return;
    }
    setEstado({ tipo: 'guardando' });
    const espera = setTimeout(guardar, ESPERA);
    return () => clearTimeout(espera);
  }, [contenido, guardar, id]);

  useEffect(() => {
    const avisar = (evento: BeforeUnloadEvent) => {
      if (actual.current !== guardado.current) evento.preventDefault();
    };
    window.addEventListener('beforeunload', avisar);
    return () => {
      window.removeEventListener('beforeunload', avisar);
      guardar();
    };
  }, [guardar]);

  /** Tras un conflicto, guarda esta versión encima de la otra. */
  const conservarEsta = async () => {
    try {
      revision.current = (await pedir<Diagrama>('GET', `/diagramas/${id}`)).revision;
      enConflicto.current = false;
      await guardar();
    } catch {
      // Sin conexión: el aviso del conflicto sigue ahí para volver a intentarlo.
    }
  };

  /** Tras un conflicto, olvida los cambios de esta pestaña para poder abrir la otra versión. */
  const descartar = () => {
    guardado.current = actual.current;
  };

  return { estado, guardar, conservarEsta, descartar };
}
