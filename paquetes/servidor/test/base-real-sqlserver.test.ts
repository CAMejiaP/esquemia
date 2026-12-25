import { VALIDOS } from '../../nucleo/test/casos-sqlserver.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { direccionesDe, probarConexion, probarLectura } from './probar-base-real.ts';

probarLectura('sqlserver', direccionesDe('SQLSERVER_URLS'), {
  ...VALIDOS,
  ...Object.fromEntries(plantillasDe('sqlserver')),
});

probarConexion('sqlserver', direccionesDe('SQLSERVER_URLS'));
