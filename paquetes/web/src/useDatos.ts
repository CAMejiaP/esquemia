import { useCallback, useEffect, useState } from 'react';
import { ErrorPeticion, pedir } from './api.ts';
import { useSesion } from './sesion.tsx';

/** Carga datos del servidor. `recargar` los vuelve a pedir sin vaciar la pantalla. */
export function useDatos<T>(ruta: string) {
  const { actualizar } = useSesion();
  const [resultado, setResultado] = useState<{ ruta: string; datos?: T; error?: Error }>();

  const recargar = useCallback(async () => {
    try {
      setResultado({ ruta, datos: await pedir<T>('GET', ruta) });
    } catch (error) {
      // La sesión venció o se cerró en otro dispositivo: esto lleva a la pantalla de entrada.
      if (error instanceof ErrorPeticion && error.estado === 401) await actualizar();
      // Lo que ya se había cargado sigue ahí, por si a la página todavía le sirve.
      setResultado((antes) => ({
        ruta,
        error: error as Error,
        ...(antes?.ruta === ruta && antes.datos !== undefined && { datos: antes.datos }),
      }));
    }
  }, [ruta, actualizar]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  const actual = resultado?.ruta === ruta ? resultado : undefined;
  return { datos: actual?.datos, error: actual?.error, recargar };
}
