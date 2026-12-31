import { dominioComun } from '@esquemia/nucleo';

/** Las cookies con las que se avisan la versión sin cuenta y la que tiene cuentas. */

const UN_ANO = 365 * 24 * 60 * 60;

export const leerGalleta = (nombre: string) =>
  document.cookie
    .split('; ')
    .find((x) => x.startsWith(`${nombre}=`))
    ?.slice(nombre.length + 1);

/** La ven las dos direcciones. Vacía, se quita. */
export function ponerGalleta(nombre: string, valor: string, otra: string) {
  const [aqui, alla] = [location.hostname, new URL(otra).hostname];
  const donde = dominioComun(aqui, alla) ?? dominioComun(alla, aqui);
  if (!donde) return;
  // biome-ignore lint/suspicious/noDocumentCookie: cookieStore no está en todos los navegadores.
  document.cookie = [
    `${nombre}=${valor}`,
    'Path=/',
    'SameSite=Lax',
    `Max-Age=${valor ? UN_ANO : 0}`,
    ...(donde.domain ? [`Domain=${donde.domain}`] : []),
    ...(location.protocol === 'https:' ? ['Secure'] : []),
  ].join('; ');
}
