import { COOKIE_AVISO } from '@esquemia/nucleo';
import { leerGalleta } from '../galletas.ts';

/** La dirección de la Esquemia con cuentas que se une a esta versión. Nula si no hay ninguna. */
export const CUENTAS: string | null = CUENTAS_EN || null;

const ESPERA = 6000;

/** Si en este navegador hay una sesión abierta allá. Solo es un aviso: la sesión no se ve desde aquí. */
export const haySesion = () => leerGalleta(COOKIE_AVISO) !== undefined;

interface Ida {
  /** Cancelada, ya no se va aunque conteste. */
  seguir?: AbortSignal;
  espera?: number;
}

/** Va a la versión con cuentas solo si contesta: si no, dejaría a la persona en una página de error. */
export async function irACuenta(
  ruta: string,
  { seguir, espera = ESPERA }: Ida = {},
): Promise<boolean> {
  try {
    const { ok } = await fetch(`${CUENTAS}/api/salud`, {
      credentials: 'omit',
      signal: AbortSignal.any([AbortSignal.timeout(espera), ...(seguir ? [seguir] : [])]),
    });
    if (!ok) return false;
  } catch {
    return false;
  }
  if (seguir?.aborted) return false;
  // Si se fue sola, volver atrás no debe traerla aquí para irse otra vez.
  if (seguir) location.replace(`${CUENTAS}${ruta}`);
  else location.assign(`${CUENTAS}${ruta}`);
  return true;
}
