import { VALIDOS } from '../../nucleo/test/casos-sqlserver.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { direccionesDe, probarLectura } from './probar-base-real.ts';

probarLectura('sqlserver', direccionesDe('SQLSERVER_URLS'), {
  ...VALIDOS,
  ...Object.fromEntries(plantillasDe('sqlserver')),
});
