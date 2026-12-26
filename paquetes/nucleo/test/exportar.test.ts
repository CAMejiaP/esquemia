import { Parser } from '@dbml/core';
import { describe, expect, test } from 'vitest';
import {
  type Campo,
  type ContenidoDiagrama,
  diagramaMermaid,
  diagramaVacio,
  escribirArchivo,
  exportarDbml,
  importarSql,
  leerArchivo,
  MOTORES,
  type Motor,
  normalizar,
  nuevoCampo,
  type Relacion,
  type Tabla,
} from '../src/index.ts';
import { plantillasDe } from './plantillas-prueba.ts';

/** Lo lee la misma biblioteca que usa dbdiagram.io. */
function leerDbml(texto: string) {
  try {
    const [esquema] = new Parser().parse(texto, 'dbmlv2').schemas;
    if (!esquema) throw new Error('vacío');
    return esquema;
  } catch (e) {
    throw new Error(`${JSON.stringify((e as { diags?: unknown }).diags ?? String(e))}\n${texto}`);
  }
}

const tabla = (id: string, nombre: string, campos: Campo[], datos: Partial<Tabla> = {}): Tabla => ({
  id,
  nombre,
  x: 0,
  y: 0,
  color: 'verde',
  comentario: '',
  campos,
  indices: [],
  restricciones: [],
  ...datos,
});
const relacion = (id: string, origen: string, destino: string, pares: string[]): Relacion => ({
  id,
  origen,
  destino,
  pares: pares.map((p) => {
    const [a = '', b = ''] = p.split('>');
    return { origen: a, destino: b };
  }),
  alBorrar: 'SET NULL',
  alActualizar: 'CASCADE',
});

describe.each(MOTORES.map((m) => m.id))('las plantillas de %s', (motor) => {
  test.each(plantillasDe(motor))('%s', (nombre, c) => {
    const leido = leerDbml(exportarDbml(motor, c, nombre));
    expect(leido.tables.map((t) => t.name)).toEqual(c.tablas.map((t) => t.nombre));
    expect(leido.tables.map((t) => t.fields.length)).toEqual(c.tablas.map((t) => t.campos.length));
    expect(leido.refs).toHaveLength(c.relaciones.length);

    expect(leerArchivo(escribirArchivo({ nombre, motor, contenido: c }))).toEqual({
      nombre,
      motor,
      contenido: c,
    });
  });
});

test('DBML conserva claves, listas cerradas, valores por defecto, índices y comprobaciones', () => {
  const c: ContenidoDiagrama = {
    tablas: [
      tabla(
        't',
        'linea',
        [
          nuevoCampo({ id: 'a', nombre: 'pedido', pk: true, nulo: false }),
          nuevoCampo({ id: 'b', nombre: 'numero', pk: true, nulo: false, sinSigno: true }),
          nuevoCampo({
            id: 'e',
            nombre: 'estado',
            tipo: 'ENUM',
            valores: ['en camino', 'listo'],
            porDefecto: 'listo',
            nulo: false,
          }),
          nuevoCampo({
            id: 'p',
            nombre: 'precio',
            tipo: 'DECIMAL',
            parametros: '10,2',
            porDefecto: '0',
          }),
          nuevoCampo({
            id: 'm',
            nombre: 'cambio',
            tipo: 'DATETIME',
            porDefecto: 'CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
            comentario: "Cuándo 'cambió'\npor última vez",
          }),
          nuevoCampo({
            id: 'n',
            nombre: 'nota',
            tipo: 'VARCHAR',
            parametros: '20',
            porDefecto: "O'Hara \\",
          }),
        ],
        {
          indices: [{ id: 'i', nombre: 'uq_estado', campos: ['e', 'p'], unico: true }],
          restricciones: [{ id: 'r', nombre: 'ck', expresion: '`precio` >= 0' }],
        },
      ),
      tabla('h', 'envio', [
        nuevoCampo({ id: 'x', nombre: 'pedido' }),
        nuevoCampo({ id: 'y', nombre: 'numero', sinSigno: true }),
      ]),
    ],
    relaciones: [relacion('r1', 'h', 't', ['x>a', 'y>b'])],
  };
  const texto = exportarDbml('mysql', c, 'Ventas');
  const leido = leerDbml(texto);
  const [linea] = leido.tables;
  const campo = (nombre: string) => linea?.fields.find((f) => f.name === nombre);
  expect(leido.enums.map((e) => e.values.map((v) => v.name))).toEqual([['en camino', 'listo']]);
  expect(campo('estado')).toMatchObject({ not_null: true, dbdefault: { value: 'listo' } });
  expect(campo('precio')).toMatchObject({ type: { type_name: 'DECIMAL(10,2)' } });
  expect(campo('cambio')).toMatchObject({
    dbdefault: { type: 'expression', value: 'CURRENT_TIMESTAMP' },
    note: "Cuándo 'cambió'\npor última vez\nON UPDATE CURRENT_TIMESTAMP",
  });
  expect(campo('nota')?.dbdefault).toMatchObject({ type: 'string', value: "O'Hara \\" });
  expect(linea?.indexes.map((i) => [!!i.pk, !!i.unique, i.columns.length])).toEqual([
    [true, false, 2],
    [false, true, 2],
  ]);
  expect(linea?.checks.map((x) => x.expression)).toEqual(['precio >= 0']);
  expect(texto).toContain(
    'Ref: envio.(pedido, numero) > linea.(pedido, numero) [delete: set null, update: cascade]',
  );
});

