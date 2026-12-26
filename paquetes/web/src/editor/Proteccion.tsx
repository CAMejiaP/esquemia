import { type Diagrama, tr } from '@esquemia/nucleo';
import { Shield, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { pedir } from '../api.ts';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { Formulario } from '../componentes/Formulario.tsx';

interface Props {
  diagrama: Pick<Diagrama, 'id' | 'protegido' | 'deBase' | 'rol'>;
  recargar: () => Promise<void>;
  guardar: () => Promise<boolean>;
}

/** Si los cambios de este diagrama necesitan aprobación. Solo lo decide el dueño del proyecto. */
export function Proteccion({ diagrama: { id, protegido, deBase, rol }, recargar, guardar }: Props) {
  const [abierto, setAbierto] = useState(false);
  const cerrar = () => setAbierto(false);
  if (rol !== 'dueno') {
    return protegido ? (
      <span
        className="editor-protegido"
        role="img"
        aria-label={tr('Sus cambios necesitan aprobación')}
        title={tr('Sus cambios necesitan aprobación')}
      >
        <ShieldCheck />
      </span>
    ) : null;
  }
  return (
    <>
      <button
        type="button"
        className={`boton-icono ${protegido ? 'editor-protegido' : ''}`}
        aria-label={tr('Aprobación de cambios')}
        title={
          protegido
            ? tr('Sus cambios necesitan aprobación')
            : tr('Pedir aprobación para cambiar este diagrama')
        }
        onClick={() => setAbierto(true)}
      >
        {protegido ? <ShieldCheck /> : <Shield />}
      </button>
      {abierto && deBase && (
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
      )}
      {abierto && !deBase && (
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
      )}
    </>
  );
}
