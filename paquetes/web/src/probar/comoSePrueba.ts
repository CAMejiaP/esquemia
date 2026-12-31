import type { Motor } from '@esquemia/nucleo';
import { seRevisa } from '../revisar/leer.ts';
import { enNavegador } from './probar.ts';

/** Qué se puede hacer aquí con el código de un motor. */
export type ComoSePrueba = 'servidor' | 'navegador' | 'revisa' | 'falta';

/** Si la instalación tiene un motor de prueba, es de la versión que eligió quien la administra. */
export const comoSePrueba = (motor: Motor, motoresDePrueba: readonly Motor[]): ComoSePrueba =>
  motoresDePrueba.includes(motor)
    ? 'servidor'
    : enNavegador(motor)
      ? 'navegador'
      : seRevisa(motor)
        ? 'revisa'
        : 'falta';
