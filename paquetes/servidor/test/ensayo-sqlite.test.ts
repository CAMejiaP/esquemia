import { diagramaVacio, ensayar, fotoDe } from '@esquemia/nucleo';
import { expect, test } from 'vitest';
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

test('deshacer devuelve los índices que no se dibujan con el nombre que tenían', async () => {
  const script = `CREATE TABLE a (id INTEGER PRIMARY KEY);
CREATE TABLE b (x INT NOT NULL, a INT NOT NULL REFERENCES a (id), PRIMARY KEY (a, x));
CREATE INDEX el_mio ON b (a);`;
  const leida = { script, base: '', esquema: '' };
  const foto = fotoDe('sqlite', leida, 'Ajena', diagramaVacio('sqlite'));
  const r = await enMemoria()(foto, { ...foto.contenido, relaciones: [] });
  expect(r.fallo).toBeUndefined();
  expect(r.deshacer).toContain('CREATE INDEX el_mio ON b (a);');
});
