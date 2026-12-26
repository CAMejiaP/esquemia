import { describe, expect, test } from 'vitest';
import {
  type ClaseObjeto,
  type ContenidoDiagrama,
  crearObjeto,
  type Motor,
  type Objeto,
  sugerir,
} from '../src/index.ts';
import { tienda } from './casos-objetos.ts';

/** Lo que se sugiere donde está la barra `|`. */
function en(
  motor: Motor,
  clase: ClaseObjeto,
  texto: string,
  c: ContenidoDiagrama = tienda(motor),
  mas: Partial<Objeto> = {},
) {
  const pos = texto.indexOf('|');
  const o: Objeto = {
    id: 'o',
    clase,
    nombre: 'x',
    sql: texto.slice(0, pos) + texto.slice(pos + 1),
    x: 0,
    y: 0,
    ...mas,
  };
  const s = sugerir(motor, crearObjeto(c, o, 'o'), o, pos);
  const de = (...clases: string[]) =>
    (s?.opciones ?? []).filter((x) => clases.includes(x.clase)).map((x) => x.texto);
  return {
    s,
    campos: de('campo'),
    tablas: de('tabla', 'vista'),
    propias: de('parametro', 'variable'),
    filas: de('fila'),
    rutinas: de('rutina'),
    funciones: de('funcion'),
    operadores: de('operador'),
    poner: Object.fromEntries((s?.opciones ?? []).map((x) => [x.texto, x.poner])),
  };
}

const CLIENTE = ['id', 'saldo'];
const PEDIDO = ['id', 'cliente_id', 'total final'];

/** Un procedimiento con dos parámetros y una variable, en cada motor. */
const proc: Record<string, (cuerpo: string) => string> = {
  mysql: (x) =>
    `CREATE PROCEDURE x(p_uno INT, IN p_dos VARCHAR(20))\nBEGIN\n  DECLARE v_total DECIMAL(10,2) DEFAULT 0;\n  ${x}\nEND`,
  postgresql: (x) =>
    `CREATE PROCEDURE x(p_uno integer, p_dos text DEFAULT 'a')\nLANGUAGE plpgsql AS $$\nDECLARE\n  v_total numeric(10,2) := 0;\nBEGIN\n  ${x}\nEND\n$$`,
  sqlserver: (x) =>
    `CREATE PROCEDURE x\n  @p_uno int, @p_dos nvarchar(20) = N'a'\nAS\nBEGIN\n  SET NOCOUNT ON;\n  DECLARE @v_total decimal(10,2) = 0;\n  ${x}\nEND`,
  oracle: (x) =>
    `CREATE OR REPLACE PROCEDURE x(p_uno NUMBER, p_dos IN VARCHAR2)\nIS\n  v_total NUMBER := 0;\nBEGIN\n  ${x}\nEND;`,
};
proc.mariadb = proc.mysql as (x: string) => string;
const SQL = ['mysql', 'mariadb', 'postgresql', 'sqlserver', 'oracle'] as const;

