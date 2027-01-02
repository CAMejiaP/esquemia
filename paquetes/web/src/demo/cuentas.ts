import { COOKIE_AVISO } from '@esquemia/nucleo';
import { leerGalleta } from '../galletas.ts';

/** La dirección de la Esquemia con cuentas que se une a esta versión. Nula si no hay ninguna. */
export const CUENTAS: string | null = CUENTAS_EN || null;

const ESPERA = 6000;

/** Si en este navegador hay una sesión abierta allá. Solo es un aviso: la sesión no se ve desde aquí. */
export const haySesion = () => leerGalleta(COOKIE_AVISO) !== undefined;

/** Va a la versión con cuentas solo si contesta: si no, dejaría a la persona en una página de error. */
export async function irACuenta(ruta: string): Promise<boolean> {
  try {
    const { ok } = await fetch(`${CUENTAS}/api/salud`, {
      credentials: 'omit',
      signal: AbortSignal.timeout(ESPERA),
    });
    if (!ok) return false;
  } catch {
    return false;
  }
  location.assign(`${CUENTAS}${ruta}`);
  return true;
}
