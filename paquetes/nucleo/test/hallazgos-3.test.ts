import { expect, test } from 'vitest';
import { copiarNombres } from '../src/cambios/copiar-nombres.ts';
import {
  adivinarMotor,
  agregarCampo,
  agregarIndice,
  borrarCampo,
  borrarTipo,
  type Campo,
  type ContenidoDiagrama,
  cambiarCampo,
  cambiarIndice,
  cambiarTabla,
  cambiosEntre,
  comparar,
  crearTabla,
  crearTipo,
  diagramaVacio,
  diferencias,
  type FotoBase,
  fotoDe,
  fotoVacia,
  generarCambios,
  generarScript,
  juntar,
  type MotorSql,
  moverCampo,
  relacionarTablas,
  revisar,
  sinCambios,
  type Tabla,
  traer,
  traerTodo,
} from '../src/index.ts';
import { conNombresDeAhora } from '../src/uso.ts';

/** Fallos de la tercera búsqueda, hallados con diagramas al azar contra los siete motores reales. */

const conTabla = (motor: MotorSql, ...campos: Partial<Campo>[]): ContenidoDiagrama => {
  let c = cambiarTabla(crearTabla(diagramaVacio(motor), 0, 0, 't'), 't', { nombre: 'cosa' });
  for (const x of campos) {
    c = agregarCampo(c, 't', { nulo: true, parametros: '', porDefecto: null, ...x });
  }
  return c;
};
const laTabla = (c: ContenidoDiagrama, id = 't') => c.tablas.find((t) => t.id === id) as Tabla;
const elCampo = (c: ContenidoDiagrama, nombre: string, t = 't') =>
  laTabla(c, t).campos.find((x) => x.nombre === nombre) as Campo;
const leer = (motor: MotorSql, script: string, c: ContenidoDiagrama): FotoBase =>
  fotoDe(motor, { script, base: 'b', esquema: '' }, 'prueba', c);
const igualA = (motor: MotorSql, script: string, c: ContenidoDiagrama) =>
  sinCambios(comparar(motor, leer(motor, script, c), c));
const pasar = (motor: MotorSql, a: ContenidoDiagrama, b: ContenidoDiagrama) =>
  generarCambios(motor, leer(motor, generarScript(motor, a), a), b).script;
const conCheck = (c: ContenidoDiagrama, expresion: string) =>
  cambiarTabla(c, 't', { restricciones: [{ id: 'ck', nombre: 'ck_a', expresion }] });

test.each([
  ['DECIMAL', '5,1', '2.55', '2.6'],
  ['DECIMAL', '5,0', '9.5', '10'],
])(
  'MySQL: el valor por defecto de un %s(%s) «%s» se guarda como «%s»',
  (tipo, parametros, suyo, guardado) => {
    const c = conTabla('mysql', { nombre: 'a', tipo, parametros, porDefecto: suyo });
    const script = (x: string) =>
      `CREATE TABLE cosa (id int unsigned NOT NULL AUTO_INCREMENT, a ${tipo}(${parametros}) ${x}, PRIMARY KEY (id));`;
    expect(igualA('mysql', script(`DEFAULT '${guardado}'`), c)).toBe(true);
    expect(igualA('mysql', script("DEFAULT '7'"), c)).toBe(false);
  },
);

test('mover los campos de la clave no pide otro índice para la relación', () => {
  let c = crearTabla(conTabla('mysql'), 400, 0, 'u');
  c = relacionarTablas(cambiarTabla(c, 'u', { nombre: 'otra' }), 'uno-muchos', 't', 'u');
  const { id } = laTabla(c, 'u').campos.find((x) => x.nombre !== 'id') as Campo;
  c = cambiarCampo(c, 'u', id, { pk: true });
  const movido = moverCampo(c, 'u', id, -1);
  expect(laTabla(movido, 'u').campos[0]?.id).toBe(id);
  expect(pasar('mysql', c, movido)).toBe('');
});

