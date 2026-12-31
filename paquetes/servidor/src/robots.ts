import { pruebaRobot, tr } from '@esquemia/nucleo';
import { ErrorApi, leer } from './errores.ts';

/** Turnstile, de Cloudflare: comprueba que quien llena un formulario no es un programa. */
export interface ConfigTurnstile {
  /** La pública, que va en la página. */
  sitio: string;
  secreta: string;
}

export const ORIGEN_TURNSTILE = 'https://challenges.cloudflare.com';
const ESPERA = 10_000;

export type ComprobarRobot = (cuerpo: unknown, ip: string) => Promise<void>;

/** Falla si no se pudo comprobar: sin respuesta de Cloudflare no se sabe quién es. */
export const crearComprobacion =
  ({ secreta }: ConfigTurnstile, enviar: typeof fetch = fetch): ComprobarRobot =>
  async (cuerpo, ip) => {
    const { robot } = leer(pruebaRobot, cuerpo);
    let bien: boolean;
    try {
      const respuesta = await enviar(`${ORIGEN_TURNSTILE}/turnstile/v0/siteverify`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ secret: secreta, response: robot, remoteip: ip }),
        signal: AbortSignal.timeout(ESPERA),
      });
      const r = (await respuesta.json()) as { success?: unknown; 'error-codes'?: string[] };
      // Una clave equivocada es un problema de la instalación, no de quien se registra.
      if (r['error-codes']?.some((e) => e.endsWith('-secret') || e === 'internal-error')) {
        throw new Error(r['error-codes'].join(', '));
      }
      bien = r.success === true;
    } catch (causa) {
      throw Object.assign(
        new ErrorApi(503, tr('No se pudo comprobar que eres una persona. Vuelve a intentarlo.')),
        { cause: causa },
      );
    }
    if (!bien) {
      throw new ErrorApi(400, tr('Confirma otra vez que eres una persona.'), 'robot');
    }
  };
