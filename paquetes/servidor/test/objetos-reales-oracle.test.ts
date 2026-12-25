import { cambiosDeObjetos, conEsqueletos, escritosAMano } from '../../nucleo/test/casos-objetos.ts';
import {
  direccionesDe,
  probarCambios,
  probarCuenta,
  probarLectura,
  probarPropuestas,
} from './probar-base-real.ts';

const direcciones = direccionesDe('ORACLE_URLS');

probarLectura('oracle', direcciones, {
  esqueletos: conEsqueletos('oracle'),
  'escritos a mano': escritosAMano('oracle'),
});
probarCambios('oracle', direcciones, cambiosDeObjetos('oracle'));
probarPropuestas('oracle', direcciones, cambiosDeObjetos('oracle'));
probarCuenta('oracle', direcciones, conEsqueletos('oracle'));
