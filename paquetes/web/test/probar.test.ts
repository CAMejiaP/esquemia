import {
  type ContenidoDiagrama,
  correr,
  crearObjeto,
  llamadaInicial,
  type Objeto,
  type Prueba,
  planear,
} from '@esquemia/nucleo';
import { afterAll, describe, expect, test } from 'vitest';
import { conEsqueletos, escritosAMano, tienda } from '../../nucleo/test/casos-objetos.ts';
import { VALIDOS as DE_POSTGRES } from '../../nucleo/test/casos-postgres.ts';
import { VALIDOS as DE_SQLITE } from '../../nucleo/test/casos-sqlite.ts';
import { grabarErrores } from '../../nucleo/test/grabar-errores.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { probarFallos, probarLargos } from '../../nucleo/test/probar-fallos.ts';
import { abrirPostgres } from '../src/probar/postgres.ts';
import { abrirSqlite } from '../src/probar/sqlite.ts';

type Motor = 'postgresql' | 'sqlite';
let postgres: Awaited<ReturnType<typeof abrirPostgres>> | undefined;
afterAll(() => postgres?.cerrar());

/** Abrir PostgreSQL tarda un segundo: aquí se vacía y se vuelve a usar. */
async function abrir(motor: Motor) {
  if (motor === 'sqlite') return abrirSqlite();
  postgres ??= await abrirPostgres(true, ['citext', 'hstore', 'ltree', 'vector']);
  await postgres.ejecutar('ROLLBACK');
  await postgres.ejecutar('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  await postgres.ejecutar('DISCARD ALL');
  postgres.mensajes();
  return postgres;
}

const probar = async (motor: Motor, c: ContenidoDiagrama, o: Objeto, prueba?: Prueba) =>
  correr(planear(motor, c, o, prueba), await abrir(motor));

const objetoDe = (c: ContenidoDiagrama, nombre: string) => {
  const o = c.objetos?.find((x) => x.nombre === nombre);
  if (!o) throw new Error(`no hay ${nombre}`);
  return o;
};
const con = (motor: Motor, clase: Objeto['clase'], nombre: string, sql: string) =>
  crearObjeto(tienda(motor), { clase, nombre, sql, x: 0, y: 0 });

for (const motor of ['postgresql', 'sqlite'] as const) {
  describe(motor, () => {
    test('todo lo que sale de Esquemia se prueba sin tocar nada', {
      timeout: 120_000,
    }, async () => {
      for (const c of [conEsqueletos(motor), escritosAMano(motor)]) {
        for (const o of c.objetos ?? []) {
          const r = await probar(motor, c, o);
          expect(r, `${o.nombre}\n${llamadaInicial(motor, c, o)}`).not.toHaveProperty('fallo');
          expect(r.avisos, o.nombre).toEqual([]);
        }
      }
    });

    test('no avisa de nada en el código que funciona', async () => {
      await probarLargos(motor, (c, o) => probar(motor, c, o));
    });

    test('explica cada error, y el arreglo que ofrece lo arregla', {
      timeout: 120_000,
    }, async () => {
      await probarFallos(motor, (c, o) => probar(motor, c, o));
      await grabarErrores(motor, (c, o) => probar(motor, c, o));
    });

    test('las filas inventadas entran en cualquier diagrama', { timeout: 120_000 }, async () => {
      const casos = {
        ...(motor === 'sqlite' ? DE_SQLITE : DE_POSTGRES),
        ...Object.fromEntries(plantillasDe(motor)),
      };
      for (const [nombre, c] of Object.entries(casos)) {
        const r = await correr(planearTodo(motor, c), await abrir(motor));
        expect(r.fallo, nombre).toBeUndefined();
        // Una condición cualquiera no se puede adivinar: se dice, y la persona cambia las filas.
        expect(
          r.avisos.filter((x) => !/CHECK constraint|check constraint/.test(x)),
          nombre,
        ).toEqual([]);
      }
    });
  });
}

/** El plan de una vista que lee de todas las tablas. */
function planearTodo(motor: Motor, c: ContenidoDiagrama) {
  const nombres = c.tablas.map((t) => `"${t.nombre.replaceAll('"', '""')}"`);
  const vista: Objeto = {
    id: 'v',
    clase: 'vista',
    nombre: 'v_de_prueba',
    sql: `CREATE VIEW v_de_prueba AS ${nombres.map((n) => `SELECT 1 AS uno FROM ${n}`).join(' UNION ALL ') || 'SELECT 1 AS uno'}`,
    x: 0,
    y: 0,
  };
  return planear(motor, { ...c, objetos: [vista] }, vista);
}

test('PostgreSQL: enseña lo que cambió, lo que devolvió y lo que dijo', async () => {
  const c = con(
    'postgresql',
    'procedimiento',
    'mover',
    `CREATE PROCEDURE mover(cual int, INOUT total int) LANGUAGE plpgsql AS $$
BEGIN
  UPDATE cliente SET saldo = saldo + 5 WHERE id = cual;
  DELETE FROM pedido WHERE id = 2;
  INSERT INTO cliente (saldo) VALUES (100);
  RAISE NOTICE 'listo %', cual;
  SELECT count(*) INTO total FROM cliente;
END $$`,
  );
  const r = await probar('postgresql', c, objetoDe(c, 'mover'), {
    datos: [],
    llamada: 'CALL mover(1, NULL);\nSELECT 1 AS uno, NULL AS nada;',
  });
  expect(r.fallo).toBeUndefined();
  expect(r.tablas).toEqual([
    { columnas: ['total'], filas: [['4']], total: 1 },
    { columnas: ['uno', 'nada'], filas: [['1', null]], total: 1 },
  ]);
  expect(r.mensajes).toEqual(['listo 1']);
  expect(r.cambios).toEqual([
    {
      tabla: 'cliente',
      columnas: ['id', 'saldo'],
      nuevas: [['4', '100']],
      borradas: [],
      cambiadas: [{ antes: ['1', '1'], despues: ['1', '6'] }],
    },
    {
      tabla: 'pedido',
      columnas: ['id', 'cliente_id', 'total final'],
      nuevas: [],
      borradas: [['2', '2', '2']],
      cambiadas: [],
    },
  ]);
});

test('PostgreSQL: dice en qué línea está cada error', async () => {
  const fallo = async (clase: Objeto['clase'], sql: string, llamada?: string) => {
    const c = con('postgresql', clase, 'x', sql);
    const prueba = llamada ? { datos: [], llamada } : undefined;
    return (await probar('postgresql', c, objetoDe(c, 'x'), prueba)).fallo;
  };
  expect(await fallo('vista', '\nCREATE VIEW x AS\nSELECT nada\nFROM cliente')).toMatchObject({
    fase: 'objeto',
    linea: 3,
    mensaje: expect.stringContaining('nada'),
  });
  const cuerpo = (linea: string) =>
    `CREATE FUNCTION x()\nRETURNS int\nLANGUAGE plpgsql AS $$\nBEGIN\n  ${linea}\n  RETURN 1;\nEND $$`;
  expect(await fallo('funcion', cuerpo('ESTO no va;'))).toMatchObject({ fase: 'objeto', linea: 5 });
  expect(await fallo('funcion', cuerpo("RAISE EXCEPTION 'no se puede';"))).toMatchObject({
    fase: 'llamada',
    nombre: 'x',
    linea: 5,
    mensaje: 'no se puede',
  });
  expect(await fallo('funcion', cuerpo('PERFORM 1/0;'))).toMatchObject({ linea: 5, nombre: 'x' });
  expect(
    await fallo('vista', 'CREATE VIEW x AS SELECT 1 AS a', 'SELECT 1;\n\nSELECT b FROM x;'),
  ).toMatchObject({ fase: 'llamada', linea: 3 });
});

test('PostgreSQL: un COMMIT dentro de un procedimiento también se puede probar', async () => {
  const c = con(
    'postgresql',
    'procedimiento',
    'x',
    'CREATE PROCEDURE x() LANGUAGE plpgsql AS $$ BEGIN DELETE FROM pedido; COMMIT; PERFORM 1/0; END $$',
  );
  const r = await probar('postgresql', c, objetoDe(c, 'x'));
  expect(r.fallo).toMatchObject({ mensaje: 'division by zero' });
  expect(r.cambios).toMatchObject([{ tabla: 'pedido', borradas: [{}, {}, {}] }]);
});

test('un trigger de PostgreSQL falla en la línea de su función', async () => {
  const c = con(
    'postgresql',
    'trigger',
    'x',
    `CREATE FUNCTION otra() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.saldo > 3 THEN
    RAISE EXCEPTION 'demasiado' USING HINT = 'pon menos';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER x BEFORE INSERT ON cliente FOR EACH ROW EXECUTE FUNCTION otra()`,
  );
  const r = await probar('postgresql', c, objetoDe(c, 'x'));
  expect(r.fallo).toMatchObject({ linea: 4, nombre: 'x', mensaje: 'demasiado\npon menos' });
});

test('SQLite: un trigger enseña lo que hizo, y el error dice su línea', async () => {
  const c = con(
    'sqlite',
    'trigger',
    't',
    'CREATE TRIGGER t AFTER INSERT ON cliente FOR EACH ROW BEGIN\n  UPDATE pedido SET "total final" = 0 WHERE id = 1;\nEND',
  );
  const r = await probar('sqlite', c, objetoDe(c, 't'));
  expect(r.fallo).toBeUndefined();
  expect(r.cambios.map((x) => [x.tabla, x.nuevas.length, x.cambiadas.length])).toEqual([
    ['cliente', 1, 0],
    ['pedido', 0, 1],
  ]);
  const mala = con('sqlite', 'vista', 'v', 'CREATE VIEW v AS\nSELECT 1\nFORM cliente');
  expect((await probar('sqlite', mala, objetoDe(mala, 'v'))).fallo).toMatchObject({
    fase: 'objeto',
    linea: 3,
  });
});

test('SQLite no puede abrir otros archivos', async () => {
  const c = con('sqlite', 'vista', 'v', 'CREATE VIEW v AS SELECT 1 AS uno');
  const llamada = "ATTACH 'otra.db' AS otra";
  const r = await probar('sqlite', c, objetoDe(c, 'v'), { datos: [], llamada });
  expect(r.fallo?.mensaje).toMatch(/too many attached/);
});

test('las filas que cambia la persona mandan, y una mala no detiene la prueba', async () => {
  const c = con('postgresql', 'vista', 'v', 'CREATE VIEW v AS SELECT saldo FROM cliente');
  const saldo = c.tablas[0]?.campos.find((x) => x.nombre === 'saldo')?.id ?? '';
  const id = c.tablas[0]?.campos.find((x) => x.pk)?.id ?? '';
  const r = await probar('postgresql', c, objetoDe(c, 'v'), {
    datos: [
      {
        tabla: 'cli',
        filas: [{ [saldo]: '7' }, { [saldo]: 'x' }, { [id]: '1', [saldo]: '8' }, { [saldo]: null }],
      },
    ],
    llamada: 'SELECT * FROM v ORDER BY 1',
  });
  expect(r.tablas[0]?.filas).toEqual([['7'], [null]]);
  expect(r.avisos).toEqual([
    'La fila 2 de cliente no se puso: saldo debe ser un número entero.',
    expect.stringContaining('La fila 3 de cliente no se puso: duplicate key'),
  ]);
});

test('lo que se escribe para probar puede usar otras tablas del diagrama', async () => {
  const c = con('sqlite', 'vista', 'v', 'CREATE VIEW v AS SELECT 1 AS uno');
  const llamada = 'DELETE FROM pedido WHERE id = 1; SELECT count(*) AS n FROM Cliente';
  const r = await probar('sqlite', c, objetoDe(c, 'v'), { datos: [], llamada });
  expect(r).toMatchObject({ tablas: [{ filas: [['3']] }], cambios: [{ tabla: 'pedido' }] });
});
