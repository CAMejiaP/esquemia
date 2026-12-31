import {
  type ContenidoDiagrama,
  cambiarCampo,
  diagramaVacio,
  ensayar,
  extensionesDe,
  fotoDe,
  fotoDePropuesta,
  generarScript,
} from '@esquemia/nucleo';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { cambiosDe } from '../../nucleo/test/casos-cambios.ts';
import { tienda } from '../../nucleo/test/casos-objetos.ts';
import {
  probarCompletos,
  probarCompletosMalos,
  probarCompletosQueFallanAlUsar,
} from '../../nucleo/test/probar-completo.ts';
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

    test('el script que crea todo', async () => {
      const completo = async (despues: ContenidoDiagrama) =>
        ensayar({ motor, despues }, await mesa());
      await probarCompletos(motor, completo);
      await probarCompletosMalos(motor, completo);
      if (motor !== 'sqlite') await probarCompletosQueFallanAlUsar(motor, completo);
    }, 120_000);
  });
}

test('ensayar con extensiones, y con un tipo que la base de prueba no tiene', async () => {
  const script = `
CREATE TABLE x (id int PRIMARY KEY, n citext, h hstore, l ltree, v vector(3), hv halfvec(2), g geometry(Point,4326) NOT NULL);`;
  const foto = fotoDe(
    'postgresql',
    { script, base: '', esquema: '' },
    '',
    diagramaVacio('postgresql'),
  );
  const [t] = foto.contenido.tablas;
  const campo = (nombre: string) => t?.campos.find((x) => x.nombre === nombre)?.id ?? '';
  const cambiar =
    (nombre: string, datos: Parameters<typeof cambiarCampo>[3]) => (c: ContenidoDiagrama) =>
      cambiarCampo(c, t?.id ?? '', campo(nombre), datos);
  const despues = [
    cambiar('v', { parametros: '4', nombre: 'w' }),
    cambiar('g', { nulo: true, nombre: 'lugar' }),
    cambiar('n', { tipo: 'text' }),
  ].reduce((c, f) => f(c), foto.contenido);
  const base = await abrirPostgres(false, extensionesDe(foto.contenido));
  const r = await ensayar(
    { motor: 'postgresql', foto, despues },
    { ejecutar: (sql) => base.ejecutar(sql as string), leer: () => base.leer() },
  );
  await base.cerrar();
  expect(r.avisos.join()).toContain('geometry(Point,4326)');
  expect(r.fallo?.mensaje).toMatch(/expected 4 dimensions/);
});

test('el script que crea todo, con un tipo que la base de prueba no tiene', async () => {
  const { contenido } = fotoDe(
    'postgresql',
    {
      script: 'CREATE TABLE x (id int PRIMARY KEY, g geometry(Point,4326));',
      base: '',
      esquema: '',
    },
    '',
    diagramaVacio('postgresql'),
  );
  const { base: _, ...c } = contenido;
  const vista = { id: 'v', x: 0, y: 0, clase: 'vista' as const, nombre: 'mala' };
  const despues: ContenidoDiagrama = {
    ...c,
    objetos: [{ ...vista, sql: 'CREATE VIEW mala AS\nSELECT no_hay\nFROM x' }],
  };
  const base = await abrirPostgres(false, extensionesDe(despues));
  const r = await ensayar(
    { motor: 'postgresql', despues },
    { ejecutar: (sql) => base.ejecutar(sql as string), leer: () => base.leer() },
  );
  await base.cerrar();
  expect(r.avisos.join()).toContain('geometry(Point,4326)');
  expect(r.fallo?.mensaje).toContain('no_hay');
  // La línea es la del script que se ve, que no lleva el tipo de repuesto.
  const lineas = generarScript('postgresql', despues).split('\n');
  expect(lineas[(r.fallo?.linea ?? 0) - 1]).toContain('no_hay');
});
