import type { LecturaCodigo } from '@esquemia/nucleo/revisar';

export type Pedido = { carpeta: string } | { sql: string };
export type Leido =
  | { tipo: 'listo' }
  | { tipo: 'leido'; lectura: LecturaCodigo }
  | { tipo: 'error'; mensaje: string };

/** Lo que hace cada Worker: carga su analizador una vez, y lee un código tras otro. */
export function atender(abrir: (carpeta: string) => Promise<(sql: string) => LecturaCodigo>) {
  let leer: (sql: string) => LecturaCodigo;
  const responder = (x: Leido) => postMessage(x);
  addEventListener('message', async ({ data }: MessageEvent<Pedido>) => {
    try {
      if ('carpeta' in data) {
        leer = await abrir(data.carpeta);
        responder({ tipo: 'listo' });
      } else responder({ tipo: 'leido', lectura: leer(data.sql) });
    } catch (e) {
      responder({ tipo: 'error', mensaje: e instanceof Error ? e.message : String(e) });
    }
  });
}
