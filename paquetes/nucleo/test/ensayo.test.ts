import { describe, expect, test } from 'vitest';
import {
  agregarCampo,
  type ContenidoDiagrama,
  ensayar,
  esPorDatos,
  explicarEnsayo,
  fotoDe,
  generarCambios,
  generarScript,
  type Motor,
  ordenesMongo,
  partirScript,
} from '../src/index.ts';
import { fotoDePropuesta } from '../src/propuesta.ts';
import { cambiosDe } from './casos-cambios.ts';
import { CAMBIOS_MONGO } from './casos-cambios-mongo.ts';

test('explica con palabras los fallos de cada motor', () => {
  const casos = {
    '«abc» no se puede convertir a integer': [
      'invalid input syntax for type integer: "abc"',
      "Incorrect integer value: 'abc' for column 'x' at row 1",
      "Conversion failed when converting the nvarchar value 'abc' to data type integer.",
    ],
    '«b» ya no se admite': ['invalid input value for enum estado: "b"'],
    'Hay valores que no caben en el tipo nuevo': [
      'value too long for type character varying(3)',
      "Data too long for column 'x' at row 1",
      'ORA-01441: cannot decrease column length because some value is too big',
      'String or binary data would be truncated in table',
    ],
    'Un campo pasa a ser obligatorio, y hay filas sin valor': [
      'column "x" of relation "t" contains null values',
      'NOT NULL constraint failed: t.x',
      'Invalid use of NULL value',
      "Cannot insert the value NULL into column 'x'",
      'ORA-02296: cannot enable (X.) - null values found',
    ],
    'Hay valores repetidos en algo que ya no se puede repetir': [
      'could not create unique index "x"',
      'UNIQUE constraint failed: t.x',
      "Duplicate entry 'a' for key 't.x'",
      'E11000 duplicate key error collection: x',
      'ORA-02299: cannot validate (X) - duplicate keys found',
    ],
    'Hay filas que no cumplen una condición nueva': [
      'check constraint "x" of relation "t" is violated by some row',
      'CHECK constraint failed: x > 0',
      "Check constraint 'x' is violated.",
      'ORA-02293: cannot validate (X) - check constraint violated',
    ],
    'Hay filas que apuntan a otras que no existen': [
      'insert or update on table "a" violates foreign key constraint "x"',
      'Cannot add or update a child row: a foreign key constraint fails',
      'ORA-02298: cannot validate (X) - parent keys not found',
    ],
  };
  for (const [frase, mensajes] of Object.entries(casos)) {
    for (const x of mensajes) {
      expect(explicarEnsayo(x), x).toBe(frase);
      expect(esPorDatos(x), x).toBe(true);
    }
  }
  expect(explicarEnsayo('relation "x" already exists')).toBe('Ya hay algo con ese nombre');
  expect(esPorDatos('relation "x" already exists')).toBe(false);
  expect(explicarEnsayo('syntax error at or near "x"')).toBeNull();
});

describe('un script de cambios se parte sin perder nada', () => {
  const motores = ['mysql', 'mariadb', 'postgresql', 'sqlite', 'sqlserver', 'oracle'] as const;
  test.each(motores)('%s', (motor) => {
    for (const [nombre, [antes, despues]] of Object.entries(cambiosDe(motor))) {
      const foto = fotoDePropuesta({ motor, nombre: 'x' }, null, antes);
      const { script } = generarCambios(motor, foto, despues);
      const lineas = script.split('\n');
      for (const { sql, linea } of partirScript(motor, script)) {
        const primera = sql.split('\n')[0] ?? '';
        expect(lineas[linea - 1], `${nombre}: ${sql}`).toContain(primera);
      }
      const juntas = partirScript(motor, script)
        .map((x) => x.sql)
        .join('\n');
      const sinNada = (x: string) =>
        x
          .replace(/^\s*--.*$/gm, '')
          .replace(/^(GO|\/|SET (DEFINE|SQLBLANKLINES) .*)$/gm, '')
          .replace(/[\s;]/g, '');
      expect(sinNada(juntas), nombre).toBe(sinNada(script));
    }
  });
});

describe('las órdenes de un script de MongoDB', () => {
  test('salen de lo que escribe Esquemia, con su línea', () => {
    for (const [nombre, [antes, despues]] of Object.entries(CAMBIOS_MONGO)) {
      const motor: Motor = 'mongodb';
      const foto = fotoDePropuesta({ motor, nombre: 'x' }, null, antes);
      const { script } = generarCambios(motor, foto, despues);
      const lineas = script.split('\n');
      const ordenes = ordenesMongo(script);
      expect(ordenes.length, nombre).toBe(lineas.filter((x) => /^db\./.test(x)).length);
      for (const { orden, linea } of ordenes)
        expect(lineas[linea - 1], nombre).toContain(orden.orden);
    }
  });

  test('nada que no sea una orden con datos se entiende', () => {
    for (const x of [
      'db.getCollection("a").drop(process.exit());',
      'require("fs");',
      'db.getCollection("a").insertOne((() => ({}))());',
      'while (true) {}',
    ]) {
      expect(() => ordenesMongo(x), x).toThrow();
    }
  });
});

test('ensaya el mismo script que se ve, con las reglas para ordenar textos de la base', async () => {
  const conReglas = (
    intercalacion: 'utf8mb4_bin' | 'utf8mb4_0900_as_cs',
    c: ContenidoDiagrama,
  ) => ({
    ...c,
    base: { crear: true, nombre: 'x', intercalacion },
  });
  const vacio: ContenidoDiagrama = { tablas: [], relaciones: [], areas: [], notas: [] };
  const lectura = (script: string) => ({ script, base: 'tienda', esquema: '' });
  const inicial = 'CREATE TABLE cliente (id int PRIMARY KEY, n varchar(9)) COLLATE=utf8mb4_bin;';
  const leida = fotoDe('mysql', lectura(inicial), 'Tienda', vacio);
  const foto = { ...leida, contenido: conReglas('utf8mb4_bin', leida.contenido) };
  const cliente = foto.contenido.tablas[0]?.id ?? '';
  const nuevo = { id: 'nit', nombre: 'nit', tipo: 'VARCHAR', parametros: '9' };
  const despues = conReglas(
    'utf8mb4_0900_as_cs',
    agregarCampo(foto.contenido, cliente, nuevo as never),
  );
  const ejecutadas: string[] = [];
  const sinBase = { ...despues, base: { ...despues.base, crear: false } };
  const r = await ensayar(
    { motor: 'mysql', foto, despues },
    {
      ejecutar: async (x) => ejecutadas.push(String(x)),
      leer: async () =>
        lectura(
          ejecutadas.some((x) => x.includes('nit')) ? generarScript('mysql', sinBase) : inicial,
        ),
    },
  );
  expect(r.fallo).toBeUndefined();
  const suyas = partirScript('mysql', generarCambios('mysql', foto, despues).script);
  expect(suyas.some((x) => x.sql.includes('COLLATE utf8mb4_0900_as_cs'))).toBe(true);
  for (const { sql } of suyas) {
    if (!/^\s*USE\s/.test(sql.replace(/^--.*$/gm, ''))) expect(ejecutadas).toContain(sql);
  }
  expect(ejecutadas.join()).not.toMatch(/CREATE DATABASE|USE /);
  expect(r.deshacer).not.toContain('as_cs');
});
