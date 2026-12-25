import { DatabaseSync } from 'node:sqlite';
import { MongoClient } from 'mongodb';
import { createConnection } from 'mysql2/promise';
import { Client } from 'pg';
import { describe, expect, test } from 'vitest';
import {
  borrarNodos,
  type ContenidoDiagrama,
  cambiarCampo,
  contenidoDiagrama,
  crearObjeto,
  diagramaVacio,
  escribirObjeto,
  generarScript,
  leerCabecera,
  leerTuberia,
  type Motor,
  type Objeto,
  ordenarObjetos,
  renombrarObjeto,
  revisar,
  revisarObjetos,
  soltarArmado,
  sqlDe,
} from '../src/index.ts';
import { escribirValor } from '../src/mongo.ts';
import { desdeJson } from '../src/tuberia.ts';
import { campoDe, conEsqueletos, resumenPorCliente, tienda } from './casos-objetos.ts';
import { interpretar } from './servidor-mongo.ts';
import { trozosMysql } from './servidor-mysql.ts';

const MOTORES_SQL = ['mysql', 'mariadb', 'postgresql', 'sqlite', 'sqlserver', 'oracle'] as const;

const objeto = (parte: Partial<Objeto>): Objeto => ({
  id: 'o',
  clase: 'vista',
  nombre: 'v',
  sql: '',
  x: 0,
  y: 0,
  ...parte,
});
const con = (motor: Motor, ...objetos: Partial<Objeto>[]): ContenidoDiagrama => ({
  ...tienda(motor),
  objetos: objetos.map((o, i) => objeto({ id: `o${i}`, ...o })),
});
const mensajes = (motor: Motor, c: ContenidoDiagrama) =>
  revisarObjetos(motor, c).map((p) => p.mensaje);

describe.each(MOTORES_SQL)('en %s', (motor) => {
  test('lo que Esquemia crea vacío no tiene problemas, y se lee como lo que es', () => {
    const c = conEsqueletos(motor);
    expect(contenidoDiagrama.safeParse(c).success).toBe(true);
    expect(revisar(motor, c).filter((p) => p.nivel === 'error')).toEqual([]);
    for (const o of c.objetos ?? []) {
      expect(leerCabecera(motor, sqlDe(motor, c, o), o.clase)).toMatchObject({
        clase: o.clase,
        nombre: o.nombre,
      });
    }
  });

  test('una vista armada sigue a sus tablas, y al soltarla queda escrita igual', () => {
    let c = con(motor, { nombre: 'mi vista' });
    c = { ...c, objetos: [objeto({ nombre: 'mi vista', armado: resumenPorCliente(c) })] };
    const antes = sqlDe(motor, c, c.objetos?.[0] as Objeto);
    expect(antes).toContain('LEFT JOIN');
    expect(antes).toContain('GROUP BY');
    const otro = cambiarCampo(c, 'ped', campoDe(c, 'ped', 'total final'), { nombre: 'monto' });
    expect(sqlDe(motor, otro, otro.objetos?.[0] as Objeto)).toContain('monto');
    const suelta = soltarArmado(motor, c, 'o').objetos?.[0] as Objeto;
    expect(suelta.armado).toBeUndefined();
    expect(suelta.sql).toBe(antes);
  });

  test('el nombre se cambia en el texto, y del texto pasa al objeto', () => {
    const c = con(motor, { sql: 'CREATE VIEW v AS SELECT 1 AS v' });
    const nuevo = renombrarObjeto(motor, c, 'o0', 'otra vista').objetos?.[0];
    expect(nuevo?.sql).toMatch(/^CREATE VIEW .otra vista. AS SELECT 1 AS v$/);
    const escrito = escribirObjeto(motor, c, 'o0', 'create view dbo . w as select 1 as x');
    expect(escrito.objetos?.[0]?.nombre).toBe('w');
  });
});

test('una vista a la que le quitan campos lo dice, y se arregla sola', () => {
  let c = con('mysql', {});
  c = { ...c, objetos: [objeto({ armado: resumenPorCliente(c) })] };
  const sinPedido = borrarNodos(c, ['ped']);
  const [problema] = revisarObjetos('mysql', sinPedido);
  expect(problema?.mensaje).toContain('ya no están');
  const arreglado = problema?.arreglo?.aplicar(sinPedido) as ContenidoDiagrama;
  expect(revisarObjetos('mysql', arreglado)).toEqual([]);
  expect(mensajes('mysql', borrarNodos(c, ['cli']))).toEqual([
    'v: la tabla de la que lee ya no está en el diagrama.',
  ]);
});

