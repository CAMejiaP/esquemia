import { tr } from '@esquemia/nucleo';
import { Ellipsis } from 'lucide-react';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';

interface Props {
  /** Qué ofrece. Solo se ve si el botón no lleva su propio texto. */
  etiqueta: string;
  /** Lo que se ve en el botón, en lugar de los tres puntos. */
  boton?: ReactNode;
  clase?: string;
  children: ReactNode;
}

/** Lo que se usa de vez en cuando, detrás de un botón. Se cierra al elegir algo o al salir de él. */
export function Menu({ etiqueta, boton, clase = 'boton-icono', children }: Props) {
  const [abierto, setAbierto] = useState(false);
  const abridor = useRef<HTMLButtonElement>(null);
  const lista = useRef<HTMLDivElement>(null);

  // Si debajo no cabe, se abre hacia arriba.
  useLayoutEffect(() => {
    const e = lista.current;
    if (!abierto || !e) return;
    const { bottom, height } = e.getBoundingClientRect();
    const encima = abridor.current?.getBoundingClientRect().top ?? 0;
    if (bottom > window.innerHeight && height < encima) e.dataset.arriba = '';
  }, [abierto]);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: solo cierra con Escape o al salir el foco.
    <div
      className="menu"
      data-abierto={abierto || undefined}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setAbierto(false);
      }}
      onKeyDown={(e) => {
        if (!abierto) return;
        if (e.key === 'Escape') {
          e.stopPropagation();
          setAbierto(false);
          abridor.current?.focus();
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const opciones = [
            ...(lista.current?.querySelectorAll<HTMLElement>('a, button:enabled') ?? []),
          ];
          const actual = opciones.indexOf(document.activeElement as HTMLElement);
          const paso = e.key === 'ArrowDown' ? 1 : actual < 0 ? 0 : -1;
          opciones.at((actual + paso) % opciones.length)?.focus();
        }
      }}
    >
      <button
        ref={abridor}
        type="button"
        className={clase}
        aria-label={boton ? undefined : etiqueta}
        title={etiqueta}
        aria-expanded={abierto}
        onClick={() => setAbierto(!abierto)}
      >
        {boton ?? <Ellipsis />}
      </button>
      {abierto && (
        // Con el foco adentro, pulsar entre dos opciones no lo cierra.
        // biome-ignore lint/a11y/noStaticElementInteractions: las opciones ya son botones y enlaces.
        // biome-ignore lint/a11y/useKeyWithClickEvents: Enter en una opción también es un clic.
        <div
          ref={lista}
          className="menu-lista"
          tabIndex={-1}
          onClick={(e) => {
            if ((e.target as Element).closest('a, button')) setAbierto(false);
          }}
        >
          {children}
        </div>
      )}
    </div>
  );
}

/** El menú de una fila o de una tarjeta. */
export const MenuDe = ({ nombre, children }: { nombre: string; children: ReactNode }) => (
  <Menu etiqueta={tr('Opciones de {nombre}', { nombre })}>{children}</Menu>
);
