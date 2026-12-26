import type { EstadoRevision, Motor } from '@esquemia/nucleo';
import { useCallback, useEffect, useState } from 'react';
import { EN_DEMO, pedir } from '../api.ts';

export interface EnRevision extends EstadoRevision {
  cargar: () => Promise<void>;
  /** Lee la base otra vez. Sin contraseña usa la guardada. */
  revisar: (contrasena: string | null) => Promise<void>;
  cadaDia: (diaria: boolean) => Promise<void>;
}

const NADA: EstadoRevision = { revision: null, aviso: null };

/** Qué se sabe de la base de donde salió el diagrama. */
export function useRevision(
  diagrama: number,
  motor: Motor,
  /** El servidor compara con lo guardado: antes se guarda lo que falte. */
  guardar: () => Promise<boolean>,
  /** La copia de una propuesta no sale de ninguna base. */
  deBase: boolean,
  /** Cambia cuando cambia el original: entonces lo que se sabía ya no vale. */
  version: string,
): EnRevision {
  const ruta = `/diagramas/${diagrama}/revision`;
  const [estado, setEstado] = useState(NADA);
  // El archivo de SQLite se abre en el navegador: el servidor no puede volver a leerlo.
  const hay = deBase && !EN_DEMO && motor !== 'sqlite';

  const cargar = useCallback(async () => {
    if (!hay) return;
    await guardar();
    setEstado(await pedir<EstadoRevision>('GET', ruta));
  }, [ruta, hay, guardar]);

  useEffect(() => {
    // Es un aviso: si no se puede pedir, el editor sirve igual.
    cargar().catch(() => {});
  }, [cargar, version]);

  const revisar = useCallback(
    async (contrasena: string | null) => {
      await guardar();
      setEstado(await pedir<EstadoRevision>('POST', ruta, { contrasena }));
    },
    [ruta, guardar],
  );
  const cadaDia = useCallback(
    async (diaria: boolean) => {
      await pedir('PUT', ruta, { diaria });
      await cargar();
    },
    [ruta, cargar],
  );
  return { ...estado, cargar, revisar, cadaDia };
}
