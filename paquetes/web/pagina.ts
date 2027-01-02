import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Deja la página de Esquemia con el botón de entrar, o sin él. En `docs` están las dos versiones:
 * lo de las cuentas va en comentarios, así que abierta tal cual tampoco se ve.
 *
 *     CUENTAS_EN=https://cuenta.ejemplo.com node paquetes/web/pagina.ts sitio
 */
export function armarPagina(html: string, cuentas: string): string {
  const CON = /(?:(^[ \t]*)|)<!--con-cuentas ([\s\S]*?) \/con-cuentas-->(\n)?/gm;
  const SIN = /<!--sin-cuentas-->([\s\S]*?)<!--\/sin-cuentas-->/g;
  const lista = html
    .replace(SIN, cuentas ? '' : '$1')
    .replace(CON, (_, antes: string | undefined, dentro: string, fin = '') => {
      if (cuentas) return (antes ?? '') + dentro + fin;
      // Lo que ocupaba sus propios renglones no deja uno vacío.
      return antes !== undefined && fin ? '' : (antes ?? '') + fin;
    })
    .replaceAll('%CUENTAS%', cuentas);
  if (/(con|sin)-cuentas-->|<!--(con|sin)-cuentas/.test(lista)) {
    throw new Error('Quedó una marca de cuentas sin cerrar en la página.');
  }
  return lista;
}

if (import.meta.main) {
  const [carpeta = 'sitio'] = process.argv.slice(2);
  const cuentas = process.env.CUENTAS_EN?.trim() ?? '';
  if (cuentas && new URL(cuentas).origin !== cuentas) {
    throw new Error('CUENTAS_EN debe ser una dirección como https://cuenta.ejemplo.com, sin más.');
  }
  for (const pagina of ['index.html', 'en/index.html']) {
    const ruta = join(carpeta, pagina);
    writeFileSync(ruta, armarPagina(readFileSync(ruta, 'utf8'), cuentas));
  }
}
