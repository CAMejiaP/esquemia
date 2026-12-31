import { type Motor, nombreMotor, type Objeto, tr } from '@esquemia/nucleo';
import { useEffect, useState } from 'react';
import { SinMotor } from '../probar/SinMotor.tsx';
import { cargarReglas, type EstadoRevision } from './useRevisar.ts';

interface Props {
  motor: Motor;
  objeto: Objeto;
  revision: EstadoRevision;
}

/** En el sitio de «Probar», cuando no hay un motor que lo ejecute: qué queda por saber. */
export function SoloAlEjecutar({ motor, objeto: o, revision }: Props) {
  const [lista, setLista] = useState<string[]>([]);
  const fuera = revision.tipo === 'listo' ? revision.revision.fuera : undefined;
  useEffect(() => {
    let vigente = true;
    cargarReglas().then(
      ({ soloAlEjecutar }) => vigente && setLista(soloAlEjecutar(motor, o, fuera)),
      () => {},
    );
    return () => {
      vigente = false;
    };
  }, [motor, o, fuera]);
  return (
    <div className="solo-al-ejecutar">
      <div>
        <h3>{tr('Lo que solo se sabe al ejecutar')}</h3>
        <p className="nota">
          {tr('Revisar no es ejecutar. Antes de usarlo, prueba esto en un {motor} tuyo:', {
            motor: nombreMotor(motor),
          })}
        </p>
        <ul>
          {lista.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </div>
      <div>
        <h3>{tr('Para ejecutarlo de verdad')}</h3>
        <SinMotor motor={motor} />
      </div>
    </div>
  );
}
