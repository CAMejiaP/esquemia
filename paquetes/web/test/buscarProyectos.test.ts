import type { Motor, ResumenProyecto } from '@esquemia/nucleo';
import { expect, test } from 'vitest';
import { buscarProyectos, type Filtros, motoresDe } from '../src/paginas/buscarProyectos.ts';

const proyecto = (
  id: number,
  nombre: string,
  diagramas: [string, Motor][],
  resto: Partial<ResumenProyecto> = {},
): ResumenProyecto => ({
  id,
  nombre,
  descripcion: '',
  mcp: true,
  fechaModificacion: '2026-01-01T00:00:00.000Z',
  rol: 'dueno',
  dueno: 'Ana',
  miembros: 0,
  diagramas: diagramas.map(([n, motor], i) => ({ id: id * 10 + i, nombre: n, motor })),
  bases: [],
  propuestas: { abiertas: 0, teTocan: 0 },
  ...resto,
});

const TODOS = [
  proyecto(1, 'Escuela', [
    ['Pagos', 'mongodb'],
    ['Notas', 'mysql'],
  ]),
  proyecto(2, 'Clínica', [], { bases: [{ nombre: 'pagos_2025', motor: 'oracle' }] }),
  proyecto(3, 'Pagos', [['Ventas', 'sqlite']], { rol: 'lector', dueno: 'Beto' }),
];
const buscar = (f: Partial<Filtros>) =>
  buscarProyectos(TODOS, { texto: '', motor: null, de: 'todos', orden: 'recientes', ...f });
const ids = (f: Partial<Filtros>) => buscar(f).map((h) => h.proyecto.id);

test('busca sin distinguir acentos, primero por nombre, y dice qué encontró adentro', () => {
  expect(ids({})).toEqual([1, 2, 3]);
  expect(ids({ texto: ' clinica ' })).toEqual([2]);
  expect(buscar({ texto: 'PAGOS' })).toEqual([
    { proyecto: TODOS[2] },
    { proyecto: TODOS[0], por: { diagrama: { id: 10, nombre: 'Pagos', motor: 'mongodb' } } },
    { proyecto: TODOS[1], por: { base: 'pagos_2025' } },
  ]);
  expect(ids({ texto: 'nada' })).toEqual([]);
});

test('filtra por motor, contando las bases, y por de quién es', () => {
  expect(ids({ motor: 'oracle' })).toEqual([2]);
  expect(ids({ de: 'mios' })).toEqual([1, 2]);
  expect(ids({ de: 'compartidos' })).toEqual([3]);
  expect(ids({ orden: 'nombre' })).toEqual([2, 1, 3]);
  expect(TODOS.map((p) => p.id)).toEqual([1, 2, 3]);
});

test('los motores salen una vez y siempre en el mismo orden', () => {
  expect(motoresDe(TODOS[0] as ResumenProyecto)).toEqual(['mysql', 'mongodb']);
});
