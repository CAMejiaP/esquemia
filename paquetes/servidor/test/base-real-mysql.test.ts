import { VALIDOS } from '../../nucleo/test/casos-mysql.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { direccionesDe, probarConexion, probarCuenta, probarLectura } from './probar-base-real.ts';

probarLectura('mysql', direccionesDe('MYSQL_URLS'), {
  ...VALIDOS,
  ...Object.fromEntries(plantillasDe('mysql')),
});

probarConexion('mysql', direccionesDe('MYSQL_URLS'));

const [[, tienda] = []] = plantillasDe('mysql');
if (tienda) probarCuenta('mysql', direccionesDe('MYSQL_URLS'), tienda);
