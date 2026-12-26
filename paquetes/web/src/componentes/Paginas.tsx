import { tr } from '@esquemia/nucleo';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';

/** Medidas de cada elemento, en rem. El alto es el que le da su estilo. */
export interface Medidas {
  ancho: number;
  alto: number;
  hueco: number;
  /** Filas que se muestran aunque no quepan. */
  minimo: number;
}

/** Lo que va debajo de la lista: los botones de página, el pie y el aire entre ellos. */
const DEBAJO = 6.4;

interface Props<T> {
  lista: T[];
  /** Nombre de la lista para los lectores de pantalla. */
  nombre: string;
  clase: string;
  medidas: Medidas;
  /** Cuántos hay en total: «12 proyectos». */
  total: string;
  /** Los títulos de las columnas, si la lista es una tabla. */
  cabeza?: ReactNode;
  pagina: number;
  irA: (pagina: number) => void;
  children: (elemento: T) => ReactNode;
}

/** Reparte una lista en páginas que caben en la ventana, para no tener que bajar. */
export function Paginas<T>({
  lista,
  nombre,
  clase,
  medidas,
  total,
  cabeza,
  pagina,
  irA,
  children,
}: Props<T>) {
  const { ancho, alto, hueco, minimo } = medidas;
  const ref = useRef<HTMLUListElement>(null);
  const [caben, setCaben] = useState({ columnas: 1, filas: minimo });

  useLayoutEffect(() => {
    const ul = ref.current;
    if (!ul) return;
    const medir = () => {
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
      const sitio = ul.getBoundingClientRect();
      const libre = window.innerHeight - (sitio.top + window.scrollY) - DEBAJO * rem;
      const entran = (espacio: number, medida: number) =>
        Math.floor((espacio + hueco * rem + 1) / ((medida + hueco) * rem));
      const columnas = Math.max(1, entran(sitio.width, ancho));
      const filas = Math.max(columnas === 1 ? 6 : minimo, entran(libre, alto));
      setCaben((antes) =>
        antes.columnas === columnas && antes.filas === filas ? antes : { columnas, filas },
      );
    };
    medir();
    // Si algo de arriba crece, `main` también, y queda menos sitio.
    const vigia = new ResizeObserver(medir);
    vigia.observe(ul.closest('main') ?? ul);
    window.addEventListener('resize', medir);
    return () => {
      vigia.disconnect();
      window.removeEventListener('resize', medir);
    };
  }, [ancho, alto, hueco, minimo]);

  const porPagina = caben.columnas * caben.filas;
  const paginas = Math.max(1, Math.ceil(lista.length / porPagina));
  const actual = Math.min(pagina, paginas - 1);
  const desde = actual * porPagina;

  return (
    <div className="paginas">
      {cabeza}
      <ul
        ref={ref}
        className={clase}
        aria-label={nombre}
        style={{ gridTemplateColumns: `repeat(${caben.columnas}, minmax(0, 1fr))` }}
      >
        {lista.slice(desde, desde + porPagina).map(children)}
      </ul>
      <nav className="paginador" aria-label={tr('Páginas de {nombre}', { nombre })}>
        <small aria-live="polite">
          {paginas > 1
            ? tr('{desde} a {hasta} de {total}', {
                desde: desde + 1,
                hasta: Math.min(lista.length, desde + porPagina),
                total,
              })
            : total}
        </small>
        <button
          type="button"
          className="boton boton-suave"
          disabled={actual === 0}
          onClick={() => irA(actual - 1)}
        >
          {tr('Anterior')}
        </button>
        <button
          type="button"
          className="boton boton-suave"
          disabled={actual === paginas - 1}
          onClick={() => irA(actual + 1)}
        >
          {tr('Siguiente')}
        </button>
      </nav>
    </div>
  );
}
