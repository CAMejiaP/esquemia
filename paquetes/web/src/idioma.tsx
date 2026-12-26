import {
  cargarIdioma,
  esIdioma,
  type Frase,
  IDIOMAS,
  type Idioma,
  idiomaActual,
  idiomaPreferido,
  tr,
  traducir,
  usarIdioma,
} from '@esquemia/nucleo';
import { Check, Languages } from 'lucide-react';
import { Fragment, type ReactNode, useSyncExternalStore } from 'react';
import { Menu } from './componentes/Menu.tsx';

/** La página de presentación usa la misma clave. */
const CLAVE = 'esquemia-idioma';

function leerIdioma(): Idioma {
  try {
    const guardado = localStorage.getItem(CLAVE);
    if (esIdioma(guardado)) return guardado;
  } catch {
    // El navegador puede tener bloqueado el almacenamiento.
  }
  return idiomaPreferido(navigator.languages.join());
}

let actual: Idioma = 'es';
const oyentes = new Set<() => void>();

let pedido: Idioma;

async function aplicarIdioma(idioma: Idioma) {
  pedido = idioma;
  // Si no llega, los textos salen en inglés.
  await cargarIdioma(idioma).catch(() => {});
  // Mientras bajaba se pudo elegir otro.
  if (pedido !== idioma) return;
  actual = idioma;
  document.documentElement.lang = idioma;
  for (const avisar of oyentes) avisar();
}

/** Se llama antes de dibujar nada. */
export function iniciarIdioma() {
  usarIdioma(() => actual);
  return aplicarIdioma(leerIdioma());
}

export function guardarIdioma(idioma: Idioma) {
  try {
    localStorage.setItem(CLAVE, idioma);
  } catch {
    // Sin almacenamiento, el idioma dura lo que la pestaña.
  }
  void aplicarIdioma(idioma);
}

export const useIdioma = () =>
  useSyncExternalStore((avisar) => {
    oyentes.add(avisar);
    return () => oyentes.delete(avisar);
  }, idiomaActual);

/** Como `tr`, para textos que llevan dentro un enlace o algo destacado. */
export function trNodos(texto: Frase, nodos: Record<string, ReactNode>): ReactNode {
  return traducir(texto)
    .split(/\{(\w+)\}/)
    .map((trozo, i) => <Fragment key={i}>{i % 2 ? nodos[trozo] : trozo}</Fragment>);
}

/** No depende de la cuenta ni del servidor. */
export const SelectorIdioma = () => (
  <label className="selector-idioma">
    <Languages />
    <select
      aria-label={tr('Idioma')}
      value={useIdioma()}
      onChange={(e) => guardarIdioma(e.target.value as Idioma)}
    >
      {IDIOMAS.map((i) => (
        <option key={i.id} value={i.id} lang={i.id}>
          {i.nombre}
        </option>
      ))}
    </select>
  </label>
);

/** El de la barra de arriba. */
export function MenuIdioma() {
  const actual = useIdioma();
  return (
    <Menu
      etiqueta={tr('Idioma')}
      clase="boton boton-suave barra-idioma"
      boton={
        <>
          <Languages />
          <span>{IDIOMAS.find((i) => i.id === actual)?.nombre}</span>
        </>
      }
    >
      {IDIOMAS.map((i) => (
        <button
          key={i.id}
          type="button"
          lang={i.id}
          aria-current={i.id === actual || undefined}
          onClick={() => guardarIdioma(i.id)}
        >
          {i.nombre}
          {i.id === actual && <Check />}
        </button>
      ))}
    </Menu>
  );
}
