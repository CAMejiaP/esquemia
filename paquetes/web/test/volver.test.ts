import { expect, test } from 'vitest';
import { destinoDe } from '../src/volver.ts';

test.each([
  ['/proyectos/12', 'proyectos'],
  ['/diagramas/3', 'diagramas'],
  ['/propuestas/7?ver=script', 'propuestas'],
])('%s se abre después de entrar', (ruta, destino) => {
  expect(destinoDe(ruta)).toBe(destino);
});

test.each([
  null,
  '',
  '/',
  '/perfil',
  '/proyectos/',
  '/proyectos/12/',
  '/proyectos/1e3',
  '//otra.com/proyectos/1',
  'https://otra.com/proyectos/1',
  '/proyectos/1?ver=//otra.com',
  '/proyectos/1\n',
  'javascript:/proyectos/1',
  '/proyectos/../administracion',
])('%j no es a donde volver', (ruta) => {
  expect(destinoDe(ruta)).toBeNull();
});
