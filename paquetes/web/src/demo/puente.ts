import type { Pedido } from '../puente.ts';
import { PUENTE_LISTO } from '../puente.ts';
import { enTransaccion } from './base.ts';
import { CUENTAS } from './cuentas.ts';
import { anotarLlevados, CLAVE_COPIA, listarLocales, paraTraer } from './llevar.ts';

/**
 * La versión con cuentas abre este archivo dentro de su página para traer lo que se diseñó sin
 * cuenta: lo guardado en el navegador solo lo puede leer esta dirección. No le contesta a nadie más.
 */

/** Sin haber diseñado nada, abrir la base la dejaría creada y sin los ejemplos. */
async function hayBase(): Promise<boolean> {
  // En un navegador que no dice cuáles hay, lo dice la marca que se pone al crearla.
  if (!indexedDB.databases) return localStorage.getItem(CLAVE_COPIA) !== null;
  return (await indexedDB.databases()).some((x) => x.name === 'esquemia-demo');
}

async function contestar({ que, datos }: Pedido): Promise<unknown> {
  if (!(await hayBase())) return que === 'llevados' ? null : [];
  if (que === 'lista') return enTransaccion('readonly', undefined, listarLocales);
  if (que === 'proyectos') {
    return enTransaccion('readonly', undefined, (op) => paraTraer(op, datos));
  }
  return enTransaccion('readwrite', undefined, async (op) => {
    await anotarLlevados(op, datos);
    return null;
  });
}

if (CUENTAS && parent !== window) {
  addEventListener('message', async (e: MessageEvent<Pedido>) => {
    if (e.origin !== CUENTAS || e.source !== parent) return;
    const { esquemia } = e.data;
    const responder = (x: object) => parent.postMessage({ esquemia, ...x }, CUENTAS as string);
    try {
      responder({ respuesta: await contestar(e.data) });
    } catch {
      responder({ error: true });
    }
  });
  parent.postMessage(PUENTE_LISTO, CUENTAS);
}
