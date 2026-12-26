import type { LucideIcon } from 'lucide-react';

interface Props {
  icono: LucideIcon;
  titulo: string;
  children: string;
}

/** Lo que se ve donde todavía no hay nada. Mide lo mismo en todas las pestañas. */
export const Vacio = ({ icono: Icono, titulo, children }: Props) => (
  <div className="vacio">
    <div className="miniatura" aria-hidden="true">
      <Icono size={28} strokeWidth={1.5} />
    </div>
    <h2>{titulo}</h2>
    <p>{children}</p>
  </div>
);
