import { describe, expect, test } from 'vitest';
import {
  aconsejar,
  borrarCampo,
  type Consejo,
  type ContenidoDiagrama,
  callar,
  claveDeRegla,
  contenidoDiagrama,
  dejarDeCallar,
  diagramaVacio,
  estaCallado,
  fotoDe,
  generarCambios,
  generarScript,
  MOTORES,
  type Motor,
  REGLAS,
  traerTodo,
} from '../src/index.ts';
import { plantillasDe } from './plantillas-prueba.ts';

test('lo heredado se aconseja en su tabla, y una tabla que hereda no está suelta', () => {
  const { c } = deBase(
    'postgresql',
    `CREATE TABLE persona (id integer PRIMARY KEY, precio real, alta timestamp);
CREATE TABLE cliente (saldo real, PRIMARY KEY (id)) INHERITS (persona);
CREATE TABLE a (id integer PRIMARY KEY);
CREATE TABLE b (id integer PRIMARY KEY, a_id integer REFERENCES a (id));`,
  );
  expect(mensajes(aconsejar('postgresql', c))).toEqual([
    'dinero-aproximado: persona.precio es real.',
    'dinero-aproximado: cliente.saldo es real.',
    'fecha-sin-zona: persona.alta es timestamp.',
  ]);
});

/** Un diagrama recién leído de una base creada con este script. */
function deBase(motor: Motor, script: string) {
  const vacio = diagramaVacio(motor);
  const foto = fotoDe(motor, { script, base: 'b', esquema: 'public' }, 'b', vacio, null);
  return { foto, c: traerTodo(motor, foto, vacio).contenido };
}
const mensajes = (lista: Consejo[]) => lista.map((x) => `${x.regla}: ${x.mensaje}`);
const arreglar = (c: ContenidoDiagrama, x: Consejo | undefined) => {
  if (!x?.arreglo) throw new Error('sin arreglo');
  return contenidoDiagrama.parse(x.arreglo.aplicar(c));
};

const LISTAS = `
CREATE TABLE lista (id integer PRIMARY KEY, nombre text NOT NULL);
CREATE TABLE tarea (id integer PRIMARY KEY, lista_id integer NOT NULL, hecha boolean NOT NULL,
  CONSTRAINT fk_tarea FOREIGN KEY (lista_id) REFERENCES lista (id));
`;

test('un índice que perdió un campo se avisa, y se puede quitar', () => {
  const { foto, c } = deBase(
    'postgresql',
    `${LISTAS} CREATE INDEX ix_tarea ON tarea (lista_id, hecha);`,
  );
  expect(aconsejar('postgresql', c, foto)).toEqual([]);
  const tarea = c.tablas.find((t) => t.nombre === 'tarea');
  const lista = tarea?.campos.find((x) => x.nombre === 'lista_id');
  const sin = borrarCampo(c, tarea?.id ?? '', lista?.id ?? '');
  const consejos = aconsejar('postgresql', sin, foto);
  expect(mensajes(consejos)[0]).toBe(
    'indice-recortado: tarea.ix_tarea también usaba lista_id y queda solo con hecha.',
  );
  // No se repite como índice de un sí o no.
  expect(consejos.filter((x) => x.regla.startsWith('indice'))).toHaveLength(1);
  const arreglado = arreglar(sin, consejos[0]);
  expect(generarCambios('postgresql', foto, arreglado).script).toContain('DROP INDEX ix_tarea');
  expect(generarCambios('postgresql', foto, arreglado).script).not.toContain('CREATE INDEX');
});

test('una relación de la base sin índice se avisa, y el arreglo sale en el script de cambios', () => {
  const { foto, c } = deBase('postgresql', LISTAS);
  const [consejo, ...otros] = aconsejar('postgresql', c, foto);
  expect(otros).toEqual([]);
  expect(consejo?.mensaje).toBe('tarea no tiene índice por lista_id.');
  expect(generarCambios('postgresql', foto, c).script).toBe('');
  const arreglado = arreglar(c, consejo);
  expect(generarCambios('postgresql', foto, arreglado).script).toContain(
    'CREATE INDEX ix_tarea_lista_id ON tarea (lista_id);',
  );
  expect(aconsejar('postgresql', arreglado, foto)).toEqual([]);
  // Sin una lectura no hay nada que avisar: el script de crear la base ya lo agrega.
  expect(aconsejar('postgresql', c)).toEqual([]);
});

