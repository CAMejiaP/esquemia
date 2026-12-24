import type { EstadoSesion, Usuario } from '@esquemia/nucleo';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { pedir } from './api.ts';
import { ErrorCarga } from './componentes/ErrorCarga.tsx';

interface Sesion extends EstadoSesion {
  /** Vuelve a preguntar al servidor quién está dentro. */
  actualizar: () => Promise<void>;
}

const Contexto = createContext<Sesion | null>(null);

export function ProveedorSesion({ children }: { children: ReactNode }) {
  const [estado, setEstado] = useState<EstadoSesion | null>(null);
  const [error, setError] = useState<Error | null>(null);

  const actualizar = useCallback(async () => {
    try {
      setEstado(await pedir<EstadoSesion>('GET', '/sesion'));
      setError(null);
    } catch (e) {
      setError(e as Error);
    }
  }, []);

  useEffect(() => {
    actualizar();
  }, [actualizar]);

  if (!estado) return error ? <ErrorCarga error={error} reintentar={actualizar} /> : null;
  return <Contexto value={{ ...estado, actualizar }}>{children}</Contexto>;
}

export function useSesion(): Sesion {
  const sesion = useContext(Contexto);
  if (!sesion) throw new Error('useSesion se usa dentro de ProveedorSesion');
  return sesion;
}

/** Solo en páginas a las que no se llega sin haber entrado. */
export function useUsuario(): Usuario {
  const { usuario } = useSesion();
  if (!usuario) throw new Error('Esta página necesita una sesión');
  return usuario;
}