test('no deja pasar órdenes del programa que ejecuta el script', () => {
  const malos: [Motor, string][] = [
    ['mysql', 'CREATE VIEW v AS SELECT 1 \\! id'],
    ['postgresql', 'CREATE VIEW v AS SELECT 1 AS a;\n\\! id'],
    ['sqlserver', 'CREATE VIEW v AS SELECT 1 AS a\nGO\nDROP TABLE cliente'],
    ['sqlserver', 'CREATE VIEW v AS SELECT 1 AS a\n!!id'],
    ['sqlserver', "CREATE VIEW v AS SELECT '$(x)' AS a"],
    ['oracle', 'CREATE VIEW v AS SELECT 1 AS a FROM dual\n/\nDROP TABLE cliente'],
    ['oracle', 'CREATE VIEW v AS SELECT 1 AS a FROM dual;\nHOST id'],
    ['sqlite', 'CREATE VIEW v AS SELECT 1 AS a;\n.shell id'],
    // El cliente cree que la vista terminó antes, y lo que sigue queda suelto.
    ['oracle', 'CREATE VIEW v AS SELECT 1 AS a FROM dual -- ;\nhost id'],
    ['oracle', "CREATE VIEW v AS SELECT '\n\nhost id\n' AS a FROM dual"],
    ['sqlserver', 'CREATE VIEW v AS SELECT 1 AS a\nGO 2\nDROP TABLE cliente'],
  ];
  for (const [motor, sql] of malos) {
    expect(mensajes(motor, con(motor, { sql })), `${motor}: ${sql}`).toHaveLength(1);
  }
  const rutinas: [Motor, Objeto['clase'], string][] = [
    ['mysql', 'procedimiento', 'CREATE PROCEDURE v() BEGIN END\nDELIMITER //\n//\nsystem id'],
    [
      'sqlite',
      'trigger',
      'CREATE TRIGGER v AFTER INSERT ON pedido BEGIN SELECT CASE WHEN 1 THEN 2; END;\n.shell id\nSELECT 1; END',
    ],
  ];
  for (const [motor, clase, sql] of rutinas) {
    expect(mensajes(motor, con(motor, { clase, sql })), sql).toHaveLength(1);
  }
  let armada = con('mysql', {});
  const armado = { ...resumenPorCliente(armada), donde: '1 = 1 \\! id' };
  armada = { ...armada, objetos: [objeto({ armado })] };
  expect(mensajes('mysql', armada)).toHaveLength(1);
  // Dentro de un texto o de un cuerpo son letras como las demás.
  expect(mensajes('mysql', con('mysql', { sql: "CREATE VIEW v AS SELECT '\\\\' AS a" }))).toEqual(
    [],
  );
});

test('un objeto es una sola sentencia, aunque por dentro tenga muchas', () => {
  const dos = 'CREATE VIEW v AS SELECT 1 AS a; DROP TABLE cliente';
  for (const motor of ['mysql', 'postgresql', 'sqlite', 'oracle'] as const) {
    expect(mensajes(motor, con(motor, { sql: dos })), motor).toEqual([
      'v: tiene otra sentencia en la línea 1: escribe un solo objeto.',
    ]);
  }
  const trigger =
    'CREATE TRIGGER v AFTER INSERT ON pedido BEGIN\n  SELECT CASE WHEN 1 THEN 2 END;\n  SELECT 1;\nEND;';
  expect(mensajes('sqlite', con('sqlite', { clase: 'trigger', sql: trigger }))).toEqual([]);
  const atomica =
    'CREATE FUNCTION v() RETURNS int LANGUAGE sql BEGIN ATOMIC SELECT 1; SELECT 2; END';
  expect(mensajes('postgresql', con('postgresql', { clase: 'funcion', sql: atomica }))).toEqual([]);
});

test('dice qué falta y en qué línea', () => {
  const de = (sql: string, clase: Objeto['clase'] = 'vista') =>
    mensajes('mysql', con('mysql', { sql, clase }));
  expect(de("CREATE VIEW v AS\nSELECT 'a")).toEqual([
    'v: Hay una comilla sin cerrar, en la línea 2.',
  ]);
  expect(de('SELECT 1')).toEqual(['v: debe empezar con CREATE VIEW y su nombre.']);
  expect(de('CREATE VIEW v AS SELECT 1', 'funcion')).toEqual([
    'v: debe empezar con CREATE FUNCTION y su nombre.',
  ]);
  const sql = 'CREATE VIEW pedido AS SELECT 1 AS a';
  expect(mensajes('mysql', con('mysql', { nombre: 'pedido', sql }))).toEqual([
    'pedido: otra cosa del diagrama ya se llama así.',
  ]);
  expect(mensajes('sqlite', con('sqlite', { clase: 'funcion', sql }))).toEqual([
    'v: SQLite no tiene este tipo de objeto.',
  ]);
});