test('MySQL: quita la relación antes de quitarle el AUTO_INCREMENT a la clave', () => {
  let c = crearTabla(conTabla('mysql'), 400, 0, 'u');
  c = relacionarTablas(cambiarTabla(c, 'u', { nombre: 'otra' }), 'uno-muchos', 't', 'u');
  const sin = cambiarCampo(c, 't', elCampo(c, 'id').id, { autoincremento: false });
  const script = pasar('mysql', c, sin);
  const [quita, cambia, pone] = [
    /DROP FOREIGN KEY/,
    /CHANGE COLUMN|MODIFY/,
    /ADD (CONSTRAINT \S+ )?FOREIGN KEY/,
  ].map((x) => script.search(x)) as [number, number, number];
  expect(quita).toBeGreaterThan(-1);
  expect(cambia).toBeGreaterThan(quita);
  expect(pone).toBeGreaterThan(cambia);
});

test('MariaDB: un JSON que cambia conserva su revisión', () => {
  const c = conTabla('mariadb', { nombre: 'a', tipo: 'JSON' });
  const foto = leer(
    'mariadb',
    'CREATE TABLE cosa (id int unsigned NOT NULL AUTO_INCREMENT, a longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`a`)), PRIMARY KEY (id));',
    c,
  );
  const otro = cambiarCampo(c, 't', elCampo(c, 'a').id, { comentario: 'Nuevo' });
  expect(generarCambios('mariadb', foto, otro).script).toMatch(/`a` JSON/);
});

