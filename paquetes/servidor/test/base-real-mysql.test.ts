import { VALIDOS } from '../../nucleo/test/casos-mysql.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { direccionesDe, probarConexion, probarCuenta, probarLectura } from './probar-base-real.ts';

const direcciones = direccionesDe('MYSQL_URLS');

probarLectura('mysql', direcciones, {
  ...VALIDOS,
  ...Object.fromEntries(plantillasDe('mysql')),
});

probarConexion('mysql', direcciones);

const [[, tienda] = []] = plantillasDe('mysql');
if (tienda) probarCuenta('mysql', direcciones, tienda);
