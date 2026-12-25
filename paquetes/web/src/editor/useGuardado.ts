import type { ContenidoDiagrama, Diagrama } from '@esquemia/nucleo';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ErrorPeticion, pedir } from '../api.ts';

export type EstadoGuardado =
  { tipo: 'guardado' | 'guardando' | 'conflicto' } | { tipo: 'error'; mensaje: string };

const ESPERA = 800;

/** Guardados que siguen en camino al salir del editor, para no abrir antes una versión vieja. */
const enCamino = new Map<number, Promise<boolean>>();
export const esperarGuardado = (id: number) => enCamino.get(id) ?? Promise.resolve(true);

/** Guarda el contenido poco después de cada cambio, de uno en uno. */
export function useGuardado(diagrama: Diagrama, contenido: ContenidoDiagrama) {
  const { id } = diagrama;
  const [estado, setEstado] = useState<EstadoGuardado>({ tipo: 'guardado' });
  const actual = useRef(contenido);
  const guardado = useRef(contenido);
  const revision = useRef(diagrama.revision);
  const enConflicto = useRef(false);
  const aparte = useRef(false);
  actual.current = contenido;

  /** Dice si ya no queda nada sin guardar. */
  const guardar = useCallback((): Promise<boolean> => {
    const previo = enCamino.get(id);
    if (previo) return previo;
    if (enConflicto.current) return Promise.resolve(false);
    if (actual.current === guardado.current) return Promise.resolve(true);
    const trabajo = (async () => {
      try {
        while (actual.current !== guardado.current && !enConflicto.current) {
          const enviado = actual.current;
          setEstado({ tipo: 'guardando' });
          const r = await pedir<{ revision: number }>('PUT', `/diagramas/${id}/contenido`, {
            revision: revision.current,
            contenido: enviado,
            aparte: aparte.current,
          });
          aparte.current = false;
          revision.current = r.revision;
          guardado.current = enviado;
        }
        if (!enConflicto.current) setEstado({ tipo: 'guardado' });
        return !enConflicto.current;
      } catch (e) {
        if (e instanceof ErrorPeticion && e.estado === 409) {
          enConflicto.current = true;
          setEstado({ tipo: 'conflicto' });
        } else {
          setEstado({ tipo: 'error', mensaje: (e as Error).message });
        }
        return false;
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

  /** Lo próximo que se guarde no reemplaza en el historial a lo que había. */
  const separar = () => {
    aparte.current = true;
  };

  /** Tras un conflicto, guarda esta versión encima de la otra, que queda en el historial. */
  const conservarEsta = async () => {
    try {
      revision.current = (await pedir<Diagrama>('GET', `/diagramas/${id}`)).revision;
      enConflicto.current = false;
      separar();
      await guardar();
    } catch {
      // Sin conexión: el aviso del conflicto sigue ahí para volver a intentarlo.
    }
  };

  /** Tras un conflicto, olvida los cambios de esta pestaña para poder abrir la otra versión. */
  const descartar = () => {
    guardado.current = actual.current;
  };

  return { estado, guardar, separar, conservarEsta, descartar };
}
