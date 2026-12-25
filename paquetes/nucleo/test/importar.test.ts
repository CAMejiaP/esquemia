import { createConnection, type RowDataPacket } from 'mysql2/promise';
import { describe, expect, test } from 'vitest';
import {
  type Campo,
  type ContenidoDiagrama,
  contenidoDiagrama,
  diagramaVacio,
  generarMysql,
  importarSql,
  PLANTILLAS,
  revisarMysql,
  type Tabla,
  versionesMinimas,
} from '../src/index.ts';
import { VALIDOS_MARIADB } from './casos-mariadb.ts';
import { VALIDOS } from './casos-mysql.ts';
import { alcanza, version } from './servidor-mysql.ts';

const importar = (script: string, base = diagramaVacio()) => importarSql('mysql', script, base);
const tabla = (c: ContenidoDiagrama, nombre: string) =>
  c.tablas.find((t) => t.nombre === nombre) as Tabla;
const campo = (c: ContenidoDiagrama, t: string, nombre: string) =>
  tabla(c, t).campos.find((x) => x.nombre === nombre) as Campo;
/** Importa una tabla `a` con un solo campo `x`. */
const conTipo = (tipo: string) => {
  const { contenido, avisos } = importar(`CREATE TABLE a (x ${tipo})`);
  return { ...campo(contenido, 'a', 'x'), avisos: avisos.length };
};
const mensajes = (script: string, base = diagramaVacio()) =>
  importar(script, base).avisos.map((a) => a.mensaje);
const relaciones = (c: ContenidoDiagrama) =>
  c.relaciones.map((r) => {
    const nombres = (id: string, cual: 'origen' | 'destino') => {
      const t = c.tablas.find((x) => x.id === id);
      const campos = r.pares.map((p) => t?.campos.find((x) => x.id === p[cual])?.nombre);
      return `${t?.nombre}(${campos})`;
    };
    return `${nombres(r.origen, 'origen')} -> ${nombres(r.destino, 'destino')} ${r.alBorrar}/${r.alActualizar}`;
  });

const casos: [string, ContenidoDiagrama][] = [
  ...Object.entries(VALIDOS),
  ...PLANTILLAS.filter((p) => p.motor === 'mysql').map((p) => [p.nombre, p.crear()] as const),
].map(([nombre, c]) => [nombre, c]);

/** Sin el orden de las líneas ni los nombres de claves e índices, que Esquemia genera. */
const comparable = (script: string) =>
  script
    .split('\n')
    .map((x) => x.replace(/ DEFAULT NULL|,$/g, '').replace(/(KEY|CONSTRAINT) `[^`]*`/, '$1'))
    .sort();

test.each(casos)('un script de Esquemia se importa y vuelve a salir igual: %s', (_, c) => {
  const script = generarMysql(c);
  const { contenido, avisos } = importar(script);
  expect(comparable(generarMysql(contenido))).toEqual(comparable(script));
  expect(avisos).toEqual([]);
});

test('lee una copia de phpMyAdmin, que pone las claves al final', () => {
  const { contenido, avisos, nuevas } = importar(`
-- phpMyAdmin SQL Dump
SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
/*!40101 SET NAMES utf8mb4 */;
CREATE TABLE \`pedido\` (
  \`id\` int(11) NOT NULL,
  \`cliente_id\` int(11) DEFAULT NULL,
  \`estado\` enum('nuevo','it''s; ok') COLLATE utf8mb4_bin NOT NULL DEFAULT 'nuevo',
  \`creado\` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin COMMENT='Ventas';
INSERT INTO \`pedido\` VALUES (1, 2, 'CREATE TABLE x (y int);', '-- \\'; '), (2, 3, "a", '');
CREATE TABLE \`cliente\` (\`id\` int(11) NOT NULL, \`correo\` varchar(80) NOT NULL) ENGINE=InnoDB;
ALTER TABLE \`pedido\` ADD PRIMARY KEY (\`id\`), ADD KEY \`cliente_id\` (\`cliente_id\`);
ALTER TABLE \`cliente\` ADD PRIMARY KEY (\`id\`), ADD UNIQUE KEY \`correo\` (\`correo\`);
ALTER TABLE \`pedido\` MODIFY \`id\` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=3;
ALTER TABLE \`pedido\` ADD CONSTRAINT \`pedido_ibfk_1\` FOREIGN KEY (\`cliente_id\`)
  REFERENCES \`cliente\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE;
COMMIT;`);
  expect(avisos).toEqual([]);
  expect(nuevas).toHaveLength(2);
  expect(revisarMysql(contenido)).toEqual([]);
  expect(relaciones(contenido)).toEqual(['pedido(cliente_id) -> cliente(id) SET NULL/CASCADE']);
  expect(tabla(contenido, 'pedido')).toMatchObject({ comentario: 'Ventas', indices: [] });
  expect(campo(contenido, 'pedido', 'id')).toMatchObject({
    tipo: 'INT',
    parametros: '',
    pk: true,
    autoincremento: true,
  });
  expect(campo(contenido, 'pedido', 'estado')).toMatchObject({
    valores: ['nuevo', "it's; ok"],
    porDefecto: 'nuevo',
  });
  expect(campo(contenido, 'pedido', 'creado').porDefecto).toBe(
    'CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
  );
  expect(campo(contenido, 'cliente', 'correo').unico).toBe(true);
  expect(contenido.base?.intercalacion).toBe('utf8mb4_bin');
});

