import { expect, test } from 'vitest';
import { unaSentenciaSqlite } from '../src/cambios/crudos.ts';
import {
  type ContenidoDiagrama,
  cambiarCampo,
  diagramaVacio,
  type FotoBase,
  fotoDe,
  generarCambios,
  traerTodo,
} from '../src/index.ts';

test.each([
  ['CREATE INDEX a ON t (b)', true],
  ["CREATE UNIQUE INDEX a ON t (b) WHERE c <> ';'", true],
  ['CREATE INDEX a ON t (b); DROP TABLE t', false],
  ['DROP TABLE t', false],
  ['CREATE TRIGGER a AFTER INSERT ON t BEGIN SELECT 1; SELECT 2; END', true],
  [
    "CREATE TRIGGER a AFTER INSERT ON t BEGIN -- it's; END\n UPDATE t SET b = CASE WHEN 1 THEN 2 END; END",
    true,
  ],
  ['CREATE TRIGGER a AFTER INSERT ON t WHEN CASE WHEN 1 THEN 1 END BEGIN SELECT 1; END;', true],
  ['CREATE TRIGGER a AFTER INSERT ON t BEGIN SELECT 1; END; DROP TABLE t', false],
  [
    'CREATE TRIGGER a AFTER INSERT ON t BEGIN SELECT 1; END; DROP TABLE t; CREATE TRIGGER b AFTER INSERT ON t BEGIN SELECT 1; END',
    false,
  ],
  ['CREATE TRIGGER a AFTER INSERT ON t; DROP TABLE t', false],
  ["CREATE INDEX a ON t (b) WHERE c = ' ; DROP TABLE t", false],
])('una sola sentencia: %s', (sql, bien) => {
  expect(unaSentenciaSqlite(sql)).toBe(bien);
});

const leer = (motor: 'mysql' | 'sqlite', script: string): [FotoBase, ContenidoDiagrama] => {
  const vacio = diagramaVacio(motor);
  const foto = fotoDe(motor, { script, base: 'b', esquema: '' }, 'prueba', vacio);
  return [foto, traerTodo(motor, foto, vacio).contenido];
};

test('lo que otra persona escondió en la lectura no llega al script', () => {
  const [foto, c] = leer('mysql', 'CREATE TABLE t (id INT PRIMARY KEY, nota INT NULL);');
  const t = c.tablas[0];
  const nota = t?.campos[1]?.id ?? '';
  const cambiado = cambiarCampo(c, t?.id ?? '', nota, { nulo: false });
  const mala = structuredClone(foto);
  mala.reales.tipos[nota] = 'INT; DROP TABLE t; --';
  mala.reales.detalles[nota] = '/* x */ INVISIBLE';
  const { script, advertencias } = generarCambios('mysql', mala, cambiado);
  expect(script).toContain('CHANGE COLUMN `nota` `nota` INT NOT NULL');
  expect(script).not.toContain('DROP TABLE');
  expect(script).not.toContain('INVISIBLE');
  expect(advertencias[0]?.mensaje).toContain('Vuelve a leerla');

  const { advertencias: sinNada } = generarCambios('mysql', foto, cambiado);
  expect(sinNada.map((a) => a.mensaje).join()).not.toContain('Vuelve a leerla');
});

test('tampoco lo que va con una tabla de SQLite que se vuelve a crear', () => {
  const [foto, c] = leer('sqlite', 'CREATE TABLE t (id INTEGER PRIMARY KEY, nota TEXT);');
  const t = c.tablas[0];
  if (!t) throw new Error('t');
  foto.reales.otros[t.id] = [
    'CREATE INDEX i ON t (nota); DELETE FROM t',
    'CREATE INDEX j ON t (nota)',
  ];
  const cambiado = cambiarCampo(c, t.id, t.campos[1]?.id ?? '', {
    nulo: false,
  });
  const { script } = generarCambios('sqlite', foto, cambiado);
  expect(script).toContain('CREATE INDEX j ON t (nota);');
  expect(script).not.toContain('DELETE FROM t');
});
