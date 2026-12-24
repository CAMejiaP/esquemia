import type { Ajustes } from '@esquemia/nucleo';
import type { Base } from './base.ts';

const INICIALES: Ajustes = { registroAbierto: true, verificarCorreo: true };

export async function leerAjustes(base: Base): Promise<Ajustes> {
  const filas = await base.selectFrom('ajuste').selectAll().execute();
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
