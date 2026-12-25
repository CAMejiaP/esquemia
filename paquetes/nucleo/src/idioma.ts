import { en, type Frase } from './en/index.ts';
import { NOMBRES } from './en/nombres.ts';

export type { Frase };

/** El español es el idioma en que está escrito el código. Los demás se traducen desde él. */
export const IDIOMAS = [
  { id: 'es', nombre: 'Español' },
  { id: 'en', nombre: 'English' },
] as const;
export type Idioma = (typeof IDIOMAS)[number]['id'];

export const esIdioma = (x: unknown): x is Idioma => IDIOMAS.some((i) => i.id === x);

/**
 * El primero que Esquemia tenga de una lista como `es-GT,es;q=0.9,en;q=0.8`. Quien no lee español
 * suele leer inglés, así que es el que se usa con los demás idiomas.
 */
export function idiomaPreferido(preferidos: string): Idioma {
  const propios = preferidos.split(',').map((x) => x.trim().slice(0, 2).toLowerCase());
  return propios.find(esIdioma) ?? 'en';
}

let leerIdioma: () => Idioma = () => 'es';

/** Quién dice en qué idioma va lo que se está escribiendo: en el servidor cambia con cada petición. */
export function usarIdioma(leer: () => Idioma) {
  leerIdioma = leer;
}

export const idiomaActual = (): Idioma => leerIdioma();

/** Un texto en el idioma actual, sin poner los datos en su sitio. */
export const traducir = (texto: Frase): string => (leerIdioma() === 'en' ? en[texto] : texto);

/**
 * Un texto en el idioma actual. Los datos van entre llaves: `tr('Borrar {nombre}', { nombre })`.
 * Se llama al mostrarlo y no al cargar el módulo, porque el idioma puede cambiar.
 */
export function tr(texto: Frase, datos?: Record<string, string | number | null | undefined>) {
  const escrito = traducir(texto);
  if (!datos) return escrito;
  return escrito.replace(/\{(\w+)\}/g, (todo, clave: string) =>
    clave in datos ? String(datos[clave] ?? '') : todo,
  );
}

/** Un mensaje de zod, que se traduce cuando se encuentra el error. */
export const mensaje = (texto: Frase, datos?: Record<string, string | number>) => ({
  error: () => tr(texto, datos),
});

/**
 * El nombre de una tabla, un campo o un valor de los ejemplos. `cliente_id` se traduce por partes.
 * Lo que no conoce se queda igual.
 */
export function trNombre(nombre: string): string {
  if (leerIdioma() === 'es') return nombre;
  const entero = NOMBRES.get(nombre);
  if (entero) return entero;
  const partes = nombre.split('_');
  return partes.length > 1 ? partes.map((p) => NOMBRES.get(p) ?? p).join('_') : nombre;
}
