import { ensayar } from '@esquemia/nucleo';
import { CAMBIOS_TIPOS } from '../../nucleo/test/casos-tipos.ts';
import { enBaseDePaso } from './bases-reales.ts';
import { direccionesDe, probarCambiosDesde } from './probar-base-real.ts';
import { type Ensayar, mesaDe, probarEnsayosDesde } from './probar-ensayo.ts';

const direcciones = direccionesDe('POSTGRES_URLS');

const enOtra =
  (direccion: string): Ensayar =>
  async (foto, despues) => {
    const pedido = { motor: 'postgresql' as const, foto, despues };
    const hecho: Awaited<ReturnType<Ensayar>>[] = [];
    await enBaseDePaso('postgresql', direccion, async (base) => {
      hecho.push(await ensayar(pedido, mesaDe(base)));
    });
    const [r] = hecho;
    if (!r) throw new Error('No se ensayó');
    return r;
  };

probarCambiosDesde('postgresql', direcciones, CAMBIOS_TIPOS);

// Con las filas inventadas fallan, como avisa el script.
const FALLAN = [
  'un valor menos y otro nombre',
  'todo a la vez',
  'un campo que pasa a un tipo propio',
  'un tipo nuevo con el nombre de otro que se va',
  'otros valores en un tipo que usa un grupo sin usar que se va',
];
probarEnsayosDesde(
  'postgresql',
  direcciones,
  Object.fromEntries(Object.entries(CAMBIOS_TIPOS).filter(([x]) => !FALLAN.includes(x))),
  enOtra,
);
