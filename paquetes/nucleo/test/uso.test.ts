import { describe, expect, test } from 'vitest';
import {
  analizar,
  cambiarCampo,
  cambiarTabla,
  crearObjeto,
  type Motor,
  quienUsa,
  terminarNombre,
  terminarNombreTabla,
} from '../src/index.ts';
import {
  campoDe,
  conEsqueletos,
  escritosAMano,
  resumenPorCliente,
  tienda,
} from './casos-objetos.ts';

const SQL = ['mysql', 'mariadb', 'postgresql', 'sqlite', 'sqlserver', 'oracle'] as const;

const con = (motor: Motor, sql: string, coleccion?: string) =>
  crearObjeto(
    tienda(motor),
    { clase: 'vista', nombre: 'v', sql, x: 0, y: 0, ...(coleccion && { coleccion }) },
    'v',
  );
const textoDe = (c: ReturnType<typeof con>) => c.objetos?.[0]?.sql;

describe.each(SQL)('en %s', (motor) => {
  test('dice quién usa un campo, y en qué línea', () => {
    const c = escritosAMano(motor);
    const saldo = campoDe(c, 'cli', 'saldo');
    const usan = quienUsa(motor, c, 'cli', saldo);
    expect(usan.map((x) => x.objeto.nombre)).toEqual(
      motor === 'sqlite' ? ['deudores', 'sin_negativos'] : ['deudores', 'cobrar', 'sin_negativos'],
    );
    expect(usan.every((x) => x.linea >= 1)).toBe(true);
    expect(usan[0]?.linea).toBe(2);
  });

  test('un nombre nuevo pasa a los textos, y siguen sin nada roto', () => {
    for (const c of [escritosAMano(motor), conEsqueletos(motor)]) {
      const saldo = campoDe(c, 'cli', 'saldo');
      let d = cambiarCampo(c, 'cli', saldo, { nombre: 'lo que debe' });
      d = cambiarTabla(d, 'cli', { nombre: 'comprador' });
      for (const o of d.objetos ?? []) {
        expect(o.sql).not.toMatch(/\bsaldo\b|\bcliente\b/);
        expect(analizar(motor, d, o).rotos).toEqual([]);
      }
      // Los mismos la usan antes y después.
      const nombres = (x: typeof c) => quienUsa(motor, x, 'cli').map((y) => y.objeto.nombre);
      expect(nombres(d)).toEqual(nombres(c));
    }
  });
});

test('no confunde un alias, un parámetro, un texto ni un comentario con un campo', () => {
  const c = con(
    'mysql',
    "CREATE VIEW v AS\nSELECT p.id AS saldo, 'saldo' AS x -- saldo\nFROM pedido p, cliente AS k\nWHERE k.saldo > 1",
  );
  const d = cambiarCampo(c, 'cli', campoDe(c, 'cli', 'saldo'), { nombre: 'debe' });
  expect(textoDe(d)).toBe(
    "CREATE VIEW v AS\nSELECT p.id AS saldo, 'saldo' AS x -- saldo\nFROM pedido p, cliente AS k\nWHERE k.`debe` > 1",
  );
  const f = crearObjeto(tienda('mysql'), {
    clase: 'funcion',
    nombre: 'f',
    sql: 'CREATE FUNCTION f(saldo INT) RETURNS INT RETURN (SELECT COUNT(*) FROM cliente WHERE id = saldo)',
    x: 0,
    y: 0,
  });
  const saldo = campoDe(f, 'cli', 'saldo');
  expect(quienUsa('mysql', f, 'cli', saldo)).toMatchObject([{ seguro: false }]);
  expect(cambiarCampo(f, 'cli', saldo, { nombre: 'debe' }).objetos).toEqual(f.objetos);
});

test('`id` sin tabla puede ser de cualquiera de las dos: no lo cambia', () => {
  const c = con('mysql', 'CREATE VIEW v AS SELECT id FROM cliente JOIN pedido USING (id)');
  expect(textoDe(cambiarCampo(c, 'cli', campoDe(c, 'cli', 'id'), { nombre: 'nro' }))).toBe(
    textoDe(c),
  );
});

test('dice qué nombra que ya no está, y cuándo no se puede saber', () => {
  const de = (motor: Motor, sql: string) => {
    const c = con(motor, sql);
    return analizar(motor, c, c.objetos?.[0] as NonNullable<typeof c.objetos>[number]);
  };
  expect(de('mysql', 'CREATE VIEW v AS\nSELECT c.nombre\nFROM cliente c').rotos).toEqual([
    { tabla: 'cliente', campo: 'nombre', linea: 2 },
  ]);
  // De una consulta con nombre no se sabe qué campos tiene.
  expect(de('mysql', 'CREATE VIEW v AS WITH c AS (SELECT 1 AS n) SELECT c.n FROM c').rotos).toEqual(
    [],
  );
  expect(
    de(
      'postgresql',
      "CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$\nBEGIN\n  EXECUTE format('DELETE FROM %I', t);\nEND $$",
    ).dinamico,
  ).toBe(3);
  expect(
    de('postgresql', 'CREATE TRIGGER t AFTER INSERT ON cliente EXECUTE FUNCTION f()').dinamico,
  ).toBeNull();
  expect(de('sqlserver', 'CREATE PROC p AS\nEXEC otro 1;\nEXEC(@sql)').dinamico).toBe(3);
  expect(de('mysql', 'CREATE PROCEDURE p() BEGIN\nPREPARE x FROM @y; END').dinamico).toBe(2);
});

test('mientras se escribe el nombre no cambia nada; al terminar, sí', () => {
  const c = con('postgresql', 'CREATE VIEW v AS SELECT cliente.saldo FROM cliente');
  const saldo = campoDe(c, 'cli', 'saldo');
  let d = cambiarCampo(c, 'cli', saldo, { nombre: 'Debe' }, { escribiendo: true });
  d = cambiarTabla(d, 'cli', { nombre: 'persona' }, { escribiendo: true });
  expect(textoDe(d)).toBe(textoDe(c));
  d = terminarNombreTabla(d, 'cli', 'cliente');
  d = terminarNombre(d, 'cli', saldo, 'saldo');
  expect(textoDe(d)).toBe('CREATE VIEW v AS SELECT persona."Debe" FROM persona');
});

test('en MongoDB sigue a las colecciones, y los campos solo se avisan', () => {
  const c = con(
    'mongodb',
    '[\n  { $lookup: { from: "pedido", localField: "_id", foreignField: "x", as: "p" } },\n  { $match: { saldo: 1 } }\n]',
    'cli',
  );
  expect(quienUsa('mongodb', c, 'ped')).toMatchObject([{ linea: 2, seguro: true }]);
  expect(quienUsa('mongodb', c, 'cli', campoDe(c, 'cli', 'saldo'))).toMatchObject([
    { linea: 3, seguro: false },
  ]);
  expect(textoDe(cambiarTabla(c, 'ped', { nombre: 'venta' }))).toContain('from: "venta"');
});

test('una vista armada usa sus tablas y sus campos', () => {
  const c = tienda('mysql');
  const armada = crearObjeto(c, {
    clase: 'vista',
    nombre: 'v',
    sql: '',
    x: 0,
    y: 0,
    armado: resumenPorCliente(c),
  });
  expect(quienUsa('mysql', armada, 'ped', campoDe(c, 'ped', 'total final'))).toHaveLength(1);
  expect(quienUsa('mysql', armada, 'cli', campoDe(c, 'cli', 'saldo'))).toHaveLength(0);
});
