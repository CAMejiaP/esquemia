import { type Motor, nombreMotor } from '@esquemia/nucleo';

/** El nombre junto a su logo. MongoDB pide el ® para dejar usar el suyo. */
export const marcaMotor = (motor: Motor) => nombreMotor(motor) + (motor === 'mongodb' ? '®' : '');
