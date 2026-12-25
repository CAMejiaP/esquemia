import { type Idioma, idiomaActual, tr } from '@esquemia/nucleo';

const formatos = (idioma: Idioma) => ({
  fecha: new Intl.DateTimeFormat(idioma, { dateStyle: 'medium' }),
  larga: new Intl.DateTimeFormat(idioma, { dateStyle: 'long' }),
  momento: new Intl.DateTimeFormat(idioma, { dateStyle: 'medium', timeStyle: 'short' }),
  relativo: new Intl.RelativeTimeFormat(idioma, { numeric: 'auto' }),
});
const FORMATOS = { es: formatos('es'), en: formatos('en') } satisfies Record<Idioma, unknown>;

export const fecha = (iso: string) => FORMATOS[idiomaActual()].fecha.format(new Date(iso));

/** La de hoy, para un documento: «25 de diciembre de 2026». */
export const fechaDeHoy = () => FORMATOS[idiomaActual()].larga.format(new Date());

/** Con la hora: «24 dic 2026, 19:05». */
export const momento = (iso: string) => FORMATOS[idiomaActual()].momento.format(new Date(iso));

/** Siempre cuánto hace, aunque sea mucho: «hoy», «ayer», «hace 40 días». */
export const haceDias = (iso: string, ahora = Date.now()) =>
  FORMATOS[idiomaActual()].relativo.format(
    Math.min(0, Math.ceil((Date.parse(iso) - ahora) / (24 * 60 * 60_000))),
    'day',
  );

/** «hace 5 minutos», «ayer»… y la fecha cuando ya pasó una semana. */
export function haceCuanto(iso: string, ahora = Date.now()): string {
  const { relativo } = FORMATOS[idiomaActual()];
  const minutos = Math.round((Date.parse(iso) - ahora) / 60_000);
  if (minutos > -1) return tr('ahora mismo');
  if (minutos > -60) return relativo.format(minutos, 'minute');
  if (minutos > -60 * 24) return relativo.format(Math.round(minutos / 60), 'hour');
  const dias = Math.round(minutos / (60 * 24));
  return dias > -7 ? relativo.format(dias, 'day') : fecha(iso);
}
