import type { Motor } from '@esquemia/nucleo';
import type { LecturaCodigo } from '@esquemia/nucleo/revisar';
import type { Leido, Pedido } from './atender.ts';

/** Los motores cuyo código se revisa sin ejecutarlo. */
export const seRevisa = (motor: Motor) =>
  motor === 'sqlserver' || motor === 'oracle' || motor === 'mongodb';

/** Dónde quedan los archivos de un motor que no se empaquetan con lo demás. Ver vite.config.ts. */
export const carpetaDe = (motor: keyof typeof MOTORES) =>
  new URL(`${import.meta.env.BASE_URL}${MOTORES[motor]}`, document.baseURI).href;

const ABRIR = {
  sqlserver: () =>
    new Worker(new URL('./sqlserver.worker.ts', import.meta.url), { type: 'module' }),
  oracle: () => new Worker(new URL('./oracle.worker.ts', import.meta.url), { type: 'module' }),
};
type ConAnalizador = keyof typeof ABRIR;

/** La primera vez hay que bajar el analizador. Después, un código normal tarda menos de un segundo. */
const SEGUNDOS_DE_CARGA = 90;
const SEGUNDOS = 10;

interface Abierto {
  trabajador: Worker;
  /** Se cumple cuando ya cargó. */
  listo: Promise<void>;
  /** Uno a la vez: el siguiente espera. */
  ultimo: Promise<unknown>;
}
const abiertos = new Map<ConAnalizador, Abierto>();

function cerrar(motor: ConAnalizador, cual: Abierto) {
  cual.trabajador.terminate();
  if (abiertos.get(motor) === cual) abiertos.delete(motor);
}

/** Espera el siguiente mensaje de un Worker, o falla si no llega a tiempo. */
const siguiente = (trabajador: Worker, segundos: number) =>
  new Promise<Leido>((resolver, rechazar) => {
    const soltar = () => {
      clearTimeout(reloj);
      trabajador.removeEventListener('message', alLlegar);
      trabajador.removeEventListener('error', alFallar);
    };
    const alLlegar = ({ data }: MessageEvent<Leido>) => {
      soltar();
      if (data.tipo === 'error') rechazar(new Error(data.mensaje));
      else resolver(data);
    };
    const alFallar = (e: ErrorEvent) => {
      e.preventDefault();
      soltar();
      rechazar(new Error(e.message ?? ''));
    };
    const reloj = setTimeout(() => {
      soltar();
      rechazar(new Error('tiempo'));
    }, segundos * 1000);
    trabajador.addEventListener('message', alLlegar);
    trabajador.addEventListener('error', alFallar);
  });

function abrir(motor: ConAnalizador): Abierto {
  const ya = abiertos.get(motor);
  if (ya) return ya;
  const trabajador = ABRIR[motor]();
  const listo = siguiente(trabajador, SEGUNDOS_DE_CARGA).then(() => {});
  const nuevo: Abierto = { trabajador, listo, ultimo: listo };
  abiertos.set(motor, nuevo);
  listo.catch(() => cerrar(motor, nuevo));
  trabajador.postMessage({
    carpeta: motor === 'sqlserver' ? carpetaDe('sqlserver') : '',
  } satisfies Pedido);
  return nuevo;
}

/**
 * Lee un código sin ejecutarlo, en un Worker que queda abierto para el siguiente. Si uno tarda
 * demasiado, se cierra: el siguiente abre otro.
 */
export function leerCodigo(motor: ConAnalizador, sql: string): Promise<LecturaCodigo> {
  const abierto = abrir(motor);
  const mio = abierto.ultimo
    .catch(() => {})
    .then(async () => {
      await abierto.listo;
      const llega = siguiente(abierto.trabajador, SEGUNDOS);
      abierto.trabajador.postMessage({ sql } satisfies Pedido);
      try {
        const x = await llega;
        if (x.tipo !== 'leido') throw new Error(x.tipo);
        return x.lectura;
      } catch (e) {
        cerrar(motor, abierto);
        throw e;
      }
    });
  abierto.ultimo = mio;
  return mio;
}
