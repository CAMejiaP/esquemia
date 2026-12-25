import {
  correr,
  type Idioma,
  type PlanPrueba,
  type Resultado,
  type Sesion,
  usarIdioma,
} from '@esquemia/nucleo';

export interface Encargo {
  plan: PlanPrueba;
  idioma: Idioma;
}
export type Respuesta =
  | { tipo: 'listo' }
  | { tipo: 'resultado'; resultado: Resultado }
  | { tipo: 'error'; mensaje: string };

/** Lo que hace cada Worker: abre una base, prueba una vez y avisa. */
export function trabajar(abrir: () => Promise<Sesion>) {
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
    try {
      const sesion = await abrir();
      responder({ tipo: 'listo' });
      responder({ tipo: 'resultado', resultado: await correr(data.plan, sesion) });
    } catch (e) {
      responder({ tipo: 'error', mensaje: e instanceof Error ? e.message : String(e) });
    }
  });
}
