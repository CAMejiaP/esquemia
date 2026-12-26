import { ensayar } from '@esquemia/nucleo';
import { cadena, cambiando, cambiosDe } from '../../nucleo/test/casos-cambios.ts';
import { VALIDOS } from '../../nucleo/test/casos-postgres.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { enBaseDePaso } from './bases-reales.ts';
import { direccionesDe } from './probar-base-real.ts';
import { type Ensayar, mesaDe, probarEnsayos, probarEnsayosDesde } from './probar-ensayo.ts';

const direcciones = direccionesDe('POSTGRES_URLS');

const enOtra =
  (direccion: string): Ensayar =>
  async (foto, despues) => {
    const pedido = { motor: 'postgresql' as const, foto, despues };
    let r: Awaited<ReturnType<Ensayar>> | undefined;
    await enBaseDePaso('postgresql', direccion, async (base) => {
      r = await ensayar(pedido, mesaDe(base));
    });
    if (!r) throw new Error('No se ensayó');
    return r;
  };

probarEnsayos(
  'postgresql',
  direcciones,
  {
    ...cambiosDe('postgresql'),
    ...cadena({ ...VALIDOS, ...Object.fromEntries(plantillasDe('postgresql')) }),
  },
  enOtra,
);

const AJENA = `
CREATE TYPE estado AS ENUM ('a', 'b', 'c');
CREATE TABLE cliente (id serial CONSTRAINT la_clave PRIMARY KEY, n varchar(30) NOT NULL,
  e estado NOT NULL DEFAULT 'a', f estado, p numeric(8,2), CONSTRAINT unico UNIQUE (n), CONSTRAINT positivo CHECK (p >= 0));
CREATE INDEX "raro nombre" ON cliente (n, p);
CREATE TABLE pedido (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  c integer CONSTRAINT mia REFERENCES cliente (id) ON DELETE CASCADE);`;

probarEnsayosDesde(
  'postgresql',
  direcciones,
  {
    'nombres ajenos': [AJENA, cambiando({ 'cliente.n': { nombre: 'nombre', nulo: true } })],
    'otro tipo': [AJENA, cambiando({ 'cliente.p': { tipo: 'integer', parametros: '' } })],
    'enum compartido': [
      AJENA,
      cambiando({
        'cliente.f': {
          valores: ['a', 'c', 'x', 'b'],
          postgres: { lista: false, actualizar: false },
        },
      }),
    ],
    'serial más grande': [
      AJENA,
      cambiando({ 'cliente.id': { tipo: 'bigint' }, 'pedido.c': { tipo: 'bigint' } }),
    ],
  },
  enOtra,
);
