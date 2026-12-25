import { VALIDOS_MARIADB } from '../../nucleo/test/casos-mariadb.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { direccionesDe, probarLectura } from './probar-base-real.ts';

probarLectura('mariadb', direccionesDe('MARIADB_URLS'), {
  ...VALIDOS_MARIADB,
  ...Object.fromEntries(plantillasDe('mariadb')),
});
