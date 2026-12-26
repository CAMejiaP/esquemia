import { describe, expect, test } from 'vitest';
import {
  agregarParametro,
  type ClaseObjeto,
  cambiarBaseDeVista,
  cambiarDevuelve,
  cambiarEventos,
  cambiarMomento,
  cambiarParametro,
  cambiarVigilada,
  crearObjeto,
  leerFirma,
  leerTablasDeVista,
  leerTrigger,
  type MotorSql,
  type Objeto,
  quitarParametro,
  quitarTablaDeVista,
  renombrarEnCuerpo,
  sumarTablaAVista,
  unionesDeVista,
} from '../src/index.ts';
import { conEsqueletos, tienda } from './casos-objetos.ts';

const parametros = (motor: MotorSql, sql: string, clase: ClaseObjeto = 'procedimiento') =>
  leerFirma(motor, sql, clase)?.parametros.map((p) => [p.escrito, p.tipo, p.modo]);
const objeto = (sql: string, clase: ClaseObjeto = 'procedimiento'): Objeto => ({
  id: 'o',
  clase,
  nombre: 'x',
  sql,
  x: 0,
  y: 0,
});
const MOTORES = ['mysql', 'mariadb', 'postgresql', 'sqlserver', 'oracle'] as const;

describe.each(MOTORES)('los parámetros en %s', (motor) => {
  const a = motor === 'sqlserver' ? '@' : '';
  const esqueleto = conEsqueletos(motor).objetos ?? [];

  test.each(['funcion', 'procedimiento'] as const)('una %s: agregar, cambiar y quitar', (clase) => {
    const vacio = esqueleto.find((o) => o.nombre === `${clase}_vacio`)?.sql ?? '';
    const uno = agregarParametro(motor, vacio, clase, { nombre: 'cual', tipo: 'INT' });
    expect(parametros(motor, uno, clase)).toEqual([[`${a}cual`, 'INT', 'entra']]);
    const dos = agregarParametro(motor, uno, clase, { nombre: 'desde', tipo: 'DECIMAL(10,2)' });
    expect(parametros(motor, dos, clase)).toEqual([
      [`${a}cual`, 'INT', 'entra'],
      [`${a}desde`, 'DECIMAL(10,2)', 'entra'],
    ]);
    const otro = cambiarParametro(motor, dos, clase, 0, { nombre: 'quien', tipo: 'BIGINT' }) ?? '';
    expect(parametros(motor, otro, clase)?.[0]).toEqual([`${a}quien`, 'BIGINT', 'entra']);
    // Al quitar los dos queda como estaba.
    expect(quitarParametro(motor, quitarParametro(motor, dos, clase, 0), clase, 0)).toBe(vacio);
    expect(quitarParametro(motor, quitarParametro(motor, dos, clase, 1), clase, 0)).toBe(vacio);
  });
  test('lo que no es un nombre o un tipo no entra en el código', () => {
    const sql = agregarParametro(
      motor,
      esqueleto.find((o) => o.nombre === 'procedimiento_vacio')?.sql ?? '',
      'procedimiento',
      { nombre: 'uno', tipo: 'INT' },
    );
    for (const tipo of [
      '',
      'INT, b INT',
      'INT)',
      'INT --',
      "INT '",
      'DECIMAL(10',
      'INT = 5',
      'INT /*',
      '$$',
      ';',
    ]) {
      expect(cambiarParametro(motor, sql, 'procedimiento', 0, { tipo }), tipo).toBeNull();
    }
    expect(cambiarParametro(motor, sql, 'procedimiento', 0, { nombre: '  ' })).toBeNull();
    // Un nombre raro va entre comillas, y uno de SQL Server cambia lo que no se puede.
    const raro = cambiarParametro(motor, sql, 'procedimiento', 0, { nombre: 'con espacio' });
    if (motor === 'sqlserver') expect(raro).toBeTruthy();
    else expect(parametros(motor, raro ?? '')?.[0]?.[0]).toBe('con espacio');
  });
  test('lo que devuelve', () => {
    const sql = esqueleto.find((o) => o.nombre === 'funcion_vacio')?.sql ?? '';
    const nuevo = cambiarDevuelve(motor, sql, 'DECIMAL(12,4)') ?? '';
    expect(leerFirma(motor, nuevo, 'funcion')?.devuelve?.texto).toBe('DECIMAL(12,4)');
    expect(
      cambiarDevuelve(motor, nuevo, leerFirma(motor, sql, 'funcion')?.devuelve?.texto ?? ''),
    ).toBe(sql);
    for (const malo of ['', 'INT BEGIN', 'INT;', 'INT --x', '('])
      expect(cambiarDevuelve(motor, sql, malo), malo).toBeNull();
  });
});

