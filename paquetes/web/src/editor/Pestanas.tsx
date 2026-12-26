import { nombreClase, type Objeto, tr } from '@esquemia/nucleo';
import { Workflow, X } from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';
import { ICONO_OBJETO } from './clases.ts';

interface Props {
  abiertos: Objeto[];
  /** El id del que se está viendo. Sin él, el diagrama. */
  activo: string | undefined;
  ver: (id: string | null) => void;
  cerrar: (id: string) => void;
  /** Lo que se puede hacer en lo que se está viendo. */
  children: ReactNode;
}

/** Lo que está abierto. El diagrama siempre es la primera, para volver a él de un clic. */
export function Pestanas({ abiertos, activo, ver, cerrar, children }: Props) {
  const lista = useRef<HTMLUListElement>(null);
  useEffect(() => {
    lista.current
      ?.querySelector('[aria-current]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activo]);
  return (
    <div className="pestanas-editor">
      <nav aria-label={tr('Abierto')}>
        <ul ref={lista}>
          <li>
            <button
              type="button"
              aria-current={activo ? undefined : 'page'}
              onClick={() => ver(null)}
            >
              <Workflow />
              {tr('Diagrama')}
            </button>
          </li>
          {abiertos.map((o) => {
            const Icono = ICONO_OBJETO[o.clase];
            const nombre = o.nombre || nombreClase(o.clase);
            return (
              <li
                key={o.id}
                onAuxClick={(e) => {
                  if (e.button === 1) cerrar(o.id);
                }}
              >
                <button
                  type="button"
                  aria-current={activo === o.id ? 'page' : undefined}
                  title={nombreClase(o.clase)}
                  onClick={() => ver(o.id)}
                >
                  <Icono />
                  <code>{nombre}</code>
                </button>
                <button
                  type="button"
                  className="boton-icono"
                  aria-label={tr('Cerrar {nombre}', { nombre })}
                  title={tr('Cerrar')}
                  onClick={() => cerrar(o.id)}
                >
                  <X />
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="pestanas-acciones">{children}</div>
    </div>
  );
}