test('SQL*Plus cortaría una vista en una línea vacía: el script no las trae', () => {
  const sql = 'CREATE VIEW v AS\n\n  \nSELECT 1 AS a\n\nFROM dual -- a\n;\n-- fin';
  expect(generarScript('oracle', con('oracle', { sql }))).toContain(
    'CREATE VIEW v AS\nSELECT 1 AS a\nFROM dual\n-- a\n-- fin\n;',
  );
});

test('el delimitador nunca está en el texto', () => {
  const sql = "CREATE PROCEDURE v() SELECT '$$', '$fin1$'";
  expect(generarScript('mysql', con('mysql', { clase: 'procedimiento', sql }))).toContain(
    `DELIMITER $fin2$\n${sql}$fin2$\nDELIMITER ;`,
  );
});

test('van en orden aunque se usen en cadena, y no se traba si dan la vuelta', () => {
  const vista = (nombre: string, usa: string) => ({
    nombre,
    sql: `CREATE VIEW ${nombre} AS SELECT * FROM ${usa}`,
  });
  const c = con('mysql', vista('a', 'b'), vista('b', '`c`'), vista('c', 'pedido'));
  expect(ordenarObjetos('mysql', c).map((o) => o.nombre)).toEqual(['c', 'b', 'a']);
  const vuelta = con('mysql', vista('a', 'b'), vista('b', 'a'));
  expect(ordenarObjetos('mysql', vuelta)).toHaveLength(2);
});

test('un diagrama con solo una vista también tiene script', () => {
  for (const motor of MOTORES_SQL) {
    const sql = `CREATE VIEW v AS SELECT 1 AS a${motor === 'oracle' ? ' FROM dual' : ''}`;
    const c = crearObjeto(diagramaVacio(motor), objeto({ sql }));
    expect(generarScript(motor, c)).toContain(`${sql};`);
  }
});

test('los pasos de MongoDB se leen como datos, y nunca como código', () => {
  expect(() =>
    leerTuberia(`[
      { $match: { fecha: { $gte: ISODate("2026-01-01") }, 'a.b': null, n: -1.5e3 } }, // desde enero
      { "$sort": { _id: 1 }, },
      { $match: { nombre: /^a[/]b\\/c/i } },
    ]`),
  ).not.toThrow();
  for (const malo of [
    '[{ $match: process.exit() }]',
    '[{ $match: { a: ObjectId("x") } }]',
    '[{ $match: {} }]; db.dropDatabase()',
    '[{ $match: { a: /x/.exec(1) } }]',
    '[{ $match: { a: /x/g } }]',
    '[{ $match: { a: /(/ } }]',
    '[{ $match: `a` }]',
    '[{ a: 1 }]',
    '{ $match: {} }',
    '[',
    '['.repeat(500),
  ]) {
    expect(() => leerTuberia(malo), malo).toThrow();
  }
});

test('un patrón que viene de la base no puede salirse de sus barras', () => {
  const leer = (pattern: string, options = '') =>
    escribirValor(desdeJson({ $regularExpression: { pattern, options } }));
  expect(leer('^a', 'i')).toBe('/^a/i');
  expect(leer('a/ }}]; process.exit //')).toBe('/a\\/ }}]; process.exit \\/\\//');
  for (const [malo, opciones] of [['a\nb'], [''], ['\\'], ['*/'], ['a', 'x']]) {
    expect(() => leer(malo ?? '', opciones), malo).toThrow();
  }
});

// --- Con motores reales ---

test('SQLite crea y usa todos los objetos', () => {
  const base = new DatabaseSync(':memory:');
  base.exec(generarScript('sqlite', conEsqueletos('sqlite')));
  base.exec(`INSERT INTO cliente (saldo) VALUES (1), (2);
    INSERT INTO pedido (cliente_id, "total final") VALUES (1, 5), (1, 7);`);
  expect(base.prepare('SELECT * FROM resumen_cliente ORDER BY 1').all()).toEqual([
    { id: 1, cantidad_total: 2, total_total: 12, maximo_total: 7 },
    { id: 2, cantidad_total: 0, total_total: null, maximo_total: null },
  ]);
  expect(base.prepare('SELECT id FROM clientes_con_saldo').all()).toEqual([{ id: 1 }]);
});

