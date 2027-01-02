import { expect, test } from 'vitest';
import { comprobadorDe } from '../src/pruebas/patron.ts';

const TEXTOS = [
  '',
  'a',
  'aa',
  'aaaa',
  'ab',
  'abc',
  'A',
  'AAA',
  '1',
  '0001',
  '12-34',
  'ana@x.com',
  'nombre-1',
  '08:00',
  '2026-01-03',
  'http://x.com/a',
  'ñandú',
  '😀',
  '😀😀',
  'a b',
  '\n',
  'a]',
  '^',
  '{2}',
  '-',
];
const PATRONES = [
  '',
  'a',
  '^a$',
  '^a+$',
  '^[a-z]+$',
  '^[^a-z]+$',
  '^\\d{4}$',
  '^\\d{2,3}',
  '^\\d{2,}-',
  'b|c',
  '^(a|ab)(c|bc)?$',
  '^(?:\\d{4})-(?:\\d\\d)-\\d\\d$',
  '^[\\w.+-]+@[\\w-]+(\\.[\\w-]+)+$',
  '^.$',
  '^\\p{L}+$',
  '^\\p{Lu}{2,}$',
  '^https?:\\/\\/\\S+$',
  '^(?<h>\\d\\d):(\\d\\d)$',
  '^a*?b?$',
  '[\\]^-]',
  '\\u{1F600}',
  '^(a*)*$',
  '^(a|a)*b?$',
  '^$',
  '$^',
  '^(|a)+$',
  '\\x41',
  '^\\{2\\}$',
  '\\s',
  '^(a{2}){2}$',
  '(^a|b$)',
  'a{0}b',
  '^a{0,2}$',
  '\\n',
  '^\\S{3}$',
  '[😀]',
];

test('contesta lo mismo que RegExp', () => {
  for (const patron of PATRONES) {
    const cumple = comprobadorDe(patron);
    expect(cumple, patron).not.toBeNull();
    for (const texto of TEXTOS) {
      const igual = new RegExp(patron, 'u').test(texto);
      expect(cumple?.(texto), `${patron} con ${JSON.stringify(texto)}`).toBe(igual);
    }
  }
});

test('un patrón hecho para no terminar termina', () => {
  const antes = performance.now();
  for (const patron of ['^(a+)+$', '^(a|a|a)*b$', `^${'a*'.repeat(400)}b$`, '^((a*)*)*b$']) {
    expect(comprobadorDe(patron)?.(`${'a'.repeat(1000)}-1`)).toBe(false);
  }
  expect(performance.now() - antes).toBeLessThan(3000);
});

test('lo que no se puede comprobar se deja', () => {
  for (const patron of [
    '(',
    'a(?=b)',
    '(a)\\1',
    '\\bx',
    '((a{99}){99}){99}',
    '((((){4999}){4999}){4999}){4999}',
    'a{100000}',
    '(?i)a',
  ]) {
    expect(comprobadorDe(patron), patron).toBeNull();
  }
});
