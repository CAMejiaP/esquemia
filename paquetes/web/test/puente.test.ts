import { expect, test } from 'vitest';
import { deDireccion, enDireccion, escribirLlevados, leerLlevados } from '../src/puente.ts';

const fecha = '2026-12-31T08:30:00.123Z';

test('los llevados van y vuelven en una cookie, y lo raro se ignora', () => {
  const llevados = [
    { id: 3, fecha, cuenta: 41 },
    { id: 12, fecha, cuenta: null },
  ];
  expect(escribirLlevados(llevados)).toMatch(/^[\w:./-]+$/);
  expect(leerLlevados(escribirLlevados(llevados))).toEqual(llevados);
  expect(leerLlevados('')).toEqual([]);
  expect(leerLlevados('x_y_z/<b>_1_2')).toEqual([]);
  const muchos = Array.from({ length: 1000 }, (_, id) => ({ id, fecha, cuenta: id }));
  const texto = escribirLlevados(muchos);
  expect(texto.length).toBeLessThan(3600);
  expect(leerLlevados(texto)).toEqual(muchos.slice(0, leerLlevados(texto).length));
});

test('lo que va en la dirección vuelve igual, y otra cosa no se toma', () => {
  const pedido = { pase: '1-2', ids: [1, 2] };
  expect(deDireccion(enDireccion(pedido))).toEqual(pedido);
  for (const mala of ['', '#', '#%', '#hola', '#null', '#[]', '#{"pase":1}']) {
    expect(deDireccion(mala)).toBeNull();
  }
});
