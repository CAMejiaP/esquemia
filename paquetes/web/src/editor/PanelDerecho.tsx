import { tr } from '@esquemia/nucleo';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';

interface Props {
  titulo: string;
  cerrar: () => void;
  /** Lo que se puede hacer con lo que hay dentro. Siempre está a la vista. */
  pie?: ReactNode;
  children: ReactNode;
}

/** El único panel de la derecha: enseña una cosa a la vez. */
export const PanelDerecho = ({ titulo, cerrar, pie, children }: Props) => (
  <aside className="panel-derecho" aria-label={titulo}>
    <header>
      <h2>{titulo}</h2>
      <button
        type="button"
        className="boton-icono"
        aria-label={tr('Cerrar')}
        title={tr('Cerrar')}
        onClick={cerrar}
      >
        <X />
      </button>
    </header>
    <div className="panel-cuerpo">{children}</div>
    {pie && <footer>{pie}</footer>}
  </aside>
);
