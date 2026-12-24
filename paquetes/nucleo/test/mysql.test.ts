import { createConnection } from 'mysql2/promise';
import { describe, expect, test } from 'vitest';
import {
  type ContenidoDiagrama,
  cajaTabla,
  cambiarTabla,
  contenidoDiagrama,
  contiene,
  generarMysql,
  PLANTILLAS,
  relacionarTablas,
  revisarMysql,
  seTocan,
} from '../src/index.ts';
import { conCampo, conTablas, INVALIDOS, VALIDOS } from './casos-mysql.ts';

const errores = (c: ContenidoDiagrama) => revisarMysql(c).filter((p) => p.nivel === 'error');

test('genera las tablas y al final las claves foráneas', () => {
  const c = relacionarTablas(conTablas('rol', 'usuario'), 'uno-muchos', 't0', 't1');
  expect(generarMysql(c)).toBe(`CREATE TABLE \`rol\` (
  \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE \`usuario\` (
  \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  \`rol_id\` INT UNSIGNED NOT NULL,
  PRIMARY KEY (\`id\`),
  KEY \`ix_usuario_rol_id\` (\`rol_id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

ALTER TABLE \`usuario\`
  ADD CONSTRAINT \`fk_usuario_rol\` FOREIGN KEY (\`rol_id\`)
  REFERENCES \`rol\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE;
`);
});

test.each(Object.entries(VALIDOS))('sin errores: %s', (_, c) => {
  expect(errores(c)).toEqual([]);
  expect(contenidoDiagrama.safeParse(c).success).toBe(true);
});

test.each(Object.entries(INVALIDOS))('con errores: %s', (_, c) => {
  const antes = errores(c);
  expect(antes.length).toBeGreaterThan(0);
  // Cada arreglo propuesto quita su problema sin crear otros.
  for (const p of antes) {
    if (p.arreglo) expect(errores(p.arreglo.aplicar(c)).length).toBeLessThan(antes.length);
  }
});

test('avisa de lo que solo falla en Windows, y de los nombres que MySQL cambiaría', () => {
  const c = cambiarTabla(conTablas('a', 'b'), 't1', { nombre: 'A' });
  expect(errores(c)).toMatchObject([{ tabla: 't1' }]);
  expect(errores(conTablas('a😀'))).toHaveLength(1);
});

test('una condición no puede cerrar la tabla ni comentar el resto', () => {
  for (const expresion of [
    '1); DROP TABLE a; --',
    '1 # 2',
    '1 /* 2',
    "x = 'a",
    '1 \\! ls',
    '1 >\n delimiter 2',
  ]) {
    const c = conCampo({ tipo: 'INT' });
    const con = cambiarTabla(c, 't0', { restricciones: [{ id: 'r', nombre: '', expresion }] });
    expect(errores(con)).toHaveLength(1);
  }
});

// Direcciones separadas por comas, por ejemplo mysql://root@localhost:3306.
const direcciones = process.env.MYSQL_URLS?.split(',') ?? [];

const plantillas = PLANTILLAS.filter((p) => p.motor === 'mysql').map(
  (p) => [p.nombre, p.crear()] as const,
);

test.each(plantillas)('la plantilla %s no tiene problemas ni tablas encimadas', (_, c) => {
  expect(revisarMysql(c)).toEqual([]);
  expect(contenidoDiagrama.safeParse(c).success).toBe(true);
  for (const a of c.tablas) {
    const encimadas = c.tablas.filter((b) => a !== b && seTocan(cajaTabla(a), cajaTabla(b)));
    expect(encimadas, a.nombre).toEqual([]);
    expect(c.areas?.filter((z) => contiene(z, cajaTabla(a))).length, a.nombre).toBe(1);
  }
});

describe.each(direcciones)('en MySQL, %s', (direccion: string) => {
  async function ejecutar(c: ContenidoDiagrama) {
    const conexion = await createConnection({ uri: direccion, multipleStatements: true });
    const base = `esquemia_${crypto.randomUUID().replaceAll('-', '')}`;
    try {
      await conexion.query(`CREATE DATABASE ${base}; USE ${base}`);
      await conexion.query(generarMysql(c));
      const [filas] = await conexion.query('SHOW FULL TABLES');
      return (filas as unknown[]).length;
    } finally {
      await conexion.query(`DROP DATABASE IF EXISTS ${base}`);
      if (c.base?.crear) {
        await conexion.query('DROP DATABASE IF EXISTS ??', [c.base.nombre]).catch(() => {});
      }
      await conexion.end();
    }
  }
  test.each([...Object.entries(VALIDOS), ...plantillas])('crea: %s', async (_, c) => {
    expect(await ejecutar(c)).toBe(c.tablas.length);
  });
  test.each(Object.entries(INVALIDOS))('rechaza: %s', async (_, c) => {
    await expect(ejecutar(c)).rejects.toThrow();
  });
});
