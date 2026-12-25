import { cadena, cambiosDe } from '../../nucleo/test/casos-cambios.ts';
import { VALIDOS_MARIADB } from '../../nucleo/test/casos-mariadb.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { direccionesDe, probarCambios } from './probar-base-real.ts';

probarCambios('mariadb', direccionesDe('MARIADB_URLS'), {
  ...cambiosDe('mariadb'),
  ...cadena({ ...VALIDOS_MARIADB, ...Object.fromEntries(plantillasDe('mariadb')) }, [
    // Sus dos tablas llevan el mismo id en su condición, y un diagrama de verdad no.
    'restricciones con el mismo nombre',
    // MariaDB no convierte un UUID en una dirección.
    'INET6',
  ]),
});

probarCambios('mariadb', direccionesDe('MARIADB_URLS'), cambiosDe('mariadb'), {
  desdeScript: true,
});
