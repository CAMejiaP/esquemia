import { describe, expect, test } from 'vitest';
import {
  type Campo,
  type ClaseObjeto,
  crearObjeto,
  explicarFallo,
  leerFirma,
  leerTablasDeVista,
  leerTrigger,
  MOTORES,
  type MotorSql,
  type Objeto,
  pistasDe,
  sugerir,
} from '../src/index.ts';
import { LARGOS } from './casos-largos.ts';
import { conEsqueletos, escritosAMano, tienda } from './casos-objetos.ts';

const SQL = MOTORES.map((m) => m.id).filter((m) => m !== 'mongodb');

function de(motor: MotorSql, clase: ClaseObjeto, sql: string) {
  const c = crearObjeto(tienda(motor), { clase, nombre: 'caso', sql, x: 0, y: 0 }, 'x');
  const o = c.objetos?.find((x) => x.id === 'x') as Objeto;
  return { c, o, pistas: pistasDe(motor, c, o) };
}

describe.each(SQL)('%s', (motor) => {
  test('no se queja de lo que funciona', () => {
    for (const c of [conEsqueletos(motor), escritosAMano(motor)]) {
      for (const o of c.objetos ?? []) {
        expect(pistasDe(motor, c, o), o.sql).toEqual([]);
      }
    }
  });

  test('dice qué alias no es de la consulta, y ofrece el que sí', () => {
    const { c, pistas } = de(motor, 'vista', 'CREATE VIEW caso AS\nSELECT k.saldo FROM cliente c');
    expect(pistas).toMatchObject([{ linea: 2, arreglo: { etiqueta: 'Cambiar por c' } }]);
    expect(pistas[0]?.arreglo?.aplicar(c).objetos?.at(-1)?.sql).toContain('SELECT c.saldo');
  });

  test('deja quietos los esquemas, las secuencias y las tablas de afuera', () => {
    for (const consulta of [
      'SELECT c.saldo FROM dbo.cliente c',
      'SELECT cliente.saldo FROM cliente',
      'SELECT c.saldo FROM cliente c WHERE EXISTS (SELECT 1 FROM pedido p WHERE p.cliente_id = c.id)',
      'SELECT x.uno FROM (SELECT c.saldo AS uno FROM cliente c) x',
      'WITH x AS (SELECT id AS uno FROM cliente) SELECT x.uno FROM x',
    ]) {
      expect(de(motor, 'vista', `CREATE VIEW caso AS ${consulta}`).pistas, consulta).toEqual([]);
    }
  });
});

test('no se queja de lo que otros motores no tienen', () => {
  const buenos: [MotorSql, ClaseObjeto, string][] = [
    [
      'sqlserver',
      'funcion',
      `CREATE FUNCTION caso(@n int) RETURNS @t TABLE (i int PRIMARY KEY, c int) AS
BEGIN
  INSERT INTO @t (i, c) SELECT id, saldo FROM cliente WHERE id < @n;
  UPDATE @t SET c = 0 WHERE i = 1;
  RETURN;
END`,
    ],
    [
      'oracle',
      'procedimiento',
      `CREATE OR REPLACE PROCEDURE caso IS
BEGIN
  INSERT ALL
    WHEN saldo > 1 THEN INTO pedido (cliente_id) VALUES (id)
    ELSE INTO pedido (cliente_id, "total final") VALUES (id, 0)
  SELECT id, saldo FROM cliente;
  INSERT ALL
    INTO pedido (cliente_id) VALUES (id)
    INTO pedido (cliente_id) VALUES (doble)
  SELECT id, id * 2 doble FROM cliente;
END;`,
    ],
    [
      'oracle',
      'vista',
      `CREATE OR REPLACE VIEW caso AS
SELECT m.ini FROM pedido
MATCH_RECOGNIZE (
  PARTITION BY cliente_id ORDER BY id
  MEASURES FIRST(a.id) AS ini, LAST(b.id) AS fin
  ONE ROW PER MATCH
  PATTERN (a b*)
  DEFINE b AS b."total final" > PREV(b."total final")
) m WHERE m.fin > 1`,
    ],
  ];
  for (const [motor, clase, sql] of buenos) expect(de(motor, clase, sql).pistas, sql).toEqual([]);
  // Lo malo de al lado se sigue viendo.
  const { pistas } = de(
    'sqlserver',
    'funcion',
    `CREATE FUNCTION caso() RETURNS @t TABLE (i int) AS
BEGIN
  INSERT INTO @x (i) VALUES (1);
  RETURN;
END`,
  );
  expect(pistas).toMatchObject([{ linea: 3, mensaje: '@x no está declarado' }]);
});

