import { idiomaActual, type Motor, nombreMotor, tr } from '@esquemia/nucleo';
import { Lightbulb } from 'lucide-react';
import { EN_DEMO } from '../api.ts';
import { CODIGO } from '../componentes/Marco.tsx';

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
          {EN_DEMO
            ? tr(
                'Aquí se prueban PostgreSQL y SQLite, que corren en tu navegador. Con {motor} se prueba en tu propia instalación de Esquemia.',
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
