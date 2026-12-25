import type { Ajustes, AjustesConexiones } from '@esquemia/nucleo';
import type { Base } from './base.ts';

const INICIALES: Ajustes = { registroAbierto: true, verificarCorreo: true };

export async function leerAjustes(base: Base): Promise<Ajustes> {
  const filas = await base
    .selectFrom('ajuste')
    .selectAll()
    .where('clave', 'in', Object.keys(INICIALES))
    .execute();
  const guardados = Object.fromEntries(filas.map((f) => [f.clave, f.valor === 'si']));
  return { ...INICIALES, ...guardados };
}

const guardar = (base: Base, valores: Record<string, string>) =>
  base
    .insertInto('ajuste')
    .values(Object.entries(valores).map(([clave, valor]) => ({ clave, valor })))
    .onConflict((c) => c.column('clave').doUpdateSet((e) => ({ valor: e.ref('excluded.valor') })))
    .execute();

export async function guardarAjustes(base: Base, ajustes: Ajustes) {
  await guardar(
    base,
    Object.fromEntries(Object.entries(ajustes).map(([clave, v]) => [clave, v ? 'si' : 'no'])),
  );
}

/** Apagadas hasta que quien administra las active y diga a qué servidores. */
export async function leerAjustesConexiones(base: Base): Promise<AjustesConexiones> {
  const filas = await base
    .selectFrom('ajuste')
    .selectAll()
    .where('clave', 'in', ['conexiones', 'servidores'])
    .execute();
  const valor = (clave: string) => filas.find((f) => f.clave === clave)?.valor;
  return {
    activas: valor('conexiones') === 'si',
    servidores: JSON.parse(valor('servidores') ?? '[]'),
  };
}

export async function guardarAjustesConexiones(base: Base, a: AjustesConexiones) {
  await guardar(base, {
    conexiones: a.activas ? 'si' : 'no',
    servidores: JSON.stringify(a.servidores),
  });
}