test('lee una copia de mysqldump, con vistas, disparadores y rutinas', () => {
  const { contenido, avisos } = importar(`
/*!40000 DROP DATABASE IF EXISTS \`tienda\`*/;
CREATE DATABASE /*!32312 IF NOT EXISTS*/ \`tienda\` /*!40100 DEFAULT CHARACTER SET utf8mb4 */;
USE \`tienda\`;
DROP TABLE IF EXISTS \`a\`;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE \`a\` (\`id\` int NOT NULL, \`f\` date) /*!50100 PARTITION BY HASH (id) PARTITIONS 4 */;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 DEFINER=\`root\`@\`%\`*/ /*!50003 TRIGGER \`tr\` BEFORE INSERT ON \`a\`
FOR EACH ROW BEGIN SET NEW.f = 'x;'; CREATE TABLE \`no\` (id int); END */;;
DELIMITER ;
/*!50001 CREATE VIEW \`v\` AS SELECT 1 AS \`id\`*/;
/*!50001 DROP VIEW IF EXISTS \`v\`*/;
/*!50001 CREATE ALGORITHM=UNDEFINED */
/*!50013 DEFINER=\`root\`@\`%\` SQL SECURITY DEFINER */
/*!50001 VIEW \`v\` AS select \`a\`.\`id\` from \`a\` */;
CREATE TABLE \`b\` (\`id\` int NOT NULL);`);
  expect(contenido.tablas.map((t) => t.nombre)).toEqual(['a', 'b']);
  expect(contenido.base).toMatchObject({ crear: true, nombre: 'tienda' });
  expect(avisos).toEqual([
    { mensaje: 'a: sus particiones no se importan.' },
    { mensaje: 'El diagrama solo guarda tablas. No se importa: 1 disparador, 1 vista.' },
  ]);
});

test('lee un script escrito a mano, en minúsculas y con claves en los campos', () => {
  const { contenido, avisos } = importar(`
# usuarios
create table usuario(id serial primary key, correo varchar(80) unique not null,
  jefe bigint unsigned references usuario(id) on delete set null, -- quien manda
  edad tinyint unsigned check (edad >= 18), saldo numeric(8,2) default .5);
create table tienda.rol (usuario bigint unsigned, nombre char(10),
  constraint pk primary key clave (usuario, nombre),
  foreign key (usuario) references usuario);
create index ix_saldo on usuario (saldo)`);
  expect(avisos).toEqual([]);
  expect(revisarMysql(contenido)).toEqual([]);
  expect(relaciones(contenido)).toEqual([
    'usuario(jefe) -> usuario(id) SET NULL/RESTRICT',
    'rol(usuario) -> usuario(id) RESTRICT/RESTRICT',
  ]);
  expect(tabla(contenido, 'usuario')).toMatchObject({
    indices: [{ nombre: 'ix_saldo' }],
    restricciones: [{ nombre: '', expresion: 'edad >= 18' }],
  });
  expect(campo(contenido, 'usuario', 'id')).toMatchObject({
    tipo: 'BIGINT',
    sinSigno: true,
    autoincremento: true,
    unico: false,
  });
  expect(campo(contenido, 'usuario', 'saldo').porDefecto).toBe('0.5');
});

