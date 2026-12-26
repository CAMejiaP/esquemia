import { ensayar, fotoDePropuesta } from '@esquemia/nucleo';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { cambiosDe } from '../../nucleo/test/casos-cambios.ts';
import { tienda } from '../../nucleo/test/casos-objetos.ts';
import { abrirPostgres } from '../src/probar/postgres.ts';
import { abrirSqlite } from '../src/probar/sqlite.ts';
import type { BaseAqui } from '../src/probar/trabajar.ts';

const ABRIR = { postgresql: () => abrirPostgres(false), sqlite: abrirSqlite };

for (const motor of ['postgresql', 'sqlite'] as const) {
  describe(`ensayar en el navegador: ${motor}`, () => {
    let base: BaseAqui;
    beforeAll(async () => {
      base = await ABRIR[motor]();
    });
    afterAll(async () => {
      await base.cerrar();
    });
    const mesa = async () => {
      if (motor === 'sqlite') {
        await base.cerrar();
        base = await abrirSqlite();
      } else {
        await base.ejecutar('ROLLBACK');
        await base.ejecutar('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
        await base.ejecutar('DISCARD ALL');
      }
      return { ejecutar: (sql: unknown) => base.ejecutar(sql as string), leer: () => base.leer() };
    };

    test.for(Object.entries(cambiosDe(motor)))('%s', async ([, [antes, despues]]) => {
      const foto = fotoDePropuesta({ motor, nombre: 'x' }, null, antes);
      const r = await ensayar({ motor, foto, despues }, await mesa());
      // Con filas inventadas, un cambio que dice que puede fallar a veces falla.
      if (r.fallo?.paso === 'cambiar' && r.advertencias.length) return;
      expect(r.fallo, r.deshacer).toBeUndefined();
      expect(r.sinVolver, r.deshacer).toEqual([]);
    });

    test('con vistas, funciones y triggers', async () => {
      const antes = tienda(motor);
      const foto = fotoDePropuesta({ motor, nombre: 'x' }, null, { ...antes, objetos: [] });
      const r = await ensayar({ motor, foto, despues: antes }, await mesa());
      expect(r).toMatchObject({ distintas: [], sinVolver: [] });
      expect(r.fallo, r.deshacer).toBeUndefined();
      const quitar = fotoDePropuesta({ motor, nombre: 'x' }, null, antes);
      const v = await ensayar(
        { motor, foto: quitar, despues: { ...antes, objetos: [] } },
        await mesa(),
      );
      expect(v).toMatchObject({ distintas: [], sinVolver: [] });
      expect(v.fallo, v.deshacer).toBeUndefined();
    });
  });
}
