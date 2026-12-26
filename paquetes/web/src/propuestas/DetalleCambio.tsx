import { type Diferencia, type Motor, tr } from '@esquemia/nucleo';
import { claseDe, esCorto } from '../editor/clases.ts';

const SIGNOS = { diagrama: '+', distinta: '~', base: '−' };

export const nombreDe = (d: Diferencia) => (d.de ? `${d.de}.${d.nombre}` : d.nombre);

/** Un cambio de una propuesta, en dos líneas. */
export function DetalleCambio({ d, clase }: { d: Diferencia; clase: string }) {
  const conDatos = d.clase === 'tabla' || d.clase === 'campo';
  return (
    <>
      <span className="signo" data-estado={d.estado} aria-hidden="true">
        {SIGNOS[d.estado]}
      </span>
      <span className="revision-cambio">
        <strong>{nombreDe(d)}</strong>
        <small>
          {d.estado === 'diagrama' &&
            tr('Nuevo: {clase}{detalle}', { clase, detalle: d.detalle ? `, ${d.detalle}` : '' })}
          {d.estado === 'base' &&
            (conDatos
              ? tr('Se quita: {clase}, con los datos que tenga', { clase })
              : tr('Se quita: {clase}', { clase }))}
          {d.estado === 'distinta' &&
            d.cambios.map((c) => (
              <span key={c.que} className="diferencia-cambio">
                {c.que}
                {esCorto(c) && (
                  <>
                    : <del>{c.base || '—'}</del> → <ins>{c.diagrama || '—'}</ins>
                  </>
                )}
              </span>
            ))}
        </small>
      </span>
    </>
  );
}

export const ListaCambios = ({ cambios, motor }: { cambios: Diferencia[]; motor: Motor }) => (
  // biome-ignore lint/a11y/noNoninteractiveTabindex: así se puede desplazar con el teclado.
  <ul className="lista-cambios" aria-label={tr('Cambios')} tabIndex={0}>
    {cambios.map((d) => (
      <li key={d.id}>
        <DetalleCambio d={d} clase={claseDe(motor, d)} />
      </li>
    ))}
  </ul>
);
