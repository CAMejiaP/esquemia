import { type Idioma, idiomaActual, tr } from '@esquemia/nucleo';

const formatos = (idioma: Idioma) => ({
  fecha: new Intl.DateTimeFormat(idioma, { dateStyle: 'medium' }),
  larga: new Intl.DateTimeFormat(idioma, { dateStyle: 'long' }),
  momento: new Intl.DateTimeFormat(idioma, { dateStyle: 'medium', timeStyle: 'short' }),
  relativo: new Intl.RelativeTimeFormat(idioma, { numeric: 'auto' }),
});
const hechos: Partial<Record<Idioma, ReturnType<typeof formatos>>> = {};
const actuales = () => {
  const idioma = idiomaActual();
  hechos[idioma] ??= formatos(idioma);
  return hechos[idioma];
};

export const fecha = (iso: string) => actuales().fecha.format(new Date(iso));

/** La de hoy, para un documento: «25 de diciembre de 2026». */
export const fechaDeHoy = () => actuales().larga.format(new Date());

/** Con la hora: «24 dic 2026, 19:05». */
export const momento = (iso: string) => actuales().momento.format(new Date(iso));

/** Siempre cuánto hace, aunque sea mucho: «hoy», «ayer», «hace 40 días». */
export const haceDias = (iso: string, ahora = Date.now()) =>
  actuales().relativo.format(
    Math.min(0, Math.ceil((Date.parse(iso) - ahora) / (24 * 60 * 60_000))),
    'day',
  );

/** «hace 5 minutos», «ayer»… y la fecha cuando ya pasó una semana. */
export function haceCuanto(iso: string, ahora = Date.now()): string {
  const { relativo } = actuales();
  const minutos = Math.round((Date.parse(iso) - ahora) / 60_000);
  if (minutos > -1) return tr('ahora mismo');
  if (minutos > -60) return relativo.format(minutos, 'minute');
  if (minutos > -60 * 24) return relativo.format(Math.round(minutos / 60), 'hour');
  const dias = Math.round(minutos / (60 * 24));
  return dias > -7 ? relativo.format(dias, 'day') : fecha(iso);
}
