import { VALIDOS } from '../../nucleo/test/casos-oracle.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { direccionesDe, probarConexion, probarCuenta, probarLectura } from './probar-base-real.ts';

const direcciones = direccionesDe('ORACLE_URLS');

probarLectura('oracle', direcciones, {
  ...VALIDOS,
  ...Object.fromEntries(plantillasDe('oracle')),
});

probarConexion('oracle', direcciones);

const [[, tienda] = []] = plantillasDe('oracle');
if (tienda) probarCuenta('oracle', direcciones, tienda);
