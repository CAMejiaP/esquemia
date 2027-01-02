import { expect, test } from 'vitest';
import { mismoSql } from '../src/cambios/huella.ts';
import {
  agregarCampo,
  type Campo,
  type ContenidoDiagrama,
  cambiarCampo,
  cambiarTabla,
  comparar,
  diagramaVacio,
  diferencias,
  type FotoBase,
  fotoDe,
  fotoVacia,
  generarCambios,
  importarSql,
  type Motor,
  type MotorSql,
  normalizar,
  revisar,
  sinCambios,
  type Tabla,
  traerTodo,
} from '../src/index.ts';

/** Fallos de la cuarta búsqueda. Los que necesitan una base real están en cambios-real-hallazgos. */

const importar = (motor: MotorSql, sql: string) => importarSql(motor, sql, diagramaVacio(motor));
const fotoDeSql = (motor: MotorSql, script: string): FotoBase =>
  fotoDe(motor, { script, base: 'b', esquema: '' }, 'prueba', diagramaVacio(motor));
const laTabla = (c: ContenidoDiagrama, nombre: string) =>
  c.tablas.find((t) => t.nombre === nombre) as Tabla;
const conCampo = (c: ContenidoDiagrama, de: string, nombre: string, datos: Partial<Campo>) => {
  const t = laTabla(c, de);
  return cambiarCampo(c, t.id, t.campos.find((x) => x.nombre === nombre)?.id ?? '', datos);
};
const mensajes = (motor: Motor, c: ContenidoDiagrama) => revisar(motor, c).map((p) => p.mensaje);

test('pg_dump 18: los NOT NULL de una tabla que hereda no son campos', () => {
  const { contenido, avisos } = importar(
    'postgresql',
    `CREATE TABLE public.m (id integer NOT NULL, b text, "not" integer);
CREATE TABLE public.h (NOT NULL id, CONSTRAINT nn NOT NULL b, x integer) INHERITS (public.m);`,
  );
  expect(avisos).toEqual([]);
  expect(laTabla(contenido, 'h').campos.map((c) => c.nombre)).toEqual(['id', 'b', 'not', 'x']);
});

test('mariadb-dump: la intercalación de un campo JSON no se avisa, y la de un texto sí', () => {
  const script = (tipo: string) => `CREATE TABLE t (id int(11) NOT NULL, ${tipo}, PRIMARY KEY (id))
ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`;
  const json = importar(
    'mariadb',
    script(
      'j longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`j`))',
    ),
  );
  expect(json.avisos).toEqual([]);
  expect(laTabla(json.contenido, 't').campos[1]?.tipo).toBe('JSON');
  expect(importar('mariadb', script('j longtext COLLATE utf8mb4_bin')).avisos).toHaveLength(1);
});

test('una tabla que se llama `select` no cambia lo que dice una vista', () => {
  const escrita = 'CREATE VIEW v AS SELECT x.id AS a FROM t x JOIN `select` y ON x.id IS NOT NULL';
  const guardada =
    'CREATE VIEW `v` AS select `x`.`id` AS `a` from (`t` `x` join `select` `y` on((`x`.`id` is not null)))';
  expect(mismoSql('mysql', escrita, guardada)).toBe(true);
  expect(mismoSql('mysql', escrita, guardada.replace('`select`', '`otra`'))).toBe(false);
});

test('SQL Server: lo que no se convierte se copia aunque empiece a numerarse solo', () => {
  const foto = fotoDeSql('sqlserver', 'CREATE TABLE t (k int NOT NULL PRIMARY KEY, x xml NULL);');
  const c = conCampo(foto.contenido, 't', 'x', { tipo: 'bigint', autoincremento: true });
  const { script, advertencias } = generarCambios('sqlserver', foto, c);
  expect(script).toContain('ALTER TABLE t ADD x bigint NULL;');
  expect(script).toContain('CONVERT(bigint, CONVERT(nvarchar(max), x_antes))');
  expect(script).not.toContain('IDENTITY');
  expect(advertencias.map((x) => x.mensaje).join()).toContain('empieza a numerarse solo');
});

