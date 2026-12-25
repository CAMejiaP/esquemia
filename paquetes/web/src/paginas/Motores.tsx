import type { Motor } from '@esquemia/nucleo';
import { IconoMotor } from '../componentes/IconoMotor.tsx';
import { marcaMotor } from '../componentes/marcaMotor.ts';

/** Los logos de los motores que usa un proyecto. */
export const Motores = ({ motores }: { motores: Motor[] }) => (
  <span className="motores-usados">
    {motores.map((m) => (
      <IconoMotor key={m} motor={m} conNombre={marcaMotor(m)} />
    ))}
  </span>
);