describe.each(SQL)('en un procedimiento de %s', (motor) => {
  const a = motor === 'sqlserver' ? '@' : '';
  const propias = [`${a}p_uno`, `${a}p_dos`, `${a}v_total`];
  const dentro = (x: string) => en(motor, 'procedimiento', proc[motor]?.(x) ?? '');

  test('los campos son los de las tablas de la consulta', () => {
    expect(dentro('SELECT | FROM cliente;').campos).toEqual(CLIENTE);
    expect(dentro('SELECT id FROM cliente WHERE |').campos).toEqual(CLIENTE);
    expect(dentro('SELECT id FROM cliente WHERE |;\n  SELECT 1 FROM pedido;').campos).toEqual(
      CLIENTE,
    );
    expect(dentro('SELECT id FROM cliente;\n  SELECT | FROM pedido;').campos).toEqual(PEDIDO);
    expect(dentro('UPDATE pedido SET cliente_id = 1 WHERE |').campos).toEqual(PEDIDO);
    expect(dentro('DELETE FROM cliente WHERE |').campos).toEqual(CLIENTE);
    expect(dentro('|').campos).toEqual([]);
    expect(dentro('SELECT |').campos).toEqual([]);
  });
  test('si dos tablas tienen el mismo campo, dice de cuál', () => {
    const { campos, tablas } = dentro(
      'SELECT | FROM cliente c JOIN pedido p ON p.cliente_id = c.id;',
    );
    expect(campos).toEqual(['c.id', 'saldo', 'p.id', 'cliente_id', 'total final']);
    expect(tablas).toEqual(['c', 'p']);
  });
  test('después de un punto, solo los de esa tabla', () => {
    expect(
      dentro('SELECT p.| FROM cliente c JOIN pedido p ON p.cliente_id = c.id;').campos,
    ).toEqual(PEDIDO);
    expect(dentro('SELECT c.sa| FROM cliente c;').campos).toEqual(CLIENTE);
    expect(dentro('SELECT z.| FROM cliente c;').s).toBeNull();
  });
  test('los parámetros y las variables', () => {
    expect(dentro('SELECT 1 FROM cliente WHERE id = |').propias).toEqual(propias);
    expect(dentro('SELECT 1 FROM cliente WHERE id = p|').s?.desde).toBeGreaterThan(0);
    expect(dentro('IF | THEN').propias).toEqual(propias);
  });
  test('donde va una tabla, solo tablas y vistas', () => {
    for (const x of [
      'SELECT * FROM |',
      'UPDATE |',
      'INSERT INTO |',
      'SELECT 1 FROM pedido JOIN cl|',
      'SELECT 1 FROM pedido, |',
    ]) {
      const { tablas, campos, propias, s } = dentro(x);
      expect(tablas, x).toEqual(['cliente', 'pedido']);
      expect([...campos, ...propias], x).toEqual([]);
      expect(s, x).toMatchObject({ palabras: 'ninguna', solas: true });
    }
  });
  test('la lista de un INSERT y lo que cambia un UPDATE', () => {
    expect(dentro('INSERT INTO pedido (|').campos).toEqual(PEDIDO);
    expect(dentro('INSERT INTO pedido (id, |) VALUES (1, 2);').campos).toEqual([
      'cliente_id',
      'total final',
    ]);
    const valores = dentro('INSERT INTO pedido (id) VALUES (|);');
    expect(valores.campos).toEqual([]);
    expect(valores.propias).toEqual(propias);
    const { campos, propias: ninguna } = dentro('UPDATE pedido SET |');
    expect(campos).toEqual(PEDIDO);
    expect(ninguna).toEqual([]);
    expect(dentro('UPDATE pedido SET id = 1, |').campos).toEqual(PEDIDO);
    expect(dentro('UPDATE pedido SET id = |').propias).toEqual(propias);
    expect(dentro('INSERT INTO pedido (id) SELECT | FROM cliente;').campos).toEqual(CLIENTE);
  });
  test('una subconsulta ve las tablas de afuera, y una del FROM no', () => {
    const correlacionada = dentro(
      'SELECT 1 FROM cliente c WHERE EXISTS (SELECT 1 FROM pedido p WHERE |)',
    );
    expect(correlacionada.campos).toEqual(['p.id', 'cliente_id', 'total final', 'c.id', 'saldo']);
    expect(dentro('SELECT 1 FROM cliente c JOIN (SELECT | FROM pedido) p ON 1 = 1').campos).toEqual(
      PEDIDO,
    );
    expect(
      dentro(
        'SELECT p.| FROM (SELECT cliente_id, SUM(id) AS suma FROM pedido GROUP BY cliente_id) p',
      ).campos,
    ).toEqual(['cliente_id', 'suma']);
    expect(dentro('SELECT id FROM cliente UNION SELECT | FROM pedido').campos).toEqual(PEDIDO);
  });
  test('en un comentario, en un texto o en un número no se sugiere nada', () => {
    expect(dentro('-- SELECT | FROM cliente').s).toBeNull();
    expect(dentro('/* SELECT | */').s).toBeNull();
    expect(dentro("SELECT 'a|b' FROM cliente").s).toBeNull();
    expect(dentro("SELECT 'a| FROM cliente").s).toBeNull();
    expect(dentro('SELECT 12| FROM cliente').s).toBeNull();
    expect(dentro("SELECT 'a' | FROM cliente").s).not.toBeNull();
  });
  test('los nombres que las necesitan van con sus comillas', () => {
    const { poner } = dentro('SELECT | FROM pedido;');
    expect(poner.cliente_id).toBe('cliente_id');
    expect(poner['total final']).toMatch(/^[`"[]total final[`"\]]$/);
    const abre = motor === 'sqlserver' ? '[' : /mysql|mariadb/.test(motor) ? '`' : '"';
    const { campos, s } = dentro(`SELECT ${abre}to| FROM pedido;`);
    expect(campos).toEqual(PEDIDO);
    expect(s && s.hasta - s.desde).toBe(3);
  });
  test('en una sentencia sin su punto y coma', () => {
    expect(
      dentro('UPDATE cliente SET saldo = 1 WHERE |\n  UPDATE pedido SET id = 2;').campos,
    ).toEqual(CLIENTE);
    expect(dentro('UPDATE cliente\n  SET saldo = 1\n  WHERE |').campos).toEqual(CLIENTE);
    expect(dentro('SELECT CASE WHEN id > 1 THEN | ELSE 2 END FROM cliente').campos).toEqual(
      CLIENTE,
    );
  });
  test('en la cabecera, los tipos', () => {
    const texto = proc[motor]?.('').replace(/p_uno \w+/, 'p_uno |') ?? '';
    expect(en(motor, 'procedimiento', texto).s?.palabras).toBe('tipos');
  });
});

describe.each(['mysql', 'mariadb', 'postgresql', 'sqlite', 'sqlserver', 'oracle'] as const)(
  'en un trigger y una vista de %s',
  (motor) => {
    const evento = (x: string) =>
      motor === 'postgresql'
        ? `CREATE FUNCTION x() RETURNS trigger LANGUAGE plpgsql AS $$\nBEGIN\n  %\n  RETURN NEW;\nEND\n$$;\n\nCREATE TRIGGER x\nAFTER ${x} ON pedido\nFOR EACH ROW EXECUTE FUNCTION x()`
        : motor === 'sqlserver'
          ? `CREATE TRIGGER x ON pedido\nAFTER ${x}\nAS\nBEGIN\n  %\nEND`
          : `CREATE TRIGGER x\nAFTER ${x} ON pedido\nFOR EACH ROW\nBEGIN\n  %\nEND`;
    const dentro = (ev: string, x: string) => en(motor, 'trigger', evento(ev).replace('%', x));
    const nuevas = motor === 'sqlserver' ? 'inserted' : 'NEW';

    test('la fila nueva tiene los campos de la tabla que vigila', () => {
      const texto =
        motor === 'sqlserver'
          ? `SELECT ${nuevas}.| FROM ${nuevas};`
          : `UPDATE cliente SET saldo = ${nuevas}.|;`;
      expect(dentro('INSERT', texto).campos).toEqual(PEDIDO);
    });
    test('solo hay la fila de antes si se cambia o se borra', () => {
      const texto = motor === 'sqlserver' ? 'SELECT * FROM |' : 'UPDATE cliente SET saldo = |';
      const [nueva, vieja] = motor === 'sqlserver' ? ['inserted', 'deleted'] : ['NEW', 'OLD'];
      expect(dentro('INSERT', texto).filas).toEqual([nueva]);
      expect(dentro('UPDATE', texto).filas).toEqual([nueva, vieja]);
      expect(dentro('DELETE', texto).filas).toEqual([vieja]);
    });
    test('en la vista también antes de escribir el FROM entero', () => {
      const vista = (x: string) => en(motor, 'vista', `CREATE VIEW x AS\n${x}`);
      expect(vista('SELECT | FROM cliente').campos).toEqual(CLIENTE);
      expect(vista('SELECT\n  |\nFROM cliente').campos).toEqual(CLIENTE);
      expect(vista('SELECT id FROM cliente ORDER BY |').campos).toEqual(CLIENTE);
      expect(vista('WITH y AS (SELECT saldo AS debe FROM cliente) SELECT | FROM y').campos).toEqual(
        ['debe'],
      );
      expect(
        vista('WITH y AS (SELECT saldo AS debe FROM cliente) SELECT * FROM |').tablas,
      ).toContain('y');
      expect(vista('SELECT id AS |').s).toBeNull();
    });
    test('una vista da sus columnas', () => {
      const c = crearObjeto(tienda(motor), {
        clase: 'vista',
        nombre: 'deudores',
        sql: 'CREATE VIEW deudores AS SELECT c.id, saldo AS debe, COUNT(*) cuantos FROM cliente c GROUP BY c.id, saldo',
        x: 0,
        y: 0,
      });
      expect(en(motor, 'vista', 'CREATE VIEW x AS SELECT | FROM deudores', c).campos).toEqual([
        'id',
        'debe',
        'cuantos',
      ]);
      expect(en(motor, 'vista', 'CREATE VIEW x AS SELECT * FROM |', c).tablas).toEqual([
        'cliente',
        'pedido',
        'deudores',
      ]);
    });
  },
);

test('lo que declara cada motor', () => {
  const pg = (x: string) =>
    en(
      'postgresql',
      'funcion',
      `CREATE FUNCTION x() RETURNS int LANGUAGE plpgsql AS $$\nDECLARE\n  fila cliente%ROWTYPE;\n  r record;\nBEGIN\n  ${x}\nEND\n$$`,
    );
  expect(pg('fila.|').campos).toEqual(CLIENTE);
  expect(
    pg('FOR r IN SELECT id, saldo AS debe FROM cliente LOOP\n    r.|\n  END LOOP;').campos,
  ).toEqual(['id', 'debe']);
  expect(pg('PERFORM |').propias).toEqual(['fila', 'r']);
  const ms = (x: string) =>
    en(
      'sqlserver',
      'procedimiento',
      `CREATE PROCEDURE x AS\nBEGIN\n  DECLARE @t TABLE (uno int, dos nvarchar(10));\n  ${x}\nEND`,
    );
  expect(ms('SELECT | FROM @t;').campos).toEqual(['uno', 'dos']);
  expect(ms('SELECT * FROM |').s?.opciones.map((x) => x.texto)).toContain('@t');
  expect(ms('SELECT @|').s?.desde).toBeGreaterThan(80);
  const my = en(
    'mysql',
    'procedimiento',
    'CREATE PROCEDURE x()\nBEGIN\n  DECLARE a, b INT;\n  DECLARE c CURSOR FOR SELECT id FROM cliente;\n  DECLARE CONTINUE HANDLER FOR NOT FOUND SET a = 1;\n  SET |\nEND',
  );
  expect(my.propias).toEqual(['a', 'b', 'c']);
  const ora = en(
    'oracle',
    'trigger',
    'CREATE OR REPLACE TRIGGER x\nBEFORE INSERT ON pedido\nFOR EACH ROW\nDECLARE\n  v NUMBER;\nBEGIN\n  v := |\nEND;',
  );
  expect(ora.propias).toEqual(['v']);
  expect(ora.poner.NEW).toBe(':NEW');
});

test('lo que no es una tabla después de FROM o UPDATE', () => {
  const pg = (x: string) => en('postgresql', 'vista', `CREATE VIEW x AS ${x}`);
  expect(pg('SELECT EXTRACT(year FROM |) FROM cliente').campos).toEqual(CLIENTE);
  expect(pg('SELECT 1 FROM cliente WHERE id IS DISTINCT FROM |').campos).toEqual(CLIENTE);
  expect(
    en(
      'mysql',
      'procedimiento',
      'CREATE PROCEDURE x()\nBEGIN\n  INSERT INTO cliente (id) VALUES (1) ON DUPLICATE KEY UPDATE |\nEND',
    ).tablas,
  ).toEqual([]);
});

test('las rutinas del diagrama', () => {
  for (const motor of ['postgresql', 'mysql', 'sqlserver', 'oracle'] as const) {
    let c = crearObjeto(tienda(motor), {
      clase: 'procedimiento',
      nombre: 'cerrar',
      sql: '',
      x: 0,
      y: 0,
    });
    c = crearObjeto(c, { clase: 'funcion', nombre: 'suma', sql: '', x: 0, y: 0 });
    const llamar = motor === 'sqlserver' ? 'EXEC' : 'CALL';
    expect(en(motor, 'procedimiento', proc[motor]?.(`${llamar} |`) ?? '', c).rutinas).toEqual([
      'cerrar',
    ]);
    expect(
      en(motor, 'procedimiento', proc[motor]?.('SELECT | FROM cliente') ?? '', c).rutinas,
    ).toEqual(['suma']);
  }
});

test('en MongoDB', () => {
  const mongo = (x: string) => en('mongodb', 'vista', x, undefined, { coleccion: 'cli' });
  expect(mongo('[\n  { | }\n]').operadores).toContain('$match');
  expect(mongo('[{ $ma| }]').s).toMatchObject({ desde: 3 });
  expect(mongo('[{ $match: { | } }]').campos).toEqual(['_id', 'saldo']);
  expect(mongo('[{ $group: { _id: "$|" } }]').campos).toEqual(['"$_id', '"$saldo']);
  expect(mongo('[{ $lookup: { from: "|" } }]').tablas).toEqual(['"cliente', '"pedido']);
  expect(
    mongo('[{ $lookup: { from: "pedido", foreignField: "|" } }]').campos.length,
  ).toBeGreaterThan(2);
  expect(mongo('[{ $lookup: { from: "pedido", as: "p" } }, { $unwind: "|" }]').campos).toContain(
    '"$p.total final',
  );
  expect(
    mongo('[{ $group: { _id: "$saldo", cuantos: { $sum: 1 } } }, { $sort: { | } }]').campos,
  ).toEqual(['_id', 'cuantos']);
  expect(mongo('[{ $match: { saldo: | } }]').s).toBeNull();
  expect(mongo('// |').s).toBeNull();
});
