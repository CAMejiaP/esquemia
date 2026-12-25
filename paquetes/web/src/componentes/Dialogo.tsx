import { tr } from '@esquemia/nucleo';
import { X } from 'lucide-react';
import { type ReactNode, useId, useLayoutEffect, useRef } from 'react';

interface Props {
  titulo: string;
  cerrar: () => void;
  ancho?: boolean | 'maximo';
  children: ReactNode;
}

/** Se muestra mientras está montado. */
export function Dialogo({ titulo, cerrar, ancho, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  // Se abre antes de que corran los efectos de lo que lleva dentro, que pueden pedir el foco.
  useLayoutEffect(() => {
    const dialogo = ref.current;
    dialogo?.showModal();
    return () => dialogo?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      className={ancho === 'maximo' ? 'dialogo-maximo' : ancho ? 'dialogo-ancho' : undefined}
      onCancel={(evento) => {
        evento.preventDefault();
        cerrar();
      }}
    >
      <h2 id={id}>{titulo}</h2>
      <div className="dialogo-cuerpo">{children}</div>
      {/* Va al final para que el foco empiece en el contenido, aunque se vea arriba. */}
      <button type="button" className="boton-icono" aria-label={tr('Cerrar')} onClick={cerrar}>
        <X />
      </button>
    </dialog>
  );
}
