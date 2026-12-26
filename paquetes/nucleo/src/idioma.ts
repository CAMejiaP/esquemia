import { en, type Frase } from './en/index.ts';
import { NOMBRES } from './en/nombres.ts';

export type { Frase };

/** El español es el idioma en que está escrito el código. Los demás se traducen desde él. */
export const IDIOMAS = [
  { id: 'es', nombre: 'Español' },
  { id: 'en', nombre: 'English' },
  { id: 'pt', nombre: 'Português' },
  { id: 'fr', nombre: 'Français' },
  { id: 'de', nombre: 'Deutsch' },
  { id: 'it', nombre: 'Italiano' },
  { id: 'zh', nombre: '中文' },
  { id: 'ja', nombre: '日本語' },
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

type Traduccion = Partial<Record<string, string>>;

/** El inglés va siempre: es lo que se ve si a otro idioma le falta una frase. */
const cargadas: Partial<Record<Idioma, Traduccion>> = { en };

/** Los demás pesan, así que el navegador baja solo el que se usa. */
const ARCHIVOS: Partial<Record<Idioma, () => Promise<{ default: Traduccion }>>> = {
  pt: () => import('../idiomas/pt.json', { with: { type: 'json' } }),
  fr: () => import('../idiomas/fr.json', { with: { type: 'json' } }),
  de: () => import('../idiomas/de.json', { with: { type: 'json' } }),
  it: () => import('../idiomas/it.json', { with: { type: 'json' } }),
  zh: () => import('../idiomas/zh.json', { with: { type: 'json' } }),
  ja: () => import('../idiomas/ja.json', { with: { type: 'json' } }),
};

/** Hay que esperarla antes de usar un idioma: mientras tanto, sus textos salen en inglés. */
export async function cargarIdioma(idioma: Idioma) {
  cargadas[idioma] ??= (await ARCHIVOS[idioma]?.())?.default;
}

let leerIdioma: () => Idioma = () => 'es';

/** Quién dice en qué idioma va lo que se está escribiendo: en el servidor cambia con cada petición. */
export function usarIdioma(leer: () => Idioma) {
  leerIdioma = leer;
}

export const idiomaActual = (): Idioma => leerIdioma();

/** Un texto en el idioma actual, sin poner los datos en su sitio. */
export function traducir(texto: Frase): string {
  const idioma = leerIdioma();
  return idioma === 'es' ? texto : (cargadas[idioma]?.[texto] ?? en[texto]);
}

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

/** Un texto que iba solo, en medio de una frase. El alemán conserva la mayúscula de sus sustantivos. */
export const enMedio = (texto: string) => (leerIdioma() === 'de' ? texto : texto.toLowerCase());

/** Un mensaje de zod, que se traduce cuando se encuentra el error. */
export const mensaje = (texto: Frase, datos?: Record<string, string | number>) => ({
  error: () => tr(texto, datos),
});

/**
 * El nombre de una tabla, un campo o un valor de los ejemplos. `cliente_id` se traduce por partes.
 * Lo que no conoce se queda igual. Fuera del español van en inglés, como en casi todas las bases.
 */
export function trNombre(nombre: string): string {
  if (leerIdioma() === 'es') return nombre;
  const entero = NOMBRES.get(nombre);
  if (entero) return entero;
  const partes = nombre.split('_');
  return partes.length > 1 ? partes.map((p) => NOMBRES.get(p) ?? p).join('_') : nombre;
}
