import { VALIDOS } from '../../nucleo/test/casos-oracle.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { direccionesDe, probarLectura } from './probar-base-real.ts';

probarLectura('oracle', direccionesDe('ORACLE_URLS'), {
  ...VALIDOS,
  ...Object.fromEntries(plantillasDe('oracle')),
});
