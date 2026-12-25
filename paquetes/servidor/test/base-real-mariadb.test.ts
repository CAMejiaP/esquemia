import { VALIDOS_MARIADB } from '../../nucleo/test/casos-mariadb.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { direccionesDe, probarConexion, probarCuenta, probarLectura } from './probar-base-real.ts';

const direcciones = direccionesDe('MARIADB_URLS');

probarLectura('mariadb', direcciones, {
  ...VALIDOS_MARIADB,
  ...Object.fromEntries(plantillasDe('mariadb')),
});

probarConexion('mariadb', direcciones);

const [[, tienda] = []] = plantillasDe('mariadb');
if (tienda) probarCuenta('mariadb', direcciones, tienda);
