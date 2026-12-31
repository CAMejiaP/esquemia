import {
  idiomaActual,
  type Motor,
  nombreMotor,
  type PedidoEnsayo,
  type PlanPrueba,
  type Resultado,
  type ResultadoEnsayo,
  tr,
} from '@esquemia/nucleo';
import { carpetaDe } from './carpeta.ts';
import type { Encargo, Respuesta } from './trabajar.ts';

/** Cuánto puede tardar una prueba. Un ciclo que no termina se corta aquí. */
export const SEGUNDOS = 10;
/** Un ensayo crea todas las tablas, y las vuelve a leer tres veces. */
export const SEGUNDOS_DE_ENSAYO = 60;
/** La primera vez hay que bajar el motor, que pesa entre 5 y 9 MB. */
const SEGUNDOS_DE_CARGA = 90;

const ABRIR: Partial<Record<Motor, () => Worker>> = {
  postgresql: () =>
    new Worker(new URL('./postgres.worker.ts', import.meta.url), { type: 'module' }),
  sqlite: () => new Worker(new URL('./sqlite.worker.ts', import.meta.url), { type: 'module' }),
  // Se pueden dejar fuera al compilar. Ver aparte/LEEME.md.
  ...(MOTORES.mysql && {
    mysql: () => new Worker(new URL('./mysql.worker.ts', import.meta.url), { type: 'module' }),
  }),
  ...(MOTORES.mariadb && {
    mariadb: () => new Worker(new URL('./mariadb.worker.ts', import.meta.url), { type: 'module' }),
  }),
};

const VERSION: Partial<Record<Motor, string>> = {
  postgresql: 'PostgreSQL 19',
  mysql: 'MySQL 9.7',
  mariadb: 'MariaDB 11.8',
};
/** El que corre en la página, con su versión: la de la persona puede ser otra. */
export const versionAqui = (motor: Motor) => VERSION[motor] ?? nombreMotor(motor);

/** Los motores que corren en un navegador, si la página lo permite. */
const correEnNavegador = (motor: Motor) => motor in ABRIR;

/** Estos usan varios hilos, y el navegador solo los da a una página aislada de las demás. */
export const pideAislar = (motor: Motor) =>
  correEnNavegador(motor) && (motor === 'mysql' || motor === 'mariadb');

/** Los motores que se prueban en la misma página, sin servidor. */
export const enNavegador = (motor: Motor) =>
  correEnNavegador(motor) && (!pideAislar(motor) || globalThis.crossOriginIsolated);

export const probarAqui = (plan: PlanPrueba, señal: AbortSignal) =>
  encargar<Resultado>(plan.motor, { plan }, señal, SEGUNDOS, () =>
    tr('Se cortó a los {n} segundos: puede tener un ciclo que nunca termina.', { n: SEGUNDOS }),
  );

/** Ejecuta el script que crea todo, o los cambios en una copia de la estructura. */
export const ensayarAqui = (ensayo: PedidoEnsayo, señal: AbortSignal) =>
  encargar<ResultadoEnsayo>(ensayo.motor, { ensayo }, señal, SEGUNDOS_DE_ENSAYO, () =>
    ensayo.foto
      ? tr('Se cortó a los {n} segundos: es demasiado para ensayarlo de una vez.', {
          n: SEGUNDOS_DE_ENSAYO,
        })
      : tr(
          'Se cortó a los {n} segundos: algún código puede tener un ciclo que nunca termina. Prueba cada uno por separado con «Probar».',
          { n: SEGUNDOS_DE_ENSAYO },
        ),
  );

type SinIdioma = { plan: PlanPrueba } | { ensayo: PedidoEnsayo };

/** Lo hace en una base que se crea para esto, en un Worker aparte que se cierra al terminar. */
function encargar<T extends Resultado | ResultadoEnsayo>(
  motor: Motor,
  encargo: SinIdioma,
  señal: AbortSignal,
  segundos: number,
  demasiado: () => string,
): Promise<T> {
  return new Promise((resolver, rechazar) => {
    const trabajador = ABRIR[motor]?.();
    if (!trabajador) return rechazar(new Error(motor));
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
        cortarA(segundos, demasiado);
      } else if (data.tipo === 'resultado') terminar(() => resolver(data.resultado as T));
      else terminar(() => rechazar(new Error(data.mensaje)));
    });
    trabajador.postMessage({
      ...encargo,
      idioma: idiomaActual(),
      carpeta: motor === 'mysql' || motor === 'mariadb' ? carpetaDe(motor) : '',
    } satisfies Encargo);
  });
}
