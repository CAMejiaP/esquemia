import { expect, test } from 'vitest';
import {
  agregarCampo,
  cambiarCampo,
  cambiarTabla,
  crearTabla,
  diagramaVacio,
  type MotorSql,
  terminarNombre,
} from '../src/index.ts';
import { conOtrosNombres } from '../src/renombrar.ts';

test.each<[MotorSql, string, string]>([
  [
    'mysql',
    '`n` > 0 AND N <> \'n\' AND t <> "n" -- n',
    '`mi n` > 0 AND `mi n` <> \'n\' AND t <> "n" -- n',
  ],
  ['mysql', "x = 'it\\'s n' OR n = 1", "x = 'it\\'s n' OR `mi n` = 1"],
  [
    'postgresql',
    'n > 0 AND N > 1 AND "N" > 2 AND "n" > 3',
    '"mi n" > 0 AND "mi n" > 1 AND "N" > 2 AND "mi n" > 3',
  ],
  ['postgresql', "x::n <> 'n' AND n(x) IS NULL", "x::n <> 'n' AND n(x) IS NULL"],
  ['sqlite', 'NEW.n || [n] || "n" || `n` || nn', 'NEW."mi n" || "mi n" || "mi n" || "mi n" || nn'],
  ['sqlserver', "[N] > 0 AND x <> N'n'", "[mi n] > 0 AND x <> N'n'"],
  ['oracle', 'n > 0 /* n */', '"mi n" > 0 /* n */'],
])('cambia un nombre en una expresión de %s: %s', (motor, antes, despues) => {
  expect(conOtrosNombres(motor, antes, [['n', 'mi n']])).toBe(despues);
});

test('las condiciones y los índices siguen al campo que cambia de nombre', () => {
  let c = crearTabla(diagramaVacio('postgresql'), 0, 0, 't');
  c = agregarCampo(c, 't', { nombre: 'precio', tipo: 'integer' });
  const id = c.tablas[0]?.campos.at(-1)?.id ?? '';
  c = cambiarTabla(c, 't', {
    restricciones: [{ id: 'r', nombre: 'positivo', expresion: 'precio >= 0' }],
    indices: [
      {
        id: 'i',
        nombre: 'ix',
        campos: [id],
        unico: false,
        postgres: { metodo: 'btree', donde: "precio > 1 AND 'precio' <> ''" },
      },
    ],
  });
  const [t] = cambiarCampo(c, 't', id, { nombre: 'costo' }).tablas;
  expect(t?.restricciones[0]).toMatchObject({ nombre: 'positivo', expresion: 'costo >= 0' });
  expect(t?.indices[0]?.postgres?.donde).toBe("costo > 1 AND 'precio' <> ''");
});

test('al escribir el nombre letra por letra, las condiciones cambian una sola vez', () => {
  let c = crearTabla(diagramaVacio('mysql'), 0, 0, 't');
  c = agregarCampo(c, 't', { nombre: 'a' });
  c = agregarCampo(c, 't', { nombre: 'ab' });
  const id = c.tablas[0]?.campos.at(-1)?.id ?? '';
  c = cambiarTabla(c, 't', { restricciones: [{ id: 'r', nombre: '', expresion: 'ab > a' }] });
  const expresion = () => c.tablas[0]?.restricciones[0]?.expresion;
  for (const nombre of ['a', '', 'c', 'cd']) {
    c = cambiarCampo(c, 't', id, { nombre }, { escribiendo: true });
    expect(expresion()).toBe('ab > a');
  }
  c = terminarNombre(c, 't', id, 'ab');
  expect(expresion()).toBe('`cd` > a');
  // Con dos campos del mismo nombre no se puede saber cuál es.
  c = cambiarCampo(c, 't', id, { nombre: 'a' });
  expect(expresion()).toBe('`cd` > a');
});
