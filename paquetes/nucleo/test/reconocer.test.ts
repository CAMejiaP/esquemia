import { expect, test } from 'vitest';
import {
  adivinarMotor,
  diagramar,
  escribirArchivo,
  generarScript,
  type Motor,
  PLANTILLAS,
  reconocerArchivo,
  reconocerTexto,
} from '../src/index.ts';

const traer = (motor: Motor, texto: string) =>
  diagramar(motor, { clase: 'script', texto }, 'prueba.sql');

test('reconoce el motor de lo que escribe Esquemia, y vuelve con lo mismo', () => {
  for (const p of PLANTILLAS) {
    const script = generarScript(p.motor, p.crear());
    // Sin nada que sea solo de MariaDB, su script es el mismo que el de MySQL.
    const esperado = p.motor === 'mariadb' ? /^(mariadb|mysql)$/ : new RegExp(`^${p.motor}$`);
    expect(adivinarMotor(script), p.id).toMatch(esperado);
    const { contenido, avisos } = traer(p.motor, script);
    const nombres = (c: typeof contenido) =>
      c.tablas.map((t) => [t.nombre, t.campos.length]).sort();
    expect(nombres(contenido), p.id).toEqual(nombres(p.crear()));
    // Un script de MongoDB no dice las referencias.
    expect(avisos.length, p.id).toBe(p.motor === 'mongodb' ? 1 : 0);
  }
});

test('reconoce una copia por su encabezado y no por lo que lleva dentro', () => {
  const tabla = 'CREATE TABLE `a` (`id` int NOT NULL AUTO_INCREMENT) ENGINE=InnoDB;';
  expect(adivinarMotor(`-- MySQL dump 10.13  Distrib 8.4.0\n${tabla}`)).toBe('mysql');
  expect(adivinarMotor(`/*M!999999\\- enable the sandbox mode */\n${tabla}`)).toBe('mariadb');
  expect(adivinarMotor(`-- MariaDB dump 10.19\n${tabla}`)).toBe('mariadb');
  expect(adivinarMotor("--\n-- PostgreSQL database dump\n--\nINSERT INTO x VALUES ('GO');")).toBe(
    'postgresql',
  );
});

test('si el script sirve en varios motores, no adivina', () => {
  expect(adivinarMotor('CREATE TABLE a (id INTEGER PRIMARY KEY, nombre VARCHAR(20));')).toBe(null);
  expect(adivinarMotor('hola')).toBe(null);
});

test('las vistas, funciones, procedimientos y triggers llegan con el diagrama', () => {
  const { contenido } = traer(
    'mysql',
    `CREATE TABLE a (id INT PRIMARY KEY, n INT);
CREATE VIEW v AS SELECT id FROM a;
DELIMITER $$
CREATE FUNCTION f() RETURNS INT DETERMINISTIC RETURN 1$$
CREATE PROCEDURE p() BEGIN SELECT 1; END$$
CREATE TRIGGER t BEFORE INSERT ON a FOR EACH ROW BEGIN SET NEW.n = 1; END$$
DELIMITER ;`,
  );
  expect(contenido.objetos?.map((o) => o.clase).sort()).toEqual([
    'funcion',
    'procedimiento',
    'trigger',
    'vista',
  ]);
});

test('lee un script de mongosh escrito a mano sin ejecutarlo', () => {
  const { contenido, avisos } = traer(
    'mongodb',
    `use tienda
db.createCollection('cliente', { validator: { $jsonSchema: { bsonType: 'object', required: ['correo'], properties: { correo: { bsonType: 'string' } } } } })
db.cliente.createIndex({ correo: 1 }, { unique: true })
db["pedido"].createIndexes([{ fecha: -1 }, { estado: 1, fecha: 1 }]);
db.cliente.insertMany([{ correo: 'x', hoy: new Date() }]);
// db.createCollection("comentada")
db.createCollection("mala", { validator: hacerValidador() });
db.createView('activos', 'cliente', [{ $match: { activo: true } }]);
`,
  );
  expect(contenido.tablas.map((t) => [t.nombre, t.indices.length])).toEqual([
    ['cliente', 0],
    ['pedido', 2],
  ]);
  // El de un solo campo queda dicho en el campo.
  expect(contenido.tablas[0]?.campos.find((c) => c.nombre === 'correo')?.unico).toBe(true);
  expect(contenido.objetos?.map((o) => o.nombre)).toEqual(['activos']);
  expect(avisos.find((a) => a.linea === 7)?.mensaje).toContain('hacerValidador');
});

