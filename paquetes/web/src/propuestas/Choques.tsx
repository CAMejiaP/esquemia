import type { Diferencia, Lado, Propuesta } from '@esquemia/nucleo';
import { tr } from '@esquemia/nucleo';
import { useId, useState } from 'react';
import { claseDe } from '../editor/clases.ts';

interface Props {
  propuesta: Propuesta;
  ocupado: boolean;
  traer: (elegidas: Record<string, Lado>) => void;
}

const nombreDe = (d: Diferencia) => (d.de ? `${d.de}.${d.nombre}` : d.nombre);

/** Lo que el diagrama y la propuesta cambiaron a la vez: quien la hizo elige con qué quedarse. */
export function Choques({ propuesta: p, ocupado, traer }: Props) {
  const [elegidas, setElegidas] = useState<Record<string, Lado>>({});
  const grupo = useId();
  const puede = p.esMia && p.rol !== 'lector';
  return (
    <section className="choques" aria-label={tr('Choca con el diagrama')}>
      <h2>{tr('Choca con el diagrama')}</h2>
      <p className="nota">
        {puede
          ? tr('El diagrama cambió en lo mismo que esta propuesta. Elige con qué quedarte.')
          : tr(
              'El diagrama cambió en lo mismo que esta propuesta. Quien la hizo tiene que elegir.',
            )}
      </p>
      <ul>
        {p.choques.map((d) => (
          <li key={d.id}>
            <span>
              <small>{claseDe(p.diagrama.motor, d)}</small> <strong>{nombreDe(d)}</strong>
            </span>
            {(['diagrama', 'propuesta'] as const).map((lado) => {
              const como = (
                <span>
                  {lado === 'diagrama' ? tr('Diagrama') : tr('Propuesta')}:{' '}
                  <Version d={d} lado={lado} />
                </span>
              );
              return puede ? (
                <label key={lado} className="opcion">
                  <input
                    type="radio"
                    name={`${grupo}-${d.id}`}
                    checked={elegidas[d.id] === lado}
                    onChange={() => setElegidas({ ...elegidas, [d.id]: lado })}
                  />
                  {como}
                </label>
              ) : (
                <div key={lado} className="opcion">
                  {como}
                </div>
              );
            })}
          </li>
        ))}
      </ul>
      {puede && (
        <button
          type="button"
          className="boton boton-principal"
          disabled={ocupado || !p.choques.every((d) => elegidas[d.id])}
          onClick={() => traer(elegidas)}
        >
          {tr('Listo')}
        </button>
      )}
    </section>
  );
}

/** Cómo está en cada lado. `base` es el diagrama y `diagrama`, la copia de la propuesta. */
function Version({ d, lado }: { d: Diferencia; lado: Lado }) {
  const suyo = lado === 'diagrama' ? 'base' : 'diagrama';
  if (d.estado !== 'distinta') {
    return d.estado === suyo ? <code>{d.detalle || tr('sigue')}</code> : <em>{tr('se quita')}</em>;
  }
  return (
    <>
      {d.cambios.map((c, i) => (
        <span key={c.que}>
          {i > 0 && ', '}
          {c.que} <code>{c[suyo].slice(0, 200) || '—'}</code>
        </span>
      ))}
    </>
  );
}
