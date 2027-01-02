import { COOKIE_AQUI, COOKIE_LLEVADOS, type Frase, PUENTE, TRAIDO } from '@esquemia/nucleo';
import { leerGalleta, ponerGalleta } from './galletas.ts';
import {
  deDireccion,
  enDireccion,
  escribirLlevados,
  type Llevado,
  type Pedido,
  type Respuesta,
} from './puente.ts';
import { volverA } from './volver.ts';

/** Ir por lo que hay en este navegador a la versión sin cuenta, y recibirlo. Ver puente.ts. */

export const FALLO: Frase =
  'Este navegador no deja traer lo que hiciste sin cuenta. Allá, guárdalo en un archivo con «Guardar copia», y aquí súbelo en Tu cuenta.';

const CLAVE_PASE = 'esquemia-pase';

/** Sale de esta página. Vuelve a `/traer` con la respuesta. */
export function pedir(sinCuenta: string, ids?: number[]) {
  const pedido: Pedido = {
    pase: crypto.getRandomValues(new Uint32Array(4)).join('-'),
    ...(ids && { ids }),
  };
  // Si no se puede guardar, al volver no coincide y se dice que no se pudo.
  try {
    sessionStorage.setItem(CLAVE_PASE, pedido.pase);
    sessionStorage.removeItem(CLAVE_VINO);
  } catch {}
  location.replace(`${sinCuenta}${PUENTE}${enDireccion(pedido)}`);
}

function leerLlegada(): Respuesta | null {
  if (location.pathname !== '/traer') return null;
  const puesto = document.getElementById(TRAIDO)?.textContent;
  let datos = deDireccion(location.hash);
  if (puesto) {
    try {
      datos = JSON.parse((JSON.parse(puesto) as string).replace(/^x=/, ''));
    } catch {
      datos = { pase: '' };
    }
  }
  if (!datos) return null;
  // Al recargar no se repite.
  history.replaceState(history.state, '', '/traer');
  let pase: string | null = null;
  try {
    pase = sessionStorage.getItem(CLAVE_PASE);
    sessionStorage.removeItem(CLAVE_PASE);
    sessionStorage.removeItem(CLAVE_VINO);
  } catch {}
  if (!pase || datos.pase !== pase) return { pase: '', error: true };
  return datos as unknown as Respuesta;
}

const CLAVE_VINO = 'esquemia-vino-a-traer';
/** Quien viene de «Guardar en mi cuenta» ya lo pidió: al entrar se le pregunta aunque ya se hubiera hecho. */
if (location.pathname === '/traer' || location.hash === '#traer') {
  try {
    sessionStorage.setItem(CLAVE_VINO, 'si');
  } catch {}
}

/** Con qué se abrió la página. Se lee una vez, y se olvida al terminar. */
let llegada = leerLlegada();
export const loQueLlego = () => llegada;
export const olvidarLlegada = () => {
  llegada = null;
};

/** Lo dice la versión sin cuenta: cuántos diagramas propios hay, y de cuándo es el más nuevo. */
export function loDeAqui(): { diagramas: number; fecha: string } | null {
  const [, diagramas, fecha] =
    /^(\d{1,6})_([\dTZ:.-]{20,30})$/.exec(leerGalleta(COOKIE_AQUI) ?? '') ?? [];
  return diagramas && fecha ? { diagramas: Number(diagramas), fecha } : null;
}

/** Los marca allá la próxima vez que se abra. */
export const avisarLlevados = (sinCuenta: string, llevados: Llevado[]) => {
  if (llevados.length) ponerGalleta(COOKIE_LLEVADOS, escribirLlevados(llevados), sinCuenta);
};
/** Hasta que se abra otra vez la versión sin cuenta, no queda nada que ofrecer. */
export const nadaAqui = (sinCuenta: string) => ponerGalleta(COOKIE_AQUI, '', sinCuenta);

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

const vinoATraer = () => {
  try {
    return sessionStorage.getItem(CLAVE_VINO) !== null;
  } catch {
    return false;
  }
};

/** A dónde se va al entrar: a traer si se pidió, a donde se iba, o a traer lo que haya de nuevo. */
export function alEntrar(sinCuenta: string | null): string {
  if (sinCuenta && vinoATraer()) return '/traer';
  const hayNuevo = sinCuenta && (loDeAqui()?.fecha ?? '') > preguntado();
  return volverA() ?? (hayNuevo ? '/traer' : '/');
}
