import { idiomaActual, type Motor, nombreMotor, tr } from '@esquemia/nucleo';
import { Lightbulb } from 'lucide-react';
import { EN_DEMO } from '../api.ts';
import { CODIGO } from '../componentes/Marco.tsx';
import { pideAislar } from './probar.ts';

/** La guía está en español y en inglés. */
const guia = () =>
  idiomaActual() === 'es'
    ? `${CODIGO}/blob/main/docs/instalacion.md#probar-en-otros-motores`
    : `${CODIGO}/blob/main/docs/installation.md#testing-on-other-engines`;

/** Lo que falta para probar en los motores que no corren en el navegador. */
export function SinMotor({ motor }: { motor: Motor }) {
  const nombre = nombreMotor(motor);
  return (
    <>
      <p className="probar-aviso">
        <Lightbulb />
        <span>
          {pideAislar(motor)
            ? EN_DEMO
              ? tr(
                  '{motor} corre en tu navegador, pero esta página todavía no está lista para eso. Vuelve a cargarla; si sigue igual, prueba en otro navegador.',
                  { motor: nombre },
                )
              : tr(
                  '{motor} corre en tu navegador solo si Esquemia se abre con https, o en este mismo equipo con localhost. También sirve un {motor} de prueba, que puede encender quien administra Esquemia.',
                  { motor: nombre },
                )
            : EN_DEMO
              ? tr(
                  '{motor} no corre en un navegador. En tu propia instalación de Esquemia se puede encender uno de prueba, y «Probar» lo usa con filas de ejemplo.',
                  { motor: nombre },
                )
              : tr(
                  'Para probar aquí hace falta un {motor} aparte, que solo sirve para eso. Quien administra Esquemia puede encenderlo.',
                  { motor: nombre },
                )}
        </span>
      </p>
      {!EN_DEMO && (
        <p className="nota">
          <a href={guia()} target="_blank" rel="noreferrer">
            {tr('Cómo encenderlo')}
          </a>
        </p>
      )}
    </>
  );
}
