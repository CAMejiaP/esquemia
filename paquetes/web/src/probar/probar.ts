import { idiomaActual, type Motor, type PlanPrueba, type Resultado, tr } from '@esquemia/nucleo';
import type { Encargo, Respuesta } from './trabajar.ts';

/** Cuánto puede tardar una prueba. Un ciclo que no termina se corta aquí. */
export const SEGUNDOS = 10;
/** La primera vez hay que bajar el motor, que en PostgreSQL pesa unos 5 MB. */
const SEGUNDOS_DE_CARGA = 90;

const ABRIR: Partial<Record<Motor, () => Worker>> = {
  postgresql: () =>
    new Worker(new URL('./postgres.worker.ts', import.meta.url), { type: 'module' }),
  sqlite: () => new Worker(new URL('./sqlite.worker.ts', import.meta.url), { type: 'module' }),
};

/** Los motores que se prueban en la misma página, sin servidor. */
export const enNavegador = (motor: Motor) => motor in ABRIR;

/** Prueba en una base que se crea para esto, en un Worker aparte que se cierra al terminar. */
export function probarAqui(plan: PlanPrueba, señal: AbortSignal): Promise<Resultado> {
  return new Promise((resolver, rechazar) => {
    const trabajador = ABRIR[plan.motor]?.();
    if (!trabajador) return rechazar(new Error(plan.motor));
    let reloj = 0;
    const terminar = (hacer: () => void) => {
      clearTimeout(reloj);
      trabajador.terminate();
      señal.removeEventListener('abort', cancelar);
      hacer();
    };
    const cancelar = () => terminar(() => rechazar(señal.reason));
    const cortarA = (segundos: number, mensaje: () => string) => {
      clearTimeout(reloj);
      reloj = window.setTimeout(() => {
        terminar(() => rechazar(new Error(mensaje())));
      }, segundos * 1000);
    };
    señal.addEventListener('abort', cancelar);
    cortarA(SEGUNDOS_DE_CARGA, () => tr('El motor tardó demasiado en cargar. Inténtalo otra vez.'));
    trabajador.addEventListener('error', (e) => {
      e.preventDefault();
      terminar(() =>
        rechazar(
          new Error(tr('No se pudo cargar el motor. {mensaje}', { mensaje: e.message ?? '' })),
        ),
      );
    });
    trabajador.addEventListener('message', ({ data }: MessageEvent<Respuesta>) => {
      if (data.tipo === 'listo') {
        cortarA(SEGUNDOS, () =>
          tr('Se cortó a los {n} segundos: puede tener un ciclo que nunca termina.', {
            n: SEGUNDOS,
          }),
        );
      } else if (data.tipo === 'resultado') terminar(() => resolver(data.resultado));
      else terminar(() => rechazar(new Error(data.mensaje)));
    });
    trabajador.postMessage({ plan, idioma: idiomaActual() } satisfies Encargo);
  });
}