test('un índice incluido en otro sobra, salvo que haga algo que el otro no', () => {
  const con = (indices: string) =>
    mensajes(
      aconsejar(
        'postgresql',
        deBase(
          'postgresql',
          LISTAS.replace('hecha boolean', 'orden integer NOT NULL, hecha boolean') + indices,
        ).c,
      ),
    );
  expect(con('CREATE INDEX a ON tarea (orden); CREATE INDEX b ON tarea (orden, hecha);')).toEqual([
    'indice-incluido: tarea.a (orden) está al comienzo de b (orden, hecha).',
  ]);
  for (const indices of [
    'CREATE UNIQUE INDEX a ON tarea (orden); CREATE INDEX b ON tarea (orden, hecha);',
    'CREATE INDEX a ON tarea (orden); CREATE INDEX b ON tarea (orden, hecha) WHERE hecha;',
    'CREATE INDEX a ON tarea (orden) WHERE hecha; CREATE INDEX b ON tarea (orden, hecha);',
    'CREATE INDEX a ON tarea (orden); CREATE INDEX b ON tarea (hecha, orden);',
  ]) {
    expect(con(indices), indices).toEqual([]);
  }
  expect(con('CREATE INDEX a ON tarea (hecha);')).toEqual([
    'indice-si-no: tarea.a solo tiene hecha.',
  ]);
  expect(con('CREATE INDEX a ON tarea (id) WHERE hecha;')).toEqual([]);
});

test('en SQL Server, un único con filas sin valor no cubre a otro índice', () => {
  const script = (nulo: string) =>
    `CREATE TABLE t (id int NOT NULL PRIMARY KEY, a int ${nulo}, b int NOT NULL);
     CREATE UNIQUE INDEX u ON t (a, b)${nulo === 'NULL' ? ' WHERE a IS NOT NULL' : ''}; CREATE INDEX i ON t (a);`;
  expect(aconsejar('sqlserver', deBase('sqlserver', script('NOT NULL')).c)).toHaveLength(1);
  expect(aconsejar('sqlserver', deBase('sqlserver', script('NULL')).c)).toEqual([]);
});

test('dinero aproximado, fechas sin zona y tablas sueltas', () => {
  const { c } = deBase(
    'postgresql',
    `${LISTAS} CREATE TABLE venta (id integer PRIMARY KEY, precio_total double precision,
      "costoUnitario" real, totalmente real, peso real, hecha timestamp(3));`,
  );
  const consejos = aconsejar('postgresql', c);
  expect(mensajes(consejos)).toEqual([
    'dinero-aproximado: venta.precio_total es double precision.',
    'dinero-aproximado: venta.costoUnitario es real.',
    'fecha-sin-zona: venta.hecha es timestamp.',
    'tabla-suelta: venta no se relaciona con ninguna otra.',
  ]);
  const script = generarScript('postgresql', consejos.filter((x) => x.arreglo).reduce(arreglar, c));
  expect(script).toMatch(/precio_total numeric\(12, 2\)/);
  expect(script).toMatch(/hecha timestamptz\(3\)/);
});

test('el arreglo del dinero sirve en cada motor que tiene decimales exactos', () => {
  for (const [motor, tipo] of [
    ['mysql', 'DOUBLE'],
    ['mariadb', 'FLOAT'],
    ['sqlserver', 'float'],
    ['oracle', 'BINARY_DOUBLE'],
  ] as const) {
    const { c } = deBase(motor, `CREATE TABLE v (id INT NOT NULL PRIMARY KEY, precio ${tipo});`);
    const [x, ...otros] = aconsejar(motor, c);
    expect(otros).toEqual([]);
    expect(generarScript(motor, arreglar(c, x)), motor).toMatch(
      /precio.*(DECIMAL|NUMBER)\s*\(12,\s?2\)/i,
    );
  }
});

describe('callar', () => {
  const { c } = deBase(
    'postgresql',
    `${LISTAS} CREATE TABLE a (id integer PRIMARY KEY, x timestamp, y timestamp);`,
  );
  const vivos = (d: ContenidoDiagrama) =>
    aconsejar('postgresql', d).filter((x) => !estaCallado(d, x)).length;

  test('uno, todos los de su regla, y volver a mostrarlos', () => {
    const [primero] = aconsejar('postgresql', c);
    if (!primero) throw new Error('sin consejos');
    expect(vivos(c)).toBe(3);
    const uno = callar(c, [primero.clave]);
    expect(vivos(uno)).toBe(2);
    const todos = callar(uno, [claveDeRegla(primero.regla)]);
    expect(vivos(todos)).toBe(1);
    expect(contenidoDiagrama.parse(todos)).toEqual(todos);
    expect(dejarDeCallar(todos)).toEqual(c);
  });

  test('olvida lo que ya no está en el diagrama', () => {
    const viejo = callar({ ...c, callados: ['fecha-sin-zona:ya-no-esta'] }, [
      claveDeRegla('tabla-suelta'),
    ]);
    expect(viejo.callados).toEqual(['tabla-suelta:*']);
  });
});

test('las plantillas no dan consejos', () => {
  for (const { id } of MOTORES) {
    for (const [nombre, c] of plantillasDe(id)) {
      expect(mensajes(aconsejar(id, c)), `${id} ${nombre}`).toEqual([]);
    }
  }
  expect(REGLAS).toHaveLength(7);
});
