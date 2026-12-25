import { VALIDOS } from '../../nucleo/test/casos-oracle.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { direccionesDe, probarConexion, probarCuenta, probarLectura } from './probar-base-real.ts';

probarLectura('oracle', direccionesDe('ORACLE_URLS'), {
  ...VALIDOS,
  ...Object.fromEntries(plantillasDe('oracle')),
});

probarConexion('oracle', direccionesDe('ORACLE_URLS'));

const [[, tienda] = []] = plantillasDe('oracle');
if (tienda) probarCuenta('oracle', direccionesDe('ORACLE_URLS'), tienda);
