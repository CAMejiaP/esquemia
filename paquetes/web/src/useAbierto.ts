import { type Diagrama, estaAbierta, tr } from '@esquemia/nucleo';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ErrorPeticion, pedir } from './api.ts';
import { esperarGuardado } from './editor/useEnVivo.ts';
import { useSesion } from './sesion.tsx';

/** Cada cuánto se mira si cambió el diagrama del que salió la copia. */
const CADA = 30_000;

export interface Aprobada {
  id: number;
  titulo: string;
  /** Quien la aprobó, si no fue uno mismo. */
  quien?: string;
  /** Ya estaba en la base: no hay script que ejecutar. */
  enBase?: boolean;
}

const leer = async (id: number) => {
  await esperarGuardado(id);
  return pedir<Diagrama>('GET', `/diagramas/${id}`);
};

/** Un diagrama protegido se abre en la propuesta que esa persona ya tenga empezada. */
async function abrir(id: number): Promise<Diagrama> {
  const d = await leer(id);
  if (!d.miPropuesta) return d;
  try {
    const copia = await leer(d.miPropuesta);
    return copia.rol === 'lector' ? d : copia;
  } catch (e) {
    // Se terminó justo en ese momento.
    if (e instanceof ErrorPeticion && e.estado === 404) return d;
    throw e;
  }
}

/**
 * El diagrama que se ve en una dirección: él, o la copia donde esa persona lo está cambiando. Pasa de uno
 * a otra sin volver a cargar la página.
 */
export function useAbierto(id: number, recienAprobada: Aprobada | null) {
  const { actualizar } = useSesion();
  const [visto, setVisto] = useState<{ id: number; diagrama?: Diagrama; error?: Error }>();
  const [aprobada, setAprobada] = useState(recienAprobada);
  /** El que se está editando, para saber a cuál volver. */
  const editando = useRef<Diagrama | null>(null);
  /** Lo que llega tarde no reemplaza a lo más nuevo. */
  const turno = useRef(0);

  const poner = useCallback(
    (diagrama: Diagrama) => {
      turno.current++;
      editando.current = diagrama;
      setVisto({ id, diagrama });
    },
    [id],
  );

  const recargar = useCallback(async () => {
    const mio = ++turno.current;
    const antes = editando.current;
    const copia = antes?.propuesta;
    try {
      let d: Diagrama;
      try {
        d = antes ? await pedir<Diagrama>('GET', `/diagramas/${antes.id}`) : await abrir(id);
      } catch (e) {
        // Se descartó, aquí o en otra pestaña: queda el original.
        if (!copia || !(e instanceof ErrorPeticion) || e.estado !== 404) throw e;
        d = await abrir(copia.diagrama);
      }
      const { propuesta } = d;
      if (copia && propuesta && !estaAbierta(propuesta.estado)) {
        d = await abrir(propuesta.diagrama);
        const { aprobada: fin, titulo } = propuesta;
        if (fin && mio === turno.current) {
          setAprobada({
            id: antes.id,
            titulo,
            enBase: fin.enBase,
            ...(!fin.esMia && { quien: fin.nombre || tr('Alguien') }),
          });
        }
      }
      if (mio === turno.current) poner(d);
    } catch (error) {
      if (error instanceof ErrorPeticion && error.estado === 401) await actualizar();
      if (mio !== turno.current) return;
      // Un corte de la red no se lleva lo que se estaba editando.
      const perdido = error instanceof ErrorPeticion && [401, 403, 404].includes(error.estado);
      if (perdido) editando.current = null;
      setVisto((v) => ({
        id,
        error: error as Error,
        ...(!perdido && v?.id === id && v.diagrama && { diagrama: v.diagrama }),
      }));
    }
  }, [id, poner, actualizar]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  const enCopia = visto?.id === id && !!visto.diagrama?.propuesta;
  useEffect(() => {
    if (!enCopia) return;
    const mirar = () => {
      if (document.visibilityState === 'visible') recargar();
    };
    const reloj = setInterval(mirar, CADA);
    window.addEventListener('focus', mirar);
    return () => {
      clearInterval(reloj);
      window.removeEventListener('focus', mirar);
    };
  }, [enCopia, recargar]);

  const actual = visto?.id === id ? visto : undefined;
  return {
    diagrama: actual?.diagrama,
    error: actual?.error,
    recargar,
    poner,
    aprobada,
    olvidarAprobada: useCallback(() => setAprobada(null), []),
  };
}
