const formato = new Intl.DateTimeFormat('es', { dateStyle: 'medium' });
const relativo = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });

const formatoMomento = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' });

export const fecha = (iso: string) => formato.format(new Date(iso));

/** Con la hora: «24 dic 2026, 19:05». */
export const momento = (iso: string) => formatoMomento.format(new Date(iso));

/** «hace 5 minutos», «ayer»… y la fecha cuando ya pasó una semana. */
export function haceCuanto(iso: string, ahora = Date.now()): string {
  const minutos = Math.round((Date.parse(iso) - ahora) / 60_000);
  if (minutos > -1) return 'ahora mismo';
  if (minutos > -60) return relativo.format(minutos, 'minute');
  if (minutos > -60 * 24) return relativo.format(Math.round(minutos / 60), 'hour');
  const dias = Math.round(minutos / (60 * 24));
  return dias > -7 ? relativo.format(dias, 'day') : fecha(iso);
}