test('un índice toma el nombre del de una relación que ya no hacía falta', () => {
  const foto = fotoDeSql(
    'postgresql',
    `CREATE TABLE a (id int PRIMARY KEY);
CREATE TABLE b (a int NOT NULL REFERENCES a (id), x int NOT NULL, PRIMARY KEY (a, x));
CREATE INDEX mio ON b (a);`,
  );
  const t = laTabla(foto.contenido, 'b');
  const campos = t.campos.map((c) => c.id);
  const c = cambiarTabla(foto.contenido, t.id, {
    indices: [{ id: 'i', nombre: 'mio', campos: campos.toReversed(), unico: false }],
  });
  const { script } = generarCambios('postgresql', foto, c);
  expect(script.indexOf('DROP INDEX mio;')).toBeGreaterThan(-1);
  expect(script.indexOf('CREATE INDEX mio ON b (x, a);')).toBeGreaterThan(
    script.indexOf('DROP INDEX mio;'),
  );
});

test.each(['mysql', 'sqlite', 'postgresql', 'sqlserver', 'oracle'] as const)(
  '%s: traer todo deja el índice que quedó sin su relación',
  (motor) => {
    const numero = motor === 'oracle' ? 'NUMBER(10)' : 'INT';
    const conRelacion = importar(
      motor,
      `CREATE TABLE a (id ${numero} NOT NULL PRIMARY KEY); CREATE TABLE b (id ${numero} NOT NULL PRIMARY KEY, a ${numero}, CONSTRAINT f FOREIGN KEY (a) REFERENCES a (id));`,
    ).contenido;
    const b = laTabla(conRelacion, 'b');
    const enBase = {
      ...cambiarTabla(conRelacion, b.id, {
        indices: [{ id: 'i', nombre: 'mio', campos: [b.campos[1]?.id ?? ''], unico: false }],
      }),
      relaciones: [],
    };
    const { contenido } = traerTodo(motor, fotoVacia(enBase), conRelacion);
    expect(diferencias(motor, fotoVacia(enBase), contenido)).toEqual([]);
    expect(laTabla(contenido, 'b').indices.map((x) => x.nombre)).toEqual(['mio']);
  },
);

test('MariaDB avisa de una figura que no se repite, y MySQL 5.7 de un segundo TIMESTAMP', () => {
  const con = (motor: MotorSql, unico: string) =>
    mensajes(
      motor,
      importar(motor, `CREATE TABLE t (id INT NOT NULL PRIMARY KEY, a POLYGON NOT NULL ${unico});`)
        .contenido,
    );
  const esperado = expect.stringContaining('no deja cambiar después una tabla con filas');
  expect(con('mariadb', 'UNIQUE')).toContainEqual(esperado);
  expect(con('mariadb', '')).not.toContainEqual(esperado);

  const foto = fotoDeSql(
    'mysql',
    'CREATE TABLE t (id INT NOT NULL PRIMARY KEY, a TIMESTAMP NOT NULL);',
  );
  const t = laTabla(foto.contenido, 't');
  const nuevo = { nombre: 'b', tipo: 'TIMESTAMP', parametros: '', porDefecto: null };
  const avisa = (nulo: boolean) =>
    generarCambios('mysql', foto, agregarCampo(foto.contenido, t.id, { ...nuevo, nulo }))
      .advertencias.map((x) => x.mensaje)
      .join();
  expect(avisa(false)).toContain('TIMESTAMP');
  expect(avisa(true)).not.toContain('TIMESTAMP');
});

test('dos condiciones con el mismo nombre en la madre y la hija', () => {
  const script = (suya: string) => `CREATE TABLE m (a integer, CONSTRAINT ck CHECK (a > 0));
CREATE TABLE h (x integer, CONSTRAINT ck CHECK (${suya})) INHERITS (m);`;
  const mala = expect.stringContaining('igual que otra distinta que hereda de m');
  const igual = importar('postgresql', script('a > 0')).contenido;
  expect(mensajes('postgresql', igual)).not.toContainEqual(mala);
  expect(mensajes('postgresql', importar('postgresql', script('a > 5')).contenido)).toContainEqual(
    mala,
  );
  // La base las guarda como una sola.
  const unaSola = fotoDe(
    'postgresql',
    {
      script:
        'CREATE TABLE m (a integer, CONSTRAINT ck CHECK ((a > 0)));\nCREATE TABLE h (x integer) INHERITS (m);',
      base: 'b',
      esquema: '',
    },
    'prueba',
    igual,
  );
  expect(sinCambios(comparar('postgresql', unaSola, igual))).toBe(true);
});

