import { VALIDOS } from '../../nucleo/test/casos-postgres.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { direccionesDe, probarConexion, probarLectura } from './probar-base-real.ts';

probarLectura('postgresql', direccionesDe('POSTGRES_URLS'), {
  ...VALIDOS,
  ...Object.fromEntries(plantillasDe('postgresql')),
});

probarConexion('postgresql', direccionesDe('POSTGRES_URLS'));