test('parámetros escritos a mano', () => {
  expect(
    parametros(
      'postgresql',
      'create procedure x(in a int, out b text, inout c numeric(1,2) default 3, variadic d text[], "El Uno" int = 4)\nlanguage sql as $$ select 1 $$',
    ),
  ).toEqual([
    ['a', 'int', 'entra'],
    ['b', 'text', 'sale'],
    ['c', 'numeric(1,2)', 'ambos'],
    ['d', 'text[]', 'entra'],
    ['El Uno', 'int', 'entra'],
  ]);
  expect(
    parametros(
      'sqlserver',
      'CREATE PROC dbo.x @a AS int = 1, -- uno\n @b varchar(10) OUTPUT, @c dbo.lista READONLY WITH RECOMPILE AS SELECT 1',
    ),
  ).toEqual([
    ['@a', 'int', 'entra'],
    ['@b', 'varchar(10)', 'ambos'],
    ['@c', 'dbo.lista', 'entra'],
  ]);
  expect(
    parametros(
      'oracle',
      'create or replace procedure x (a in out nocopy varchar2, b cliente.id%type := 1, c in number default 2) as begin null; end;',
    ),
  ).toEqual([
    ['a', 'varchar2', 'ambos'],
    ['b', 'cliente.id%type', 'entra'],
    ['c', 'number', 'entra'],
  ]);
  expect(
    parametros(
      'mysql',
      "CREATE DEFINER=`a`@`%` PROCEDURE x(INOUT `a b` INT UNSIGNED, b ENUM('a,b',')'))\nBEGIN END",
    ),
  ).toEqual([
    ['a b', 'INT UNSIGNED', 'ambos'],
    ['b', "ENUM('a,b',')')", 'entra'],
  ]);
});

test('en PostgreSQL uno nuevo va antes de los que se pueden omitir', () => {
  const sql =
    'CREATE FUNCTION x(a int, b int DEFAULT 1) RETURNS int LANGUAGE sql AS $$ SELECT 1 $$';
  expect(
    parametros(
      'postgresql',
      agregarParametro('postgresql', sql, 'funcion', { nombre: 'c', tipo: 'int' }),
      'funcion',
    )?.map((x) => x[0]),
  ).toEqual(['a', 'c', 'b']);
});

test('uno por renglón sigue uno por renglón', () => {
  const sql = 'CREATE PROCEDURE x\n  @a int,\n  @b int\nAS\nBEGIN\n  SELECT 1;\nEND';
  expect(
    agregarParametro('sqlserver', sql, 'procedimiento', { nombre: 'c', tipo: 'int' }),
  ).toContain('@b int,\n  @c int\nAS');
});

test('cambiar el nombre de un parámetro lo cambia en el código', () => {
  const cambiar = (motor: MotorSql, antes: string, viejo: string, nuevo: string) => {
    const c = tienda(motor);
    const sql = cambiarParametro(motor, antes, 'procedimiento', 0, { nombre: nuevo }) ?? '';
    return renombrarEnCuerpo(motor, crearObjeto(c, objeto(sql)), objeto(sql), viejo, nuevo);
  };
  const pg = (p: string, x: string) =>
    `CREATE PROCEDURE x(${p} int)\nLANGUAGE plpgsql AS $$\nBEGIN\n  ${x}\nEND\n$$`;
  expect(
    cambiar(
      'postgresql',
      pg('cual', "UPDATE cliente SET saldo = cual WHERE id = CUAL AND 'cual' <> x.cual; -- cual"),
      'cual',
      'quien',
    ),
  ).toBe(
    pg('quien', "UPDATE cliente SET saldo = quien WHERE id = quien AND 'cual' <> x.cual; -- cual"),
  );
  // Un campo de la tabla se llama igual: no se sabe cuál es cuál.
  expect(
    cambiar('postgresql', pg('saldo', 'UPDATE cliente SET saldo = saldo;'), 'saldo', 'quien'),
  ).toBe(pg('quien', 'UPDATE cliente SET saldo = saldo;'));
  const ms = (p: string, x: string) => `CREATE PROCEDURE x @${p} int\nAS\nBEGIN\n  ${x}\nEND`;
  expect(
    cambiar(
      'sqlserver',
      ms('id', 'EXEC dbo.otro @id = @id;\n  SELECT id FROM cliente WHERE id = @id;'),
      '@id',
      '@quien',
    ),
  ).toBe(ms('quien', 'EXEC dbo.otro @id = @quien;\n  SELECT id FROM cliente WHERE id = @quien;'));
});

