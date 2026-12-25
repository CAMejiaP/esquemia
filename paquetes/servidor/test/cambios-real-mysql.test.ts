import { cadena, cambiosDe } from '../../nucleo/test/casos-cambios.ts';
import { VALIDOS } from '../../nucleo/test/casos-mysql.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { direccionesDe, probarCambios } from './probar-base-real.ts';

probarCambios('mysql', direccionesDe('MYSQL_URLS'), {
  ...cambiosDe('mysql'),
  ...cadena({ ...VALIDOS, ...Object.fromEntries(plantillasDe('mysql')) }),
});

probarCambios('mysql', direccionesDe('MYSQL_URLS'), cambiosDe('mysql'), { desdeScript: true });