for (const motor of ['mysql', 'mariadb'] as const) {
  const urls = process.env[motor === 'mysql' ? 'MYSQL_URLS' : 'MARIADB_URLS'];
  test.each(urls?.split(',') ?? [])(`${motor} crea y usa todos los objetos: %s`, async (uri) => {
    const conexion = await createConnection({ uri, multipleStatements: true });
    const base = `esquemia_${crypto.randomUUID().replaceAll('-', '')}`;
    try {
      await conexion.query(`CREATE DATABASE ${base}; USE ${base}`);
      const script = generarScript(motor, conEsqueletos(motor));
      for (const trozo of trozosMysql(script)) await conexion.query(trozo);
      await conexion.query(`INSERT INTO cliente (saldo) VALUES (1), (2);
        INSERT INTO pedido (cliente_id, \`total final\`) VALUES (1, 5), (1, 7);
        CALL \`mi procedimiento\`(1, 2)`);
      const [filas] = await conexion.query('SELECT * FROM resumen_cliente ORDER BY 1');
      expect(filas).toEqual([
        { id: 1, cantidad_total: 2, total_total: '12', maximo_total: 7 },
        { id: 2, cantidad_total: 0, total_total: null, maximo_total: null },
      ]);
    } finally {
      await conexion.query(`DROP DATABASE ${base}`);
      await conexion.end();
    }
  });
}

test.each(process.env.POSTGRES_URLS?.split(',') ?? [])(
  'PostgreSQL crea y usa todos los objetos: %s',
  async (direccion) => {
    const cliente = new Client(direccion);
    await cliente.connect();
    const esquema = `esquemia_${crypto.randomUUID().replaceAll('-', '')}`;
    try {
      await cliente.query(`CREATE SCHEMA ${esquema}; SET search_path TO ${esquema}`);
      await cliente.query(generarScript('postgresql', conEsqueletos('postgresql')));
      await cliente.query(`INSERT INTO cliente (saldo) VALUES (1), (2);
        INSERT INTO pedido (cliente_id, "total final") VALUES (1, 5), (1, 7), (1, 9);
        DELETE FROM pedido WHERE "total final" = 9;
        CALL "mi procedimiento"(1, 2)`);
      const { rows } = await cliente.query('SELECT * FROM resumen_cliente ORDER BY 1');
      expect(rows).toEqual([
        { id: '1', cantidad_total: '2', total_total: '12', maximo_total: 7 },
        { id: '2', cantidad_total: '0', total_total: null, maximo_total: null },
      ]);
    } finally {
      await cliente.query(`ROLLBACK; DROP SCHEMA IF EXISTS ${esquema} CASCADE`);
      await cliente.end();
    }
  },
);

test.each(process.env.MONGO_URLS?.split(',') ?? [])(
  'MongoDB crea y usa las vistas: %s',
  async (direccion) => {
    let c = tienda('mongodb');
    c = { ...c, objetos: [objeto({ nombre: 'resumen', armado: resumenPorCliente(c) })] };
    const otra = soltarArmado('mongodb', c, 'o').objetos?.[0] as Objeto;
    c = { ...c, objetos: [...(c.objetos ?? []), { ...otra, id: 'p', nombre: 'escrita' }] };
    expect(revisar('mongodb', c).filter((p) => p.nivel === 'error')).toEqual([]);
    const cliente = await new MongoClient(direccion).connect();
    const db = cliente.db(`esquemia_${crypto.randomUUID().replaceAll('-', '')}`);
    try {
      await interpretar(db, generarScript('mongodb', c));
      const validar = { bypassDocumentValidation: true };
      const { insertedId } = await db.collection('cliente').insertOne({ saldo: 1 }, validar);
      await db.collection('cliente').insertOne({ saldo: 2 }, validar);
      const pedidos = [5, 7].map((n) => ({ cliente_id: insertedId, 'total final': n }));
      await db.collection('pedido').insertMany(pedidos, validar);
      for (const vista of ['resumen', 'escrita']) {
        const filas = await db.collection(vista).find().sort({ cantidad_total: -1 }).toArray();
        expect(filas).toMatchObject([
          { _id: insertedId, cantidad_total: 2, total_total: 12, maximo_total: 7 },
          { cantidad_total: 0, total_total: 0, maximo_total: null },
        ]);
      }
    } finally {
      await db.dropDatabase();
      await cliente.close();
    }
  },
);
