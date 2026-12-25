import { type Diagrama, tr } from '@esquemia/nucleo';
import { Shield, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { pedir } from '../api.ts';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { Formulario } from '../componentes/Formulario.tsx';

interface Props {
  diagrama: Diagrama;
  recargar: () => Promise<void>;
  guardar: () => Promise<boolean>;
}

/** Si los cambios de este diagrama necesitan aprobación. Solo lo decide el dueño del proyecto. */
export function Proteccion({ diagrama: { id, protegido, rol }, recargar, guardar }: Props) {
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
      {abierto && (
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
                  'Si la pides, los cambios se hacen en una propuesta y alguien los aprueba. También los tuyos. Mover, colorear, agrupar y anotar sigue siendo libre.',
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
