import {
  type ContenidoDiagrama,
  cajaTabla,
  contiene,
  crearArea,
  crearNota,
  crearTabla,
  diagramaVacio,
  moverNodos,
  PLANTILLAS,
  relacionarTablas,
  seTocan,
} from '@esquemia/nucleo';
import { expect, test } from 'vitest';
import { colocarNuevas, ordenar } from '../src/editor/ordenar.ts';

const elementos = (c: ContenidoDiagrama) => [
  ...c.tablas.map((t) => ({ id: t.id, ...cajaTabla(t) })),
  ...(c.notas ?? []),
];
/** En qué área está cada elemento. */
const miembros = (c: ContenidoDiagrama) =>
  Object.fromEntries(
    elementos(c).map((e) => [e.id, c.areas?.find((a) => contiene(a, e))?.id ?? null]),
  );

function comprobar(antes: ContenidoDiagrama) {
  const c = ordenar(antes);
  const todo = elementos(c);
  todo.forEach((a, i) => {
    for (const b of todo.slice(i + 1)) expect(seTocan(a, b)).toBe(false);
  });
  const areas = c.areas ?? [];
  areas.forEach((a, i) => {
    for (const b of areas.slice(i + 1)) expect(seTocan(a, b)).toBe(false);
    for (const e of todo) expect(seTocan(a, e)).toBe(contiene(a, e));
  });
  expect(miembros(c)).toEqual(miembros(antes));
  return c;
}

test.each(PLANTILLAS.map((p) => [p.nombre, p.crear()] as const))('ordena %s', (_, c) => {
  comprobar(c);
});

test('ordena diagramas al azar sin encimar nada', () => {
  let semilla = 7;
  const azar = (n: number) => {
    semilla = (semilla * 48271) % 2147483647;
    return semilla % n;
  };
  for (let vuelta = 0; vuelta < 30; vuelta++) {
    let c = diagramaVacio();
    const cuantas = 1 + azar(25);
    for (let i = 0; i < cuantas; i++) c = crearTabla(c, azar(3000), azar(2000), `t${i}`);
    for (let i = 0; i < azar(30); i++) {
      c = relacionarTablas(c, 'uno-muchos', `t${azar(cuantas)}`, `t${azar(cuantas)}`);
    }
    for (let i = 0; i < azar(4); i++) c = crearNota(c, azar(3000), azar(2000), `n${i}`);
    for (let i = 0; i < azar(4); i++) {
      c = crearArea(c, { x: i * 1000, y: 0, ancho: 900, alto: 1200 }, `a${i}`);
    }
    comprobar(c);
  }
});

test('un diagrama vacío queda igual, y las tablas encimadas se separan', () => {
  expect(ordenar(diagramaVacio())).toEqual(diagramaVacio());
  const c = crearTabla(crearTabla(diagramaVacio(), 0, 0, 'a'), 0, 0, 'b');
  comprobar(moverNodos(c, { a: { x: 5, y: 5 } }));
});

test('las tablas importadas no tapan ni mueven lo que ya había', () => {
  let c = crearArea(crearTabla(diagramaVacio(), 40, 50, 'a'), {
    x: 0,
    y: 0,
    ancho: 500,
    alto: 400,
  });
  for (const id of ['b', 'c', 'd']) c = crearTabla(c, 0, 0, id);
  c = relacionarTablas(relacionarTablas(c, 'uno-muchos', 'a', 'b'), 'uno-muchos', 'b', 'c');
  const final = colocarNuevas(c, ['b', 'c', 'd']);
  expect(final.tablas[0]).toEqual(c.tablas[0]);
  expect(final.areas).toEqual(c.areas);
  const cajas = [...final.tablas.slice(1).map(cajaTabla), ...(final.areas ?? [])];
  cajas.forEach((a, i) => {
    for (const b of cajas.slice(i + 1)) expect(seTocan(a, b)).toBe(false);
  });
});
