import type { Ajustes } from '@esquemia/nucleo';
import type { Base } from './base.ts';

const INICIALES: Ajustes = { registroAbierto: true, verificarCorreo: true, mcp: false };

export async function leerAjustes(base: Base): Promise<Ajustes> {
  const filas = await base
    .selectFrom('ajuste')
    .selectAll()
    .where('clave', 'in', Object.keys(INICIALES))
    .execute();
  const guardados = Object.fromEntries(filas.map((f) => [f.clave, f.valor === 'si']));
  return { ...INICIALES, ...guardados };
}

export async function guardarAjustes(base: Base, ajustes: Ajustes) {
  await base
    .insertInto('ajuste')
    .values(Object.entries(ajustes).map(([clave, v]) => ({ clave, valor: v ? 'si' : 'no' })))
    .onConflict((c) => c.column('clave').doUpdateSet((e) => ({ valor: e.ref('excluded.valor') })))
    .execute();
}

/**
 * Hasta la 1.4.0, los servidores permitidos se escribían en Administración. Devuelve esa lista una
 * sola vez, para avisar que ya no se usa.
 */
export async function sacarListaVieja(base: Base): Promise<string[]> {
  const filas = await base
    .deleteFrom('ajuste')
    .where('clave', 'in', ['conexiones', 'servidores'])
    .returningAll()
    .execute();
  return JSON.parse(filas.find((f) => f.clave === 'servidores')?.valor ?? '[]');
}
