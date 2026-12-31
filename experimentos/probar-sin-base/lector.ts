// Los lectores de Esquemia, fuera del navegador.
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { abrirOracle } from '../../paquetes/web/src/revisar/analizar-oracle.ts';
import { abrirSqlserver } from '../../paquetes/web/src/revisar/analizar-sqlserver.ts';

export async function lector(motor: string) {
  if (motor === 'oracle') return abrirOracle();
  // Es la versión del navegador: fuera de uno, hay que darle una dirección.
  (globalThis as { location?: unknown }).location ??= { href: 'file:///' };
  const paquete = createRequire(import.meta.url).resolve('mssql-parser/package.json');
  return abrirSqlserver(`${dirname(paquete)}/assets/wasm`);
}