test('un archivo se reconoce por lo que lleva dentro', async () => {
  const [p] = PLANTILLAS;
  if (!p) throw new Error('sin plantillas');
  const json = escribirArchivo({ nombre: 'Mi tienda', motor: p.motor, contenido: p.crear() });
  const leido = await reconocerArchivo(new Blob([json]), 'sin-extension');
  expect(leido).toMatchObject({ clase: 'esquemia', archivo: { nombre: 'Mi tienda' } });
  const utf16 = Buffer.concat([
    Buffer.from([0xff, 0xfe]),
    Buffer.from('CREATE TABLE a', 'utf16le'),
  ]);
  expect(await reconocerArchivo(new Blob([utf16]), 'copia.sql')).toEqual({
    clase: 'script',
    texto: 'CREATE TABLE a',
  });
  await expect(reconocerArchivo(new Blob([new Uint8Array(500)]), 'foto.png')).rejects.toThrow(
    'no es un script',
  );
  expect(() => reconocerTexto('{"a": 1}')).toThrow('no es un diagrama');
});

test('lo que dicen los datos no confunde', () => {
  const datos = "INSERT INTO `a` VALUES ('[Live] [dbo] NUMBER(2)');\n";
  expect(adivinarMotor(`CREATE TABLE \`a\` (n NVARCHAR(20));\n${datos.repeat(3)}`)).toBe('mysql');
  expect(adivinarMotor('CREATE TABLE [a] ([id] INTEGER NOT NULL, [n] NVARCHAR(9));')).toBe(
    'sqlite',
  );
  expect(adivinarMotor('CREATE TABLE [a] ([id] [int] NOT NULL, [n] NVARCHAR(9));')).toBe(
    'sqlserver',
  );
});

test('en un script de mongosh, lo comentado y lo que va dentro de otra cosa no cuenta', () => {
  const { contenido } = traer(
    'mongodb',
    `/*
db.createCollection("vieja");
*/
const texto = \`
db.createCollection("escrita");
\`;
db.log.insertOne({ que: "x; db.createCollection('citada')" })
db.ventas.pedido.createIndex({ fecha: 1 }); db . createCollection ( "ultima" )`,
  );
  expect(contenido.tablas.map((t) => t.nombre)).toEqual(['ventas.pedido', 'ultima']);
});

test('lo que no cabe en un diagrama se dice antes de crearlo', () => {
  const muchas = (n: number, linea: (i: number) => string) =>
    Array.from({ length: n }, (_, i) => linea(i)).join('\n');
  for (const [motor, script] of [
    ['mongodb', muchas(1001, (i) => `db.createCollection("c${i}")`)],
    ['mysql', muchas(1001, (i) => `CREATE TABLE t${i} (id INT);`)],
  ] as const) {
    const { contenido, avisos } = traer(motor, script);
    expect(contenido.tablas).toEqual([]);
    expect(avisos[0]?.mensaje).toContain('pasa de lo que admite');
  }
  const indices = traer(
    'mongodb',
    muchas(70, (i) => `db.a.createIndex({ c${i}: 1, d: 1 })`),
  );
  expect(indices.contenido.tablas[0]?.indices).toHaveLength(64);
  expect(indices.avisos.map((a) => a.mensaje).join()).toContain('solo se importan 64');
});

test('un texto hecho para tardar no bloquea la página', () => {
  const n = 500_000;
  for (const texto of ['/*'.repeat(n), ' '.repeat(n), 'db\n'.repeat(n), `db${'.a'.repeat(n)}`]) {
    const inicio = performance.now();
    adivinarMotor(texto);
    traer('mongodb', texto);
    expect(performance.now() - inicio).toBeLessThan(3000);
  }
});