test('si una madre pierde el campo y otra lo tiene, la hija conserva el suyo', () => {
  const c = importar(
    'postgresql',
    'CREATE TABLE m (a integer); CREATE TABLE n (a integer); CREATE TABLE h (x integer) INHERITS (m, n);',
  ).contenido;
  const suyo = laTabla(c, 'h').campos.find((x) => x.nombre === 'a')?.id;
  const sin = normalizar({
    ...c,
    tablas: c.tablas.map((t) => (t.nombre === 'm' ? { ...t, campos: [] } : t)),
  });
  expect(laTabla(sin, 'h').campos.find((x) => x.nombre === 'a')?.id).toBe(suyo);
});

test('SQLite: al crear una tabla otra vez, sus índices siguen ahí y con su nombre', () => {
  const foto = fotoDeSql(
    'sqlite',
    `CREATE TABLE a (id INTEGER PRIMARY KEY);
CREATE TABLE b (x INT NOT NULL, a INT NOT NULL REFERENCES a (id), u INT, PRIMARY KEY (a, x));
CREATE INDEX el_mio ON b (a);
CREATE UNIQUE INDEX solo_uno ON b (u);`,
  );
  const { script } = generarCambios(
    'sqlite',
    foto,
    conCampo(foto.contenido, 'b', 'x', { tipo: 'TEXT' }),
  );
  expect(script).toContain('CREATE INDEX el_mio ON b (a);');
  expect(script).toContain('CREATE UNIQUE INDEX solo_uno ON b (u);');
});

test.each(['mysql', 'mariadb', 'sqlite', 'postgresql', 'sqlserver'] as const)(
  '%s: una vista que se borró y se dibujó otra vez reemplaza a la anterior',
  (motor) => {
    const entre = motor === 'sqlserver' ? '\nGO\n' : '\n';
    const foto = fotoDeSql(
      motor,
      ['CREATE TABLE t (a int, b int);', 'CREATE VIEW v AS SELECT a FROM t;', ''].join(entre),
    );
    const [vista] = foto.contenido.objetos ?? [];
    expect(vista?.nombre).toBe('v');
    const sql = 'CREATE VIEW v AS SELECT b FROM t';
    const c = { ...foto.contenido, objetos: vista && [{ ...vista, id: 'otra', sql }] };
    const { script, borrar } = generarCambios(motor, foto, c);
    expect(borrar).toEqual([]);
    expect(script).toMatch(
      motor === 'sqlserver' ? /CREATE OR ALTER VIEW/ : /DROP VIEW \W?v\W?;[\s\S]*CREATE VIEW/,
    );
  },
);

test('MongoDB: una vista que se dibujó otra vez reemplaza a la anterior', () => {
  const vacio = diagramaVacio('mongodb');
  const t = {
    id: 't',
    nombre: 't',
    x: 0,
    y: 0,
    color: 'verde',
    comentario: '',
    campos: [],
    indices: [],
    restricciones: [],
  } as Tabla;
  const con = (id: string, sql: string): ContenidoDiagrama => ({
    ...vacio,
    tablas: [t],
    objetos: [{ id, clase: 'vista', nombre: 'v', sql, coleccion: 't', x: 0, y: 0 }],
  });
  const antes = con('una', '[{ $match: { a: 1 } }]');
  const { script, borrar } = generarCambios(
    'mongodb',
    fotoVacia(antes),
    con('otra', '[{ $match: { a: 2 } }]'),
  );
  expect(borrar).toEqual([]);
  expect(script).toMatch(/drop\(\)[\s\S]*createView|drop\(\)[\s\S]*viewOn/);
});
