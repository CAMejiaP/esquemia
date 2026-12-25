import { describe, expect, test } from 'vitest';
import {
  type ContenidoDiagrama,
  cajaTabla,
  cambiarBase,
  cambiarTabla,
  contenidoDiagrama,
  contiene,
  generarMysql,
  relacionarTablas,
  revisarMysql,
  seTocan,
  versionesMinimas,
} from '../src/index.ts';
import { conCampo, conTablas, INVALIDOS, VALIDOS } from './casos-mysql.ts';
import { plantillasDe } from './plantillas-prueba.ts';
import { alcanza, consultar, ejecutar, version } from './servidor-mysql.ts';

const errores = (c: ContenidoDiagrama) => revisarMysql(c).filter((p) => p.nivel === 'error');

test('genera las tablas y al final las claves foráneas', () => {
  const c = relacionarTablas(conTablas('rol', 'usuario'), 'uno-muchos', 't0', 't1');
  expect(generarMysql(c)).toBe(`CREATE TABLE \`rol\` (
  \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE \`usuario\` (
  \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  \`rol_id\` INT UNSIGNED NOT NULL,
  PRIMARY KEY (\`id\`),
  KEY \`ix_usuario_rol_id\` (\`rol_id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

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

test('dice qué versión necesita, solo si el diagrama usa algo que la pide', () => {
  const versiones = (c: ContenidoDiagrama) => versionesMinimas('mysql', c).map((v) => v.version);
  const c = conCampo({ nombre: 'token', tipo: 'CHAR', parametros: '36', porDefecto: '(UUID())' });
  expect(versiones(conTablas('a'))).toEqual([]);
  expect(versiones(conCampo({ tipo: 'INT', porDefecto: '1' }))).toEqual([]);
  expect(versionesMinimas('mysql', c)).toMatchObject([
    { version: '8.0.13', mensaje: expect.stringContaining('a.token') },
  ]);
  expect(versiones(cambiarBase(c, { intercalacion: 'utf8mb4_bin' }))).toEqual(['8.0.13']);
  expect(versiones(cambiarBase(conTablas('a'), { intercalacion: 'utf8mb4_0900_as_cs' }))).toEqual([
    '8.0',
  ]);
  expect(versiones(conCampo({ tipo: 'TIMESTAMP', nulo: false }))).toEqual(['8.0']);
  const dos = conCampo(
    { tipo: 'TIMESTAMP', nulo: false },
    conCampo({ nombre: 'y', tipo: 'TIMESTAMP', nulo: false }),
  );
  expect(versionesMinimas('mysql', dos)).toEqual([
    { version: '8.0', mensaje: expect.stringContaining('solo el primer TIMESTAMP') },
  ]);
  const restricciones = [{ id: 'r', nombre: '', expresion: 'id > 0' }];
  expect(versiones(cambiarTabla(conTablas('a'), 't0', { restricciones }))).toEqual(['8.0.16']);
});

/** Lo que las versiones anteriores a la indicada aceptan, aunque sea un error en las demás. */
const RECHAZADO_DESDE: Record<string, string> = {
  'relación a media clave': '8.4',
  'condición sobre una clave en cascada': '8.0.16',
  'restricciones con el mismo nombre': '8.0.16',
  'condición con un campo que no existe': '8.0.16',
  'condición sobre un autoincremento': '8.0.16',
  'condición con la fecha de hoy': '8.0.16',
  'condición con una función variable': '8.0.16',
};

// Direcciones separadas por comas, por ejemplo mysql://root@localhost:3306.
const direcciones = process.env.MYSQL_URLS?.split(',') ?? [];

const plantillas = plantillasDe('mysql');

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
  test.each([...Object.entries(VALIDOS), ...plantillas])('crea: %s', async (_, c) => {
    const actual = await version(direccion);
    const falta = versionesMinimas('mysql', c).some(
      (v) => !v.enSilencio && !alcanza(actual, v.version),
    );
    if (falta) await expect(ejecutar(direccion, c)).rejects.toThrow();
    else expect(await ejecutar(direccion, c)).toBe(c.tablas.length);
  });
  test.each(Object.entries(INVALIDOS))('rechaza: %s', async (caso, c) => {
    if (!alcanza(await version(direccion), RECHAZADO_DESDE[caso] ?? '0')) return;
    await expect(ejecutar(direccion, c)).rejects.toThrow();
  });
  test('un TIMESTAMP que acepta NULL se queda así', async () => {
    const c = conCampo({ tipo: 'TIMESTAMP' });
    const [fila] = await consultar(direccion, c, "SHOW COLUMNS FROM a LIKE 'x'");
    expect(fila).toMatchObject({ Null: 'YES', Default: null, Extra: '' });
  });
});
