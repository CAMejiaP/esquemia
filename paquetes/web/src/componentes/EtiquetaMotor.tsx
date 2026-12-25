import { type Motor, nombreMotor } from '@esquemia/nucleo';

export const EtiquetaMotor = ({ motor }: { motor: Motor }) => (
  <span className="motor" data-motor={motor}>
    {nombreMotor(motor)}
  </span>
);
