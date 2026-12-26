import { type Diagrama, tr } from '@esquemia/nucleo';
import { ShieldCheck } from 'lucide-react';
import { pedir } from '../api.ts';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { Formulario } from '../componentes/Formulario.tsx';

interface Props {
  diagrama: Pick<Diagrama, 'id' | 'protegido' | 'deBase'>;
  recargar: () => Promise<void>;
  guardar: () => Promise<boolean>;
  cerrar: () => void;
}

/** En la barra, al lado del nombre. */
export const EstaProtegido = () => (
  <span
    className="editor-protegido"
    role="img"
    aria-label={tr('Sus cambios necesitan aprobación')}
    title={tr('Sus cambios necesitan aprobación')}
  >
    <ShieldCheck />
  </span>
);

/** Si los cambios de este diagrama necesitan aprobación. Solo lo decide el dueño del proyecto. */
export function Proteccion({
  diagrama: { id, protegido, deBase },
  recargar,
  guardar,
  cerrar,
}: Props) {
  if (deBase) {
    return (
      <Dialogo titulo={tr('Aprobación de cambios')} cerrar={cerrar}>
        <p>
          {tr(
            'Este diagrama viene de una base real, así que lo que cambies va siempre en una propuesta.',
          )}
        </p>
        <p className="nota">
          {tr(
            'El original cambia cuando alguien la aprueba. Lo tuyo lo puedes aplicar tú. Mover, colorear, agrupar y anotar sigue siendo libre.',
          )}
        </p>
        <div className="acciones">
          <button type="button" className="boton boton-principal" onClick={cerrar}>
            {tr('Entendido')}
          </button>
        </div>
      </Dialogo>
    );
  }
  return (
    <Dialogo titulo={tr('Aprobación de cambios')} cerrar={cerrar}>
      <p>
        {protegido
          ? tr('Hoy este diagrama solo cambia con una propuesta aprobada.')
          : tr('Hoy, quien edita cambia este diagrama directamente.')}
      </p>
      <p className="nota">
        {protegido
          ? tr(
              'Si lo quitas, vuelve a cambiar sin que nadie lo revise. Las propuestas abiertas siguen ahí.',
            )
          : tr(
              'Si la pides, lo que cada quien cambie va en una copia que solo esa persona ve, hasta que la envía para aprobación. Mover, colorear, agrupar y anotar sigue siendo libre.',
            )}
      </p>
      <Formulario
        boton={protegido ? tr('Dejar de pedirla') : tr('Pedir aprobación')}
        cancelar={cerrar}
        enviar={async () => {
          await guardar();
          await pedir('PUT', `/diagramas/${id}/proteccion`, { protegido: !protegido });
          await recargar();
          cerrar();
        }}
      />
    </Dialogo>
  );
}
