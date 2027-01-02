import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { armarPagina } from '../pagina.ts';

const CUENTAS = 'https://cuenta.ejemplo.com';

test.each(['index.html', 'en/index.html'])('%s ofrece entrar solo si hay cuentas', (pagina) => {
  const html = readFileSync(join(import.meta.dirname, '../../../docs', pagina), 'utf8');
  const sin = armarPagina(html, '');
  const con = armarPagina(html, CUENTAS);
  expect(sin).not.toMatch(/CUENTAS|-cuentas|cuentas\.js|class="(iniciar|entrar|boton crear)"/);
  expect(con).toContain(`class="iniciar" href="${CUENTAS}/entrar"`);
  expect(con).toContain(`class="entrar" href="${CUENTAS}/registro"`);
  expect(con).toContain(`href="${CUENTAS}/registro"`);
  expect(con.match(/<article>/g)).toHaveLength((sin.match(/<article>/g)?.length ?? 0) + 1);
  for (const lista of [sin, con]) {
    expect(lista).not.toContain('%CUENTAS%');
    expect(lista).not.toMatch(/\n\s*\n<\/body>/);
    for (const etiqueta of ['article', 'li', 'p', 'h2', 'header']) {
      const cuantas = (x: string) => lista.match(new RegExp(x, 'g'))?.length ?? 0;
      expect(cuantas(`<${etiqueta}[ >]`), etiqueta).toBe(cuantas(`</${etiqueta}>`));
    }
  }
});

test('una marca sin cerrar no se publica', () => {
  expect(() => armarPagina('<!--con-cuentas <a>x</a>', '')).toThrow('sin cerrar');
  expect(() => armarPagina('<!--sin-cuentas-->x', CUENTAS)).toThrow('sin cerrar');
});