test('un arreglo viejo no toca un código que ya cambió', () => {
  const { c, pistas } = de('postgresql', 'vista', 'CREATE VIEW caso AS SELECT k.id FROM cliente c');
  const otro = {
    ...c,
    objetos: c.objetos?.map((x) => ({ ...x, sql: 'CREATE VIEW caso AS SELECT 1' })),
  } as typeof c;
  expect(pistas[0]?.arreglo?.aplicar(otro).objetos?.at(-1)?.sql).toBe(
    'CREATE VIEW caso AS SELECT 1',
  );
});

test('de lo que no conoce no inventa nada', () => {
  const { c, o } = de('mysql', 'vista', 'CREATE VIEW caso AS SELECT 1');
  const fallo = { fase: 'objeto' as const, mensaje: 'Out of sort memory' };
  expect(explicarFallo('mysql', c, o, fallo)).toBeNull();
  expect(explicarFallo('mongodb', c, o, fallo)).toBeNull();
});

describe.each(SQL)('%s, mientras se escribe', (motor) => {
  test('nada falla con el código a medias, y contesta a tiempo', () => {
    for (const [clase, sql] of LARGOS[motor]) {
      let c = crearObjeto(tienda(motor), { clase, nombre: 'caso', sql, x: 0, y: 0 }, 'x');
      const empieza = performance.now();
      let veces = 0;
      for (let i = 0; i < sql.length; i += 7) {
        const o = { ...(c.objetos?.at(-1) as Objeto), sql: sql.slice(0, i) };
        c = { ...c, objetos: [o] };
        sugerir(motor, c, o, i);
        pistasDe(motor, c, o);
        leerFirma(motor, o.sql, clase);
        leerTrigger(motor, o.sql);
        leerTablasDeVista(motor, c, o.sql);
        veces++;
      }
      expect((performance.now() - empieza) / veces).toBeLessThan(40);
    }
  });

  test('el parámetro que se ofrece agregar tiene un tipo que el motor admite', () => {
    const con = (motor: MotorSql, campo: Partial<Campo>, sql: string) => {
      const c = tienda(motor);
      const [t] = c.tablas;
      if (!t) throw new Error();
      const nuevo = { ...(t.campos[1] as Campo), id: 'e', nombre: 'dato', ...campo };
      const o: Objeto = { id: 'x', clase: 'procedimiento', nombre: 'x', sql, x: 0, y: 0 };
      const todo = { ...c, tablas: [{ ...t, campos: [...t.campos, nuevo] }], objetos: [o] };
      const arreglo = pistasDe(motor, todo, o)[0]?.arreglo;
      return arreglo?.aplicar(todo).objetos?.[0]?.sql.split('\n')[0];
    };
    const cuerpo = 'BEGIN\n  UPDATE cliente SET saldo = 1 WHERE dato = cual;\nEND';
    expect(
      con(
        'oracle',
        { tipo: 'VARCHAR2', parametros: '50' },
        `CREATE OR REPLACE PROCEDURE x\nIS\n${cuerpo};`,
      ),
    ).toBe('CREATE OR REPLACE PROCEDURE x(cual VARCHAR2)');
    expect(
      con(
        'postgresql',
        { tipo: 'enum', parametros: '', valores: ['a', 'b'] },
        `CREATE PROCEDURE x()\nLANGUAGE plpgsql AS $$\n${cuerpo}\n$$`,
      ),
    ).toBe('CREATE PROCEDURE x(cual cliente_dato)');
    expect(
      con(
        'mysql',
        { tipo: 'ENUM', parametros: '', valores: ['a', 'b'] },
        `CREATE PROCEDURE x()\n${cuerpo}`,
      ),
    ).toBe("CREATE PROCEDURE x(cual ENUM('a', 'b'))");
  });
});