test.each([
  ['TINYINT(1)', { tipo: 'BOOLEAN' }],
  ['TINYINT(1) DEFAULT 2', { tipo: 'TINYINT', porDefecto: '2' }],
  ['tinyint(1) unsigned', { tipo: 'TINYINT', sinSigno: true }],
  ['INT(10) UNSIGNED ZEROFILL', { tipo: 'INT', parametros: '', sinSigno: true }],
  ['DOUBLE PRECISION', { tipo: 'DOUBLE' }],
  ['CHARACTER VARYING(30)', { tipo: 'VARCHAR', parametros: '30' }],
  ['NATIONAL VARCHAR(30)', { tipo: 'VARCHAR', parametros: '30' }],
  ['DECIMAL(10, 2)', { tipo: 'DECIMAL', parametros: '10,2' }],
  ['DATETIME(6)', { tipo: 'DATETIME', parametros: '6' }],
  ["SET('a','b')", { tipo: 'SET', valores: ['a', 'b'] }],
  ['longtext CHECK (json_valid(`x`))', { tipo: 'JSON' }],
  ["VARCHAR(9) DEFAULT ''", { porDefecto: "''" }],
  ["VARCHAR(9) DEFAULT 'null'", { porDefecto: "'null'" }],
  ["VARCHAR(9) DEFAULT 'it\\'s'", { porDefecto: "it's" }],
  ["INT DEFAULT '5'", { porDefecto: '5' }],
  ['INT DEFAULT -5', { porDefecto: '-5' }],
  ['INT DEFAULT NULL', { porDefecto: null }],
  ["BIT(2) DEFAULT b'01'", { porDefecto: '01' }],
  ['CHAR(36) DEFAULT uuid()', { porDefecto: '(uuid())' }],
  ["JSON DEFAULT (_utf8mb4'{}')", { porDefecto: "(_utf8mb4'{}')" }],
  [
    'TIMESTAMP NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP',
    { porDefecto: 'ON UPDATE CURRENT_TIMESTAMP' },
  ],
])('entiende %s', (tipo, esperado) => {
  expect(conTipo(tipo)).toMatchObject({ ...esperado, avisos: 0 });
});

test.each([
  ['CREATE TABLE a (x VECTOR(3))', 'VARCHAR(255)'],
  ['CREATE TABLE a (x INT, y INT AS (x + 1) STORED)', 'calculado'],
  ['CREATE TABLE a (x TEXT, FULLTEXT KEY f (x))', 'FULLTEXT'],
  ['CREATE TABLE a (x TEXT, KEY f (x(20)))', 'texto largo'],
  ['CREATE TABLE a (x VARCHAR(90), KEY f (x(20)))', 'cubrirlo entero'],
  ['CREATE TABLE a (x INT, KEY f (x DESC))', 'DESC'],
  ['CREATE TABLE a (x INT, KEY f ((x + 1)))', 'expresión'],
  ['CREATE TABLE a (x INT, y INT, PRIMARY KEY (y, x))', 'orden'],
  ['CREATE TABLE a (x INT REFERENCES z (id))', 'no está en el script'],
  ['CREATE TABLE a (x INT) ENGINE=MyISAM', 'MyISAM'],
  ['CREATE TABLE a (x INT, y INT) ENGINE=Aria', 'a: Aria pasa a InnoDB'],
  ['CREATE TABLE a (x VARCHAR(9) COLLATE utf8mb4_bin)', 'utf8mb4_bin. En'],
  ['CREATE TABLE a (x INT) COLLATE=utf8mb4_unicode_ci', 'utf8mb4_unicode_ci'],
  ['CREATE TABLE a (x INT RARO)', '«RARO»'],
  ['CREATE TABLE a (x INT, CHECK (x > 0) NOT ENFORCED)', 'desactivada'],
  ['CREATE TABLE a (x INT); CREATE TABLE A (x INT)', 'más de una vez'],
  ['CREATE TABLE a (x INT); ALTER TABLE b ADD y INT', 'no la crea'],
])('avisa de lo que cambia o se pierde: %s', (script, parte) => {
  expect(mensajes(script)).toEqual([expect.stringContaining(parte)]);
  expect(tabla(importar(script).contenido, 'a').campos[0]?.nombre).toBe('x');
});

