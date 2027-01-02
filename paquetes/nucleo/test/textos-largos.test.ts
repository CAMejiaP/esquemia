import { expect, test } from 'vitest';
import { expresionCanonica } from '../src/cambios/expresion.ts';
import { type ContenidoDiagrama, cambiosEntre, crearTabla, diagramaVacio } from '../src/index.ts';

const vista = (sql: string): ContenidoDiagrama => ({
  ...crearTabla(diagramaVacio(), 0, 0, 't'),
  objetos: [{ id: 'o', clase: 'vista', nombre: 'v', sql, x: 0, y: 0 }],
});

test('comparar expresiones muy anidadas termina pronto', () => {
  const textos = [
    `a${' between 1 and 2'.repeat(2000)}`,
    `${'convert(a,'.repeat(2000)}x${',b)'.repeat(2000)}`,
    '('.repeat(50_000),
    `${'('.repeat(50_000)}a${')'.repeat(50_000)}`,
    `${'not ('.repeat(5000)}a or b${')'.repeat(5000)}`,
  ];
  const antes = performance.now();
  for (const texto of textos) {
    expect(expresionCanonica(texto)).toBe(expresionCanonica(texto));
  }
  expect(performance.now() - antes).toBeLessThan(5000);
});

test('comparar objetos con miles de paréntesis termina pronto', () => {
  const antes = performance.now();
  for (const motor of ['mysql', 'postgresql', 'oracle', 'sqlserver', 'sqlite'] as const) {
    for (const trozo of ['(', '= any((array[', '::a(']) {
      const sql = `CREATE VIEW v AS SELECT ${trozo.repeat(60_000 / trozo.length)}`;
      cambiosEntre(motor, vista(sql), vista(`${sql}z`));
    }
  }
  expect(performance.now() - antes).toBeLessThan(10_000);
});

test('lo que se escribe normal se sigue comparando igual', () => {
  expect(expresionCanonica('((a > 3) and (b < 2))')).toBe(expresionCanonica('a > 3 AND b < 2'));
  expect(expresionCanonica('a between 1 and 2')).not.toBe(expresionCanonica('a between 1 and 3'));
});
