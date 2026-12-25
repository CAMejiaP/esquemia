import { cadena, cambiosDe } from '../../nucleo/test/casos-cambios.ts';
import { VALIDOS } from '../../nucleo/test/casos-mysql.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { direccionesDe, probarCambios, probarPropuestas } from './probar-base-real.ts';

const direcciones = direccionesDe('MYSQL_URLS');

probarCambios('mysql', direcciones, {
  ...cambiosDe('mysql'),
  ...cadena({ ...VALIDOS, ...Object.fromEntries(plantillasDe('mysql')) }),
});

probarCambios('mysql', direcciones, cambiosDe('mysql'), { desdeScript: true });

probarPropuestas('mysql', direcciones, cambiosDe('mysql'));
