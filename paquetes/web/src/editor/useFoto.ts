import type { FotoBase } from '@esquemia/nucleo';
import { useCallback, useState } from 'react';
import { pedir } from '../api.ts';

export interface Lectura {
  /** Cómo estaba la base la última vez que se leyó. `undefined` si todavía no se ha pedido. */
  foto: FotoBase | null | undefined;
  error: string;
  /** La vuelve a pedir: otra persona del proyecto pudo leer la base. */
  cargar: () => Promise<FotoBase | null>;
  /** Con la conexión de donde salió, el diagrama la recuerda. */
  guardar: (foto: FotoBase, conexion?: number | null) => Promise<void>;
  olvidar: () => Promise<void>;
}

export function useFoto(diagrama: number): Lectura {
  const ruta = `/diagramas/${diagrama}/foto`;
  const [foto, setFoto] = useState<FotoBase | null>();
  const [error, setError] = useState('');

  const cargar = useCallback(async () => {
    try {
      const { foto } = await pedir<{ foto: FotoBase | null }>('GET', ruta);
      setFoto(foto);
      setError('');
      return foto;
    } catch (e) {
      setError((e as Error).message);
      throw e;
    }
  }, [ruta]);

  const guardar = useCallback(
    async (nueva: FotoBase, conexion?: number | null) => {
      await pedir('PUT', conexion ? `${ruta}?conexion=${conexion}` : ruta, nueva);
      setFoto(nueva);
    },
    [ruta],
  );

  const olvidar = useCallback(async () => {
    await pedir('DELETE', ruta);
    setFoto(null);
  }, [ruta]);

  return { foto, error, cargar, guardar, olvidar };
}
