import { type Frase, PUENTE, tr } from '@esquemia/nucleo';
import { type Pedidos, PUENTE_LISTO } from './puente.ts';

/** Le pregunta a la versión sin cuenta por lo que hay en este navegador. Ver demo/puente.ts. */

const ESPERA = 10_000;
const FALLO: Frase =
  'Este navegador no deja traer lo que hiciste sin cuenta. Allá, guárdalo en un archivo con «Guardar copia», y aquí súbelo en Tu cuenta.';

let abierto: Promise<Window> | undefined;
let pedidos = 0;

const conPlazo = <T>(hacer: (listo: (x: T) => void, fallar: (e: Error) => void) => () => void) =>
  new Promise<T>((listo, fallar) => {
    let soltar = () => {};
    const terminar = () => {
      clearTimeout(plazo);
      soltar();
    };
    const mal = (e: Error) => {
      terminar();
      fallar(e);
    };
    const plazo = setTimeout(() => mal(new Error(tr(FALLO))), ESPERA);
    soltar = hacer((x) => {
      terminar();
      listo(x);
    }, mal);
  });

function abrir(sinCuenta: string): Promise<Window> {
  abierto ??= conPlazo<Window>((listo) => {
    const marco = document.createElement('iframe');
    marco.hidden = true;
    marco.title = 'Esquemia';
    marco.src = sinCuenta + PUENTE;
    const oir = (e: MessageEvent) => {
      const suya = marco.contentWindow;
      if (e.origin !== new URL(sinCuenta).origin || !suya || e.source !== suya) return;
      if (e.data === PUENTE_LISTO) listo(suya);
    };
    addEventListener('message', oir);
    document.body.append(marco);
    return () => removeEventListener('message', oir);
  });
  abierto.catch(() => {
    abierto = undefined;
  });
  return abierto;
}

export async function preguntar<Q extends keyof Pedidos>(
  sinCuenta: string,
  que: Q,
  datos: Pedidos[Q]['datos'],
): Promise<Pedidos[Q]['respuesta']> {
  const { origin } = new URL(sinCuenta);
  const suya = await abrir(sinCuenta);
  const esquemia = ++pedidos;
  return conPlazo((listo, fallar) => {
    const oir = (e: MessageEvent) => {
      if (e.origin !== origin || e.source !== suya || e.data?.esquemia !== esquemia) return;
      if ('error' in e.data) fallar(new Error(tr(FALLO)));
      else listo(e.data.respuesta);
    };
    addEventListener('message', oir);
    suya.postMessage({ esquemia, que, datos }, origin);
    return () => removeEventListener('message', oir);
  });
}

const CLAVE = 'esquemia-traer';
/** Lo más nuevo de lo que ya se preguntó en este navegador. */
const preguntado = () => {
  try {
    return localStorage.getItem(CLAVE) ?? '';
  } catch {
    return '';
  }
};
/** No se vuelve a preguntar por lo mismo, se haya traído o no. */
export function yaPreguntado(fechas: string[]) {
  try {
    localStorage.setItem(CLAVE, [preguntado(), ...fechas].sort().at(-1) ?? '');
  } catch {
    // Sin almacenamiento, se pregunta otra vez la próxima.
  }
}

let porPreguntar = false;
/** Al entrar se ofrece traer lo que haya, si hay algo nuevo que no sea el ejemplo. */
export const ofrecer = (fechas: string[]) => {
  porPreguntar = fechas.some((f) => f > preguntado());
};
export const alEntrar = () => (porPreguntar ? '/traer' : '/');