test('un nombre recortado no termina en un espacio', () => {
  let c = crearTabla(conTabla('mysql'), 400, 0, 'u');
  c = cambiarTabla(c, 'u', { nombre: `${'a'.repeat(55)} bcd` });
  const script = generarScript('mysql', relacionarTablas(c, 'uno-muchos', 't', 'u'));
  expect(script).toContain('`fk_aaa');
  expect(script).not.toMatch(/CONSTRAINT `[^`]* `/);
});

test('SQL Server no deja una condición de índice con un menos delante del campo', () => {
  let c = agregarIndice(conTabla('sqlserver', { nombre: 'a', tipo: 'int' }), 't');
  const con = (donde: string) => {
    const i = laTabla(c).indices[0]?.id ?? '';
    c = cambiarIndice(c, 't', i, {
      campos: [elCampo(c, 'a').id],
      postgres: { metodo: 'btree', donde },
    });
    return revisar('sqlserver', c).filter((p) => p.nivel === 'error');
  };
  expect(con('a > -4')).toEqual([]);
  expect(con('-a < 4')).not.toEqual([]);
});

test.each(['sqlserver', 'oracle'] as const)(
  '%s: nunca hay dos campos que se numeran solos',
  (motor) => {
    const tipo = motor === 'oracle' ? 'NUMBER' : 'int';
    const c = conTabla(motor, { nombre: 'a', tipo });
    const suelta = cambiarCampo(c, 't', elCampo(c, 'id').id, { autoincremento: false, pk: false });
    const otro = agregarCampo(suelta, 't', { nombre: 'nro', tipo, autoincremento: true, pk: true });
    const script = pasar(motor, c, otro);
    const agrega = script.search(/nro"? \w+(\(\d+\))?[^,;]* IDENTITY/i);
    // SQL Server no le quita a un campo lo de numerarse: pasa sus valores a otro.
    const deja = script.search(motor === 'oracle' ? /DROP IDENTITY/ : /DROP COLUMN id_antes;/);
    expect(deja).toBeGreaterThan(-1);
    expect(agrega).toBeGreaterThan(deja);
  },
);

test('traer solo el nombre de un campo cambia también las condiciones que lo usan', () => {
  const c = conCheck(conTabla('postgresql', { nombre: 'a', tipo: 'integer' }), 'a > 0');
  const a = elCampo(c, 'a').id;
  const otro = fotoVacia(conCheck(cambiarCampo(c, 't', a, { nombre: 'b' }), 'b > 0'));
  expect(diferencias('postgresql', otro, c).map((d) => d.id)).toContain(`campo:${a}`);
  const traido = traer('postgresql', otro, c, [`campo:${a}`]).contenido;
  expect(elCampo(traido, 'b').id).toBe(a);
  expect(laTabla(traido).restricciones[0]?.expresion).toBe('b > 0');
});

test('juntar avisa si un lado quitó el campo que el otro acaba de indexar', () => {
  const c = conTabla(
    'postgresql',
    { nombre: 'a', tipo: 'integer' },
    { nombre: 'b', tipo: 'integer' },
  );
  const [a, b] = ['a', 'b'].map((x) => elCampo(c, x).id) as [string, string];
  let copia = agregarIndice(c, 't');
  const i = laTabla(copia).indices[0]?.id ?? '';
  copia = cambiarIndice(copia, 't', i, { nombre: 'ix', campos: [a, b] });
  const { choques } = juntar('postgresql', c, borrarCampo(c, 't', b), copia);
  expect(choques.map((d) => d.id)).toContain(`indice:${i}`);
  expect(juntar('postgresql', c, copia, c).choques).toEqual([]);
});

test('PostgreSQL no numera solo un campo con un tipo propio', () => {
  let c = crearTipo(conTabla('postgresql'), 'regla', 'r');
  c = { ...c, tipos: (c.tipos ?? []).map((t) => ({ ...t, tipo: 'integer' })) };
  c = cambiarCampo(c, 't', elCampo(c, 'id').id, {
    postgres: { lista: false, actualizar: false, propio: 'r' },
  });
  expect(elCampo(c, 'id').tipo).toBe('integer');
  expect(elCampo(c, 'id').autoincremento).toBe(false);
});

test('reconoce PostgreSQL por sus tipos aunque el nombre lleve espacios', () => {
  const resto = 'CREATE TABLE a (id bigint PRIMARY KEY);';
  expect(adivinarMotor(`CREATE TYPE "de la línea" AS ENUM ('a');\n${resto}`)).toBe('postgresql');
  expect(adivinarMotor(`CREATE TYPE estado AS ENUM ('a');\n${resto}`)).toBe('postgresql');
});

test('un objeto sigue solo a lo que usa: la clave de otra tabla no es la suya', () => {
  let c = crearTabla(conTabla('sqlite', { nombre: 'a', tipo: 'TEXT' }), 400, 0, 'u');
  c = cambiarTabla(c, 'u', { nombre: 'otra' });
  const sql = (id: string, tabla = 'otra') =>
    `CREATE TRIGGER x AFTER INSERT ON ${tabla} WHEN NEW.${id} IS NULL BEGIN SELECT 1; END;`;
  const o = { id: 'o', clase: 'trigger' as const, nombre: 'x', sql: sql('id'), x: 0, y: 0 };
  const con = (...nombres: [string, string][]) =>
    conNombresDeAhora('sqlite', c, o, new Map(nombres)).sql;
  expect(con([elCampo(c, 'id').id, 'nro'])).toBe(sql('id'));
  expect(con([elCampo(c, 'id', 'u').id, 'nro'], ['u', 'nueva'])).toBe(sql('nro', 'nueva'));
});

test('borrar solo un tipo propio de un diagrama da un script', () => {
  const c = crearTipo(conTabla('postgresql'), 'lista', 'l');
  const foto = { ...fotoVacia(c), deDiagrama: true as const };
  expect(generarCambios('postgresql', foto, borrarTipo(c, 'l')).script).toMatch(/DROP TYPE/);
});

test.each([
  [
    'le pone su nombre',
    'CREATE INDEX mio ON cosa (otra_id);',
    /DROP INDEX ix_.*CREATE INDEX mio ON cosa \(otra_id\)/s,
  ],
  ['crea el que sobra', 'CREATE INDEX sobra ON cosa (id);', /CREATE INDEX sobra ON cosa \(id\)/],
])('la copia de SQLite para ensayar lleva el índice de una relación: %s', (_, suyo, esperado) => {
  const script = `CREATE TABLE otra (id INTEGER PRIMARY KEY);
    CREATE TABLE cosa (id INTEGER NOT NULL REFERENCES otra (id),
      otra_id INTEGER REFERENCES otra (id), PRIMARY KEY (id, otra_id));
    ${suyo}`;
  const base = leer('sqlite', script, diagramaVacio('sqlite'));
  const copia = leer('sqlite', generarScript('sqlite', base.contenido), base.contenido);
  expect(copiarNombres('sqlite', copia, base).join('\n')).toMatch(esperado);
});

test('SQLite: al quitar una vista, su trigger de más sigue a la vista o deja su nombre', () => {
  const c = conTabla('sqlite', { nombre: 'a', tipo: 'TEXT' });
  const objeto = (id: string, clase: 'vista' | 'trigger', nombre: string, sql: string) => ({
    ...{ id, clase, nombre, sql, x: 0, y: 0 },
  });
  const vista = (nombre: string) =>
    objeto('v', 'vista', nombre, `CREATE VIEW ${nombre} AS SELECT a FROM cosa`);
  const trigger = (id: string, de: string) =>
    objeto(id, 'trigger', 'tr', `CREATE TRIGGER tr INSTEAD OF INSERT ON ${de} BEGIN SELECT 1; END`);
  const foto = { ...fotoVacia(c), contenido: { ...c, objetos: [vista('v1'), trigger('x', 'v1')] } };
  const a = (...objetos: ReturnType<typeof objeto>[]) =>
    generarCambios('sqlite', foto, { ...c, objetos }).script;
  // Queda de más en la base, pero la vista a la que pertenece ahora se llama de otra forma.
  expect(a(vista('v2'))).toMatch(/CREATE TRIGGER tr INSTEAD OF INSERT ON v2/);
  // Otro trigger se queda con su nombre: no puede volver, ni hace falta borrarlo después.
  const otro = a(vista('v2'), trigger('y', 'v2'));
  expect(otro.match(/CREATE TRIGGER tr/g)).toHaveLength(1);
  expect(otro.match(/DROP TRIGGER tr/g)).toHaveLength(1);
});

test.each(['sqlite', 'sqlserver'] as const)(
  'una condición con una lista de valores se propone y se trae en %s como condición',
  (motor) => {
    const sin = conTabla(motor, { nombre: 'a', tipo: motor === 'sqlite' ? 'TEXT' : 'varchar' });
    const con = conCheck(sin, "a IN ('x', 'y')");
    const agregada = cambiosEntre(motor, sin, con);
    expect(agregada.map((d) => [d.id, d.estado])).toEqual([['condicion:ck', 'diagrama']]);
    expect(traerTodo(motor, fotoVacia(con), sin).contenido).toEqual(con);
    const otra = conCheck(sin, "a IN ('x', 'z')");
    const [cambia, ...mas] = cambiosEntre(motor, con, otra);
    expect(mas).toEqual([]);
    expect(cambia?.id).toBe('condicion:ck');
    expect(cambia?.cambios).toHaveLength(1);
  },
);

test('una condición no se trae dos veces si su campo cambia de tipo', () => {
  const con = conCheck(conTabla('sqlite', { nombre: 'a', tipo: 'TEXT' }), "a IN ('x', 'y')");
  const otro = cambiarCampo(con, 't', elCampo(con, 'a').id, { tipo: 'INTEGER' });
  const { contenido } = traerTodo('sqlite', fotoVacia(con), otro);
  expect(laTabla(contenido).restricciones).toHaveLength(1);
});
