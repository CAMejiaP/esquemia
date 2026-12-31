import { cadena, cambiando, cambiosDe } from '../../nucleo/test/casos-cambios.ts';
import { VALIDOS } from '../../nucleo/test/casos-sqlserver.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { direccionesDe } from './probar-base-real.ts';
import {
  enLaboratorio,
  probarEnsayos,
  probarEnsayosDesde,
  probarScriptCompleto,
} from './probar-ensayo.ts';

const direcciones = direccionesDe('SQLSERVER_URLS');

probarEnsayos(
  'sqlserver',
  direcciones,
  {
    ...cambiosDe('sqlserver'),
    ...cadena({ ...VALIDOS, ...Object.fromEntries(plantillasDe('sqlserver')) }),
  },
  enLaboratorio('sqlserver'),
);

const AJENA = `
CREATE TABLE cliente (id int IDENTITY CONSTRAINT la_clave PRIMARY KEY, n varchar(30) NOT NULL UNIQUE,
  p decimal(8,2) DEFAULT 1, CONSTRAINT positivo CHECK (p >= 0));
CREATE INDEX [raro nombre] ON cliente (n, p);
CREATE TABLE pedido (id bigint PRIMARY KEY,
  c int CONSTRAINT mia REFERENCES cliente (id) ON DELETE CASCADE);`;

probarEnsayosDesde(
  'sqlserver',
  direcciones,
  {
    'nombres ajenos': [AJENA, cambiando({ 'cliente.n': { nombre: 'nombre', nulo: true } })],
    'otro tipo': [AJENA, cambiando({ 'cliente.p': { tipo: 'int', parametros: '' } })],
  },
  enLaboratorio('sqlserver'),
);

probarScriptCompleto('sqlserver');
