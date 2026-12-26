import {
  cargarIdioma,
  correr,
  ensayar,
  type Idioma,
  type Lectura,
  type PedidoEnsayo,
  type PlanPrueba,
  type Resultado,
  type ResultadoEnsayo,
  type Sesion,
  usarIdioma,
} from '@esquemia/nucleo';

/** Una base recién creada, de la que también se puede leer la estructura. */
export type BaseAqui = Sesion & { leer(): Promise<Lectura>; cerrar(): unknown };

export type Encargo = { idioma: Idioma } & ({ plan: PlanPrueba } | { ensayo: PedidoEnsayo });
export type Respuesta =
  | { tipo: 'listo' }
  | { tipo: 'resultado'; resultado: Resultado | ResultadoEnsayo }
  | { tipo: 'error'; mensaje: string };

/** Lo que hace cada Worker: abre una base, prueba una vez y avisa. */
export function trabajar(abrir: (valoresTalCual: boolean) => Promise<BaseAqui>) {
  const responder = (x: Respuesta) => postMessage(x);
  // Si el .wasm no carga, PGlite no lo dice en su promesa.
  addEventListener('unhandledrejection', ({ reason }) => {
    responder({
      tipo: 'error',
      mensaje: reason instanceof Error ? reason.message : String(reason),
    });
  });
  addEventListener('message', async ({ data }: MessageEvent<Encargo>) => {
    usarIdioma(() => data.idioma);
    // Si no llega, los textos salen en inglés.
    await cargarIdioma(data.idioma).catch(() => {});
    try {
      const sesion = await abrir('plan' in data);
      responder({ tipo: 'listo' });
      const resultado =
        'plan' in data
          ? await correr(data.plan, sesion)
          : await ensayar(data.ensayo, {
              ejecutar: (sql) => sesion.ejecutar(sql as string),
              leer: sesion.leer,
            });
      responder({ tipo: 'resultado', resultado });
    } catch (e) {
      responder({ tipo: 'error', mensaje: e instanceof Error ? e.message : String(e) });
    }
  });
}