test('los tipos propios y la herencia de PostgreSQL llegan a DBML, Mermaid y JSON', () => {
  const leido = importarSql(
    'postgresql',
    `CREATE TYPE estado AS ENUM ('activo', 'baja');
     CREATE TYPE direccion AS (calle text, numero integer);
     CREATE DOMAIN correo AS text CHECK (VALUE LIKE '%@%');
     CREATE TABLE persona (id integer PRIMARY KEY, estado estado, antes estado[], casa direccion);
     CREATE TABLE empleado (id integer PRIMARY KEY, correo correo) INHERITS (persona);`,
    diagramaVacio('postgresql'),
  );
  const c = normalizar(leido.contenido);
  const texto = exportarDbml('postgresql', c, 'Personas');
  const dbml = leerDbml(texto);
  // Una sola vez, aunque lo usen cuatro campos.
  expect(dbml.enums.map((e) => [e.name, e.values.map((v) => v.name)])).toEqual([
    ['estado', ['activo', 'baja']],
  ]);
  const tipos = (nombre: string) =>
    dbml.tables.find((t) => t.name === nombre)?.fields.map((f) => `${f.name} ${f.type.type_name}`);
  expect(tipos('persona')).toEqual([
    'id integer',
    'estado estado',
    'antes estado[]',
    'casa direccion',
  ]);
  expect(tipos('empleado')).toEqual([...(tipos('persona') ?? []), 'correo correo']);
  expect(texto).toContain('calle: text');
  expect(texto).toContain('VALUE LIKE');
  expect(texto).toContain('Hereda de persona');
  expect(diagramaMermaid(c)).toMatch(/t\d \|o\.\.\|\| t\d : "Hereda de"/);
  const datos = { nombre: 'Personas', motor: 'postgresql' as const, contenido: c };
  expect(leerArchivo(escribirArchivo(datos))).toEqual(datos);
});

test('DBML se puede abrir aunque el diagrama esté a medias o lleve nombres raros', () => {
  const raro = "a\"b\\c\n]} // 'x' `y`";
  const c: ContenidoDiagrama = {
    motor: 'postgresql',
    descripcion: raro,
    tablas: [
      tabla(
        '1',
        raro,
        [
          nuevoCampo({ id: 'a', nombre: raro, tipo: 'text', comentario: raro, porDefecto: raro }),
          nuevoCampo({ id: 'b', nombre: raro, tipo: 'enum', valores: ['', 'x'] }),
          nuevoCampo({ id: 'c', nombre: '', tipo: 'enum', valores: [] }),
          nuevoCampo({ id: 'd', nombre: '', tipo: 'inventado', parametros: raro.slice(0, 20) }),
          nuevoCampo({
            id: 'l',
            nombre: 'l',
            tipo: 'enum',
            valores: ['x', 'x', raro],
            postgres: { lista: true, actualizar: true },
          }),
          nuevoCampo({ id: 'f', nombre: 'f', tipo: 'text', porDefecto: "(concat('`', E'\\n'))" }),
          nuevoCampo({ id: 'g', nombre: 'g', tipo: 'text', porDefecto: '' }),
        ],
        {
          comentario: raro,
          indices: [
            {
              id: 'i',
              nombre: raro,
              campos: ['a'],
              unico: true,
              postgres: { metodo: 'btree', donde: raro },
            },
            { id: 'j', nombre: '', campos: [], unico: false },
          ],
          restricciones: [
            { id: 'r', nombre: raro, expresion: raro },
            { id: 's', nombre: '', expresion: '``' },
          ],
        },
      ),
      tabla('2', raro, [nuevoCampo({ id: 'e', nombre: 'e', tipo: 'text' })]),
      tabla('3', 'vacia', []),
    ],
    relaciones: [relacion('x', '2', '1', ['e>a']), relacion('y', '1', '2', ['a>e'])],
    areas: [{ id: 'z', nombre: raro, x: -50, y: -50, ancho: 900, alto: 900, color: 'rosa' }],
    notas: [
      { id: 'n', texto: raro, x: 0, y: 0, ancho: 10, alto: 10, color: 'gris' },
      { id: 'o', texto: raro, x: 0, y: 0, ancho: 10, alto: 10, color: 'gris' },
    ],
  };
  const leido = leerDbml(exportarDbml('postgresql', c, raro));
  expect(leido.tables).toHaveLength(2);
  expect(leido.tables[0]?.note).toBe(raro);
  expect(leido.refs).toHaveLength(1);
});

describe('un archivo que no sirve se rechaza', () => {
  const [[, contenido] = []] = plantillasDe('mysql').slice(1);
  const archivo = (cambios: object, motor: Motor = 'mysql') =>
    JSON.stringify({ esquemia: 1, nombre: 'x', motor, contenido, ...cambios });
  test('el de antes de los cambios sí se abre', () => {
    expect(leerArchivo(archivo({}))).toHaveProperty('contenido');
  });
  test.each([
    ['no es JSON', '{'],
    ['nulo', 'null'],
    ['una lista', '[]'],
    ['otro JSON', '{"tables":[]}'],
  ])('%s', (_, texto) => {
    expect(leerArchivo(texto)).toEqual({ error: 'Ese archivo no es un diagrama de Esquemia.' });
  });
  test.each([
    ['de un formato más nuevo', archivo({ esquemia: 2 })],
    ['de un motor que no existe', archivo({ motor: 'db2' })],
    ['con otro motor', archivo({}, 'postgresql')],
    ['de MySQL que dice ser de MongoDB', archivo({}, 'mongodb')],
    ['con algo que esta versión no conoce', archivo({ contenido: { ...contenido, dominios: [] } })],
    ['con referencias rotas', archivo({ contenido: { ...contenido, tablas: [] } })],
    ['sin contenido', archivo({ contenido: undefined })],
  ])('%s', (_, texto) => {
    expect(leerArchivo(texto)).toHaveProperty('error', expect.stringContaining('más nueva'));
  });
});
