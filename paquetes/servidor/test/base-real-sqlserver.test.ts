import { VALIDOS } from '../../nucleo/test/casos-sqlserver.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { direccionesDe, probarConexion, probarCuenta, probarLectura } from './probar-base-real.ts';

probarLectura('sqlserver', direccionesDe('SQLSERVER_URLS'), {
  ...VALIDOS,
  ...Object.fromEntries(plantillasDe('sqlserver')),
});

probarConexion('sqlserver', direccionesDe('SQLSERVER_URLS'));

const [[, tienda] = []] = plantillasDe('sqlserver');
if (tienda) probarCuenta('sqlserver', direccionesDe('SQLSERVER_URLS'), tienda);
