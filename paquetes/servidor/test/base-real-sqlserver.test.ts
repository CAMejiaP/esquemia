import { VALIDOS } from '../../nucleo/test/casos-sqlserver.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { direccionesDe, probarConexion, probarCuenta, probarLectura } from './probar-base-real.ts';

const direcciones = direccionesDe('SQLSERVER_URLS');

probarLectura('sqlserver', direcciones, {
  ...VALIDOS,
  ...Object.fromEntries(plantillasDe('sqlserver')),
});

probarConexion('sqlserver', direcciones);

const [[, tienda] = []] = plantillasDe('sqlserver');
if (tienda) probarCuenta('sqlserver', direcciones, tienda);
