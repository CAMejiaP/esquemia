import { ensayar } from '@esquemia/nucleo';
import { cadena, cambiando, cambiosDe } from '../../nucleo/test/casos-cambios.ts';
import { VALIDOS } from '../../nucleo/test/casos-sqlite.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { enBaseDePaso } from './bases-reales.ts';
import { type Ensayar, mesaDe, probarEnsayos, probarEnsayosDesde } from './probar-ensayo.ts';

const enMemoria = (): Ensayar => async (foto, despues) => {
  const pedido = { motor: 'sqlite' as const, foto, despues };
  let r: Awaited<ReturnType<Ensayar>> | undefined;
  await enBaseDePaso('sqlite', 'en memoria', async (base) => {
    r = await ensayar(pedido, mesaDe(base));
  });
  if (!r) throw new Error('No se ensayó');
  return r;
};

probarEnsayos(
  'sqlite',
  ['en memoria'],
  {
    ...cambiosDe('sqlite'),
    ...cadena({ ...VALIDOS, ...Object.fromEntries(plantillasDe('sqlite')) }),
  },
  enMemoria,
);

const AJENA = `
CREATE TABLE cliente (id INTEGER PRIMARY KEY AUTOINCREMENT, n VARCHAR(30) NOT NULL UNIQUE, p DECIMAL(8,2) CHECK (p >= 0));
CREATE INDEX "raro nombre" ON cliente (n, p);
CREATE TABLE pedido (id INTEGER PRIMARY KEY, c INTEGER CONSTRAINT mia REFERENCES cliente (id) ON DELETE CASCADE);
CREATE VIEW v AS SELECT id, n FROM cliente;`;

probarEnsayosDesde(
  'sqlite',
  ['en memoria'],
  {
    'nombres ajenos': [AJENA, cambiando({ 'cliente.n': { nombre: 'nombre', nulo: true } })],
    'otro tipo': [AJENA, cambiando({ 'cliente.p': { tipo: 'INTEGER', parametros: '' } })],
  },
  enMemoria,
);
