import { cadena, cambiando, cambiosDe } from '../../nucleo/test/casos-cambios.ts';
import { VALIDOS_MARIADB } from '../../nucleo/test/casos-mariadb.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { direccionesDe } from './probar-base-real.ts';
import {
  enLaboratorio,
  probarEnsayos,
  probarEnsayosDesde,
  probarScriptCompleto,
} from './probar-ensayo.ts';

const direcciones = direccionesDe('MARIADB_URLS');

probarEnsayos(
  'mariadb',
  direcciones,
  {
    ...cambiosDe('mariadb'),
    ...cadena({ ...VALIDOS_MARIADB, ...Object.fromEntries(plantillasDe('mariadb')) }, [
      // Sus dos tablas llevan el mismo id en su condición, y un diagrama de verdad no.
      'restricciones con el mismo nombre',
      // MariaDB no convierte un UUID en una dirección.
      'INET6',
    ]),
  },
  enLaboratorio('mariadb'),
);

const AJENA = `
CREATE TABLE cliente (id int unsigned AUTO_INCREMENT PRIMARY KEY, n varchar(30) NOT NULL,
  p decimal(8,2), UNIQUE KEY unico (n), KEY \`raro nombre\` (n, p), CONSTRAINT positivo CHECK (p >= 0));
CREATE TABLE pedido (id bigint PRIMARY KEY, c int unsigned,
  CONSTRAINT mia FOREIGN KEY (c) REFERENCES cliente (id) ON DELETE CASCADE);`;

probarEnsayosDesde(
  'mariadb',
  direcciones,
  {
    'nombres ajenos': [AJENA, cambiando({ 'cliente.n': { nombre: 'nombre', nulo: true } })],
    'otro tipo': [AJENA, cambiando({ 'cliente.p': { tipo: 'INT', parametros: '' } })],
  },
  enLaboratorio('mariadb'),
);

probarScriptCompleto('mariadb');