test('si algo está mal escrito, dice la línea y sigue con lo demás', () => {
  const { contenido, avisos } = importar(`CREATE TABLE a (
  id INT PRIMARY KEY,
  123 INT,
  b INT
);
CREATE TABLE c (id INT);
CREATE TABLE d (x VARCHAR(20) DEFAULT 'sin cerrar);`);
  expect(contenido.tablas.map((t) => t.campos.map((c) => c.nombre))).toEqual([['id', 'b'], ['id']]);
  expect(avisos.map((a) => a.linea)).toEqual([3, 7]);
  expect(importar('hola, ¿cómo estás?').nuevas).toEqual([]);
});

test('una clave foránea toma el tipo de su destino, y lo dice', () => {
  const script = `CREATE TABLE a (id VARCHAR(50) PRIMARY KEY);
CREATE TABLE b (a_id VARCHAR(20), FOREIGN KEY (a_id) REFERENCES a (id));`;
  expect(mensajes(script)).toEqual([
    'b.a_id pasa de VARCHAR(20) a VARCHAR(50), como el campo al que apunta.',
  ]);
});

test('sigue los cambios de ALTER TABLE', () => {
  const { contenido, avisos } = importar(`
CREATE TABLE a (id INT PRIMARY KEY, x INT, y INT, UNIQUE KEY u (x), KEY k (y));
CREATE TABLE b (id INT PRIMARY KEY, a_id INT, viejo INT,
  CONSTRAINT f FOREIGN KEY (a_id) REFERENCES a (id), CONSTRAINT g FOREIGN KEY (viejo) REFERENCES a (id));
ALTER TABLE a ADD COLUMN z INT NOT NULL AFTER id, ADD (p INT, q INT), CHANGE x equis BIGINT,
  DROP INDEX u, DROP COLUMN y, RENAME COLUMN id TO clave, ALTER q SET DEFAULT 4;
ALTER TABLE b DROP FOREIGN KEY g;
RENAME TABLE a TO nueva;
ALTER TABLE b RENAME TO otra;`);
  expect(avisos).toEqual([]);
  expect(tabla(contenido, 'nueva').campos.map((c) => c.nombre)).toEqual([
    'clave',
    'z',
    'equis',
    'p',
    'q',
  ]);
  expect(tabla(contenido, 'nueva').indices).toEqual([]);
  expect(campo(contenido, 'nueva', 'equis')).toMatchObject({ tipo: 'BIGINT', unico: false });
  expect(campo(contenido, 'nueva', 'q').porDefecto).toBe('4');
  expect(relaciones(contenido)).toEqual(['otra(a_id) -> nueva(clave) RESTRICT/RESTRICT']);
});

test('al agregar a un diagrama no toca lo que ya estaba, y se une a ello', () => {
  const base = importar('CREATE TABLE rol (id INT PRIMARY KEY, nombre VARCHAR(20))').contenido;
  const { contenido, nuevas, avisos } = importar(
    `DROP TABLE IF EXISTS rol; CREATE TABLE rol (id BIGINT);
ALTER TABLE rol ADD PRIMARY KEY (id), ADD otra INT;
CREATE TABLE usuario (id INT PRIMARY KEY, rol_id INT, FOREIGN KEY (rol_id) REFERENCES rol (id));`,
    base,
  );
  expect(tabla(contenido, 'rol')).toEqual(tabla(base, 'rol'));
  expect(nuevas).toEqual([tabla(contenido, 'usuario').id]);
  expect(relaciones(contenido)).toEqual(['usuario(rol_id) -> rol(id) RESTRICT/RESTRICT']);
  expect(avisos).toEqual([{ mensaje: 'rol ya está en el diagrama, y no se cambia.', linea: 1 }]);
});

test('un ALTER TABLE cambia una tabla que ya estaba en el diagrama', () => {
  const base = importar('CREATE TABLE a (id INT PRIMARY KEY); CREATE TABLE b (id INT)').contenido;
  const r = importar('ALTER TABLE b ADD a_id INT, ADD FOREIGN KEY (a_id) REFERENCES a (id)', base);
  expect(r).toMatchObject({ nuevas: [], cambiadas: 1, relaciones: 1, avisos: [] });
  expect(tabla(base, 'b').campos).toHaveLength(1);
});

test('una copia grande con muchas filas se lee rápido', () => {
  const fila = `(1,'${"texto \\' con; comillas ".repeat(8)}',3.5,NULL),`;
  const datos = `INSERT INTO a VALUES ${fila.repeat(100_000)}(1,'',1,NULL);\n`;
  const inicio = performance.now();
  const { nuevas } = importar(`CREATE TABLE a (id INT);\n${datos}CREATE TABLE b (id INT);`);
  expect(nuevas).toHaveLength(2);
  expect(performance.now() - inicio).toBeLessThan(5000);
});

