// SPDX-License-Identifier: GPL-2.0-or-later
// El programa aparte: recibe SQL como texto y contesta con tablas o con el error del motor, como lo
// haría un servidor de base de datos por la red. No usa nada de Esquemia. Ver LEEME.md.
import { abrir } from './motor.js';

const abierto = abrir();
abierto.then(
  () => postMessage({ listo: true }),
  (e) => postMessage({ error: String(e?.message ?? e) }),
);

addEventListener('message', async ({ data: { id, sql } }) => {
  try {
    const enviar = await abierto;
    postMessage({ id, tablas: await enviar(sql) });
  } catch (e) {
    postMessage({ id, error: String(e?.sqlMessage ?? e?.message ?? e) });
  }
});