const sinNombre = (sql: string, nombre: string) =>
  sql.replace(new RegExp(`[\\["\`]?${nombre}[\\]"\`]?`, 'g'), 'n');

describe.each([...MOTORES, 'sqlite'] as const)('los triggers en %s', (motor) => {
  const c = conEsqueletos(motor);
  const triggers = (c.objetos ?? []).filter((o) => o.clase === 'trigger');
  test('se lee lo que escribe Esquemia, y al cambiarlo queda igual al otro esqueleto', () => {
    expect(triggers.length).toBeGreaterThan(2);
    for (const de of triggers) {
      const suyo = leerTrigger(motor, de.sql);
      expect(de.nombre).toBe(`tr_${suyo?.momento}_${suyo?.eventos[0]?.evento}`.toLowerCase());
      expect(suyo?.tabla).toBe('pedido');
      for (const a of triggers) {
        const otro = leerTrigger(motor, a.sql);
        const sql = cambiarEventos(motor, cambiarMomento(motor, de.sql, otro?.momento ?? 'AFTER'), [
          otro?.eventos[0]?.evento as 'INSERT',
        ]);
        expect(sinNombre(sql, de.nombre)).toBe(sinNombre(a.sql, a.nombre));
      }
    }
  });
  test('la tabla', () => {
    const [de] = triggers;
    const sql = cambiarVigilada(motor, c, de?.sql ?? '', 'cli');
    expect(leerTrigger(motor, sql)?.tabla).toBe('cliente');
    expect(sql.replace(/ON [`"]?cliente[`"]?/, 'ON pedido')).toBe(
      de?.sql.replace(/ON [`"]?pedido[`"]?/, 'ON pedido'),
    );
  });
});

test('varios eventos', () => {
  const pg = (ev: string, fila: string) =>
    `CREATE FUNCTION x() RETURNS trigger LANGUAGE plpgsql AS $$\nBEGIN\n  RETURN ${fila};\nEND\n$$;\nCREATE TRIGGER x BEFORE ${ev} ON pedido FOR EACH ROW EXECUTE FUNCTION x()`;
  expect(cambiarEventos('postgresql', pg('INSERT', 'NEW'), ['INSERT', 'DELETE'])).toBe(
    pg('INSERT OR DELETE', 'COALESCE(NEW, OLD)'),
  );
  expect(
    cambiarEventos('postgresql', pg('INSERT OR DELETE', 'COALESCE(NEW, OLD)'), ['DELETE']),
  ).toBe(pg('DELETE', 'OLD'));
  expect(
    cambiarEventos('postgresql', pg('UPDATE OF id, cliente_id OR TRUNCATE', 'NULL'), [
      'INSERT',
      'UPDATE',
    ]),
  ).toBe(pg('UPDATE OF id, cliente_id OR TRUNCATE OR INSERT', 'NULL'));
  expect(
    cambiarVigilada('postgresql', tienda('postgresql'), pg('UPDATE OF cliente_id', 'NEW'), 'cli'),
  ).toBe(pg('UPDATE', 'NEW').replace('ON pedido', 'ON cliente'));
  const ms =
    'CREATE TRIGGER dbo.x ON dbo.pedido WITH ENCRYPTION FOR INSERT , UPDATE NOT FOR REPLICATION AS SELECT 1';
  expect(leerTrigger('sqlserver', ms)).toMatchObject({
    momento: 'AFTER',
    tabla: 'pedido',
    eventos: [{ evento: 'INSERT' }, { evento: 'UPDATE' }],
  });
  expect(cambiarEventos('sqlserver', ms, ['DELETE'])).toContain('FOR DELETE NOT FOR');
  expect(cambiarMomento('sqlserver', ms, 'INSTEAD OF')).toContain('INSTEAD OF INSERT , UPDATE NOT');
  // Los que no vigilan una tabla no se tocan.
  expect(
    leerTrigger('oracle', 'CREATE TRIGGER x AFTER LOGON ON DATABASE BEGIN NULL; END;'),
  ).toBeNull();
  expect(
    leerTrigger(
      'oracle',
      'CREATE TRIGGER x FOR INSERT ON pedido COMPOUND TRIGGER BEFORE STATEMENT IS BEGIN NULL; END; END;',
    ),
  ).toMatchObject({ momento: null, tabla: 'pedido' });
  expect(
    leerTrigger(
      'sqlite',
      'CREATE TRIGGER IF NOT EXISTS x UPDATE OF id ON pedido BEGIN SELECT 1; END',
    ),
  ).toMatchObject({ momento: null, eventos: [{ evento: 'UPDATE' }] });
});

test('un trigger sobre una vista', () => {
  const c = crearObjeto(tienda('oracle'), { ...objeto('', 'vista'), nombre: 'v' }, 'v');
  const sql = 'CREATE TRIGGER x AFTER INSERT ON pedido FOR EACH ROW BEGIN NULL; END;';
  const sobre = cambiarVigilada('oracle', c, sql, 'v');
  expect(leerTrigger('oracle', sobre)).toMatchObject({ momento: 'INSTEAD OF', tabla: 'v' });
  expect(cambiarVigilada('oracle', c, sobre, 'ped')).toBe(sql);
});

describe.each(['mysql', 'postgresql', 'sqlite', 'sqlserver', 'oracle'] as const)(
  'las tablas de una vista en %s',
  (motor) => {
    const c = tienda(motor);
    const sql =
      "CREATE VIEW x AS\nSELECT cliente.id, 'cliente.id' AS t\nFROM cliente\nWHERE cliente.id > 1";
    test('cambiarla, sumar otra y quitarla', () => {
      expect(cambiarBaseDeVista(motor, c, sql, 'pedido')).toBe(
        "CREATE VIEW x AS\nSELECT pedido.id, 'cliente.id' AS t\nFROM pedido\nWHERE pedido.id > 1",
      );
      const leida = leerTablasDeVista(motor, c, sql);
      expect(leida).toMatchObject({ base: { tabla: 'cli' }, uniones: [] });
      const [union] = leida ? unionesDeVista(c, leida) : [];
      expect(union?.tabla.id).toBe('ped');
      const conDos = sumarTablaAVista(motor, c, sql, union?.relacion.id ?? '');
      expect(conDos).toBe(
        sql.replace('\nWHERE', '\nLEFT JOIN pedido ON cliente.id = pedido.cliente_id\nWHERE'),
      );
      expect(leerTablasDeVista(motor, c, conDos)?.uniones).toMatchObject([{ tabla: 'ped' }]);
      expect(quitarTablaDeVista(motor, c, conDos, 0)).toBe(sql);
    });
    test('con alias', () => {
      const otra = 'CREATE VIEW x AS SELECT p.id FROM pedido AS p';
      const id = c.relaciones[0]?.id ?? '';
      expect(sumarTablaAVista(motor, c, otra, id)).toBe(
        `${otra}\nJOIN cliente ON cliente.id = p.cliente_id`.replace(
          '\nJOIN',
          c.relaciones[0]?.pares[0] &&
            c.tablas[1]?.campos.find((x) => x.nombre === 'cliente_id')?.nulo
            ? '\nLEFT JOIN'
            : '\nJOIN',
        ),
      );
      expect(cambiarBaseDeVista(motor, c, otra, 'cliente')).toBe(
        'CREATE VIEW x AS SELECT p.id FROM cliente AS p',
      );
    });
  },
);