const servidores = (['mysql', 'mariadb'] as const).flatMap((motor) =>
  (process.env[`${motor.toUpperCase()}_URLS`]?.split(',') ?? []).map(
    (uri) => [motor, uri] as const,
  ),
);

describe.each(servidores)('lo que muestra %s se importa sin perder nada, %s', (motor, uri) => {
  const suyos = motor === 'mysql' ? casos : Object.entries(VALIDOS_MARIADB);
  test.each(suyos)('%s', async (_, c) => {
    const actual = await version(uri);
    if (versionesMinimas(motor, c).some((v) => !alcanza(actual, v.version))) return;
    const conexion = await createConnection({ uri, multipleStatements: true });
    const bases = [0, 1].map(() => `esquemia_${crypto.randomUUID().replaceAll('-', '')}`);
    const crear = async (base: string | undefined, script: string) => {
      await conexion.query(`CREATE DATABASE ${base}; USE ${base}`);
      await conexion.query(script);
      const [tablas] = await conexion.query<RowDataPacket[]>('SHOW TABLES');
      const ddl: string[] = [];
      for (const t of tablas) {
        const [[fila]] = await conexion.query<RowDataPacket[]>('SHOW CREATE TABLE ??', [
          Object.values(t)[0],
        ]);
        ddl.push(fila?.['Create Table']);
      }
      return `${ddl.join(';\n')};`;
    };
    try {
      const sinBase = { ...c, ...(c.base && { base: { ...c.base, crear: false } }) };
      const original = await crear(bases[0], generarMysql(sinBase));
      const { contenido, avisos } = importarSql(motor, original, diagramaVacio(motor));
      // Cada campo JSON de MariaDB trae la suya, y es la única que se pierde.
      const otros = avisos.filter((a) => !a.mensaje.startsWith('El script usa utf8mb4_bin.'));
      expect(motor === 'mysql' ? avisos : otros).toEqual([]);
      const copia = await crear(bases[1], generarMysql(contenido));
      expect(comparable(copia)).toEqual(comparable(original));
    } finally {
      for (const base of bases) await conexion.query(`DROP DATABASE IF EXISTS ${base}`);
      await conexion.end();
    }
  });
});

test('lo que no cabe en el diagrama se avisa y no impide importar el resto', () => {
  const largo = Array(900).fill(123).join(',');
  const { contenido, avisos } = importar(`
    CREATE TABLE a (
      id INT PRIMARY KEY,
      x VARCHAR(3000) DEFAULT '${'x'.repeat(2500)}',
      e ENUM('corto', '${'y'.repeat(300)}'),
      ${Array.from({ length: 70 }, (_, i) => `c${i} INT, KEY k${i} (c${i}, id),`).join('\n')}
      CHECK (id IN (${largo})),
      ${Array.from({ length: 101 }, (_, i) => `CHECK (id <> ${i})`).join(',\n')}
    );
    CREATE TABLE b (id INT PRIMARY KEY);`);
  expect(contenidoDiagrama.safeParse(contenido).success).toBe(true);
  expect(contenido.tablas.map((t) => t.nombre)).toEqual(['a', 'b']);
  expect(campo(contenido, 'a', 'x').porDefecto).toBeNull();
  expect(campo(contenido, 'a', 'e').valores).toEqual(['corto']);
  expect(tabla(contenido, 'a').indices).toHaveLength(64);
  expect(tabla(contenido, 'a').restricciones).toHaveLength(100);
  expect(avisos).toHaveLength(5);
});

test('un script enredado no bloquea ni tumba la página', () => {
  const muchos = 30_000;
  const anidado = `CREATE TABLE a (id INT, CHECK (${'('.repeat(muchos)}id > 0${')'.repeat(muchos)}));`;
  const { contenido } = importar(anidado);
  expect(tabla(contenido, 'a').restricciones[0]?.expresion).toBe('id > 0');

  // Miles de avisos en líneas distintas, y los repetidos se dicen una vez.
  const cambios = Array.from({ length: 20_000 }, (_, i) => `ALTER TABLE t${i} ADD x INT;`);
  const { avisos } = importar([...cambios, ...cambios].join('\n'));
  expect(avisos).toHaveLength(20_000);
  expect(avisos.at(-1)?.linea).toBe(20_000);
}, 10_000);
