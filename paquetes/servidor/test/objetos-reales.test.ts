import { cambiosDeObjetos, conEsqueletos, escritosAMano } from '../../nucleo/test/casos-objetos.ts';
import {
  probarCambios,
  probarCuenta,
  probarLectura,
  probarPropuestas,
} from './probar-base-real.ts';

/** Oracle va en objetos-reales-oracle.test.ts: sus pruebas comparten un esquema. */
for (const motor of ['mysql', 'mariadb', 'postgresql', 'sqlserver'] as const) {
  const direcciones = process.env[`${motor.toUpperCase().replace('POSTGRESQL', 'POSTGRES')}_URLS`]
    ?.split(',')
    .filter(Boolean);
  if (!direcciones?.length) continue;
  probarLectura(motor, direcciones, {
    esqueletos: conEsqueletos(motor),
    'escritos a mano': escritosAMano(motor),
  });
  probarCambios(motor, direcciones, cambiosDeObjetos(motor));
  probarPropuestas(motor, direcciones, cambiosDeObjetos(motor));
  probarCuenta(motor, direcciones, conEsqueletos(motor));
}

probarCambios('sqlite', ['en memoria'], cambiosDeObjetos('sqlite'));
probarPropuestas('sqlite', ['en memoria'], cambiosDeObjetos('sqlite'));
