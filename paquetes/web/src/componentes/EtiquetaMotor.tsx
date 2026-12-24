import { MOTORES, type Motor } from '@esquemia/nucleo';

export const EtiquetaMotor = ({ motor }: { motor: Motor }) => (
  <span className="motor" data-motor={motor}>
    {MOTORES.find((m) => m.id === motor)?.nombre}
  </span>
);
