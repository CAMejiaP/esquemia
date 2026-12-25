import { VALIDOS } from '../../nucleo/test/casos-postgres.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { direccionesDe, probarConexion, probarCuenta, probarLectura } from './probar-base-real.ts';

const direcciones = direccionesDe('POSTGRES_URLS');

probarLectura('postgresql', direcciones, {
  ...VALIDOS,
  ...Object.fromEntries(plantillasDe('postgresql')),
});

probarConexion('postgresql', direcciones);

const [[, tienda] = []] = plantillasDe('postgresql');
if (tienda) probarCuenta('postgresql', direcciones, tienda);
