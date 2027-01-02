/**
 * Cómo llega a la cuenta lo que se diseñó sin ella. Lo guardado en el navegador solo lo puede leer la
 * página que lo guardó, y Safari ni siquiera la deja leerlo dentro de otra. Así que se va a ella y se
 * vuelve, dos veces: por la lista, y por lo que se eligió. La lista va después del `#`, que no se le
 * manda a ningún servidor; lo elegido va en un formulario. Ver demo/puente.ts y traer.ts.
 */

/** Un proyecto que está en este navegador, sin cuenta. */
export interface ProyectoLocal {
  id: number;
  nombre: string;
  diagramas: number;
  /** El que ya viene puesto, sin ningún cambio. */
  ejemplo: boolean;
  fecha: string;
}

/** Con todo lo suyo, como una copia que lleva solo ese. */
export interface ProyectoParaTraer {
  id: number;
  fecha: string;
  copia: string;
}

/** Ya está en la cuenta. `cuenta` es su número allá, o nulo si ya estaba y no se sabe cuál es. */
export interface Llevado {
  id: number;
  fecha: string;
  cuenta: number | null;
}

/** `pase` vuelve tal cual: dice que lo pidió esta pestaña, y no un enlace de otra página. */
export interface Pedido {
  pase: string;
  /** Los que se eligieron, o nada para pedir la lista. */
  ids?: number[];
}
export type Respuesta = { pase: string } & (
  | { lista: ProyectoLocal[] }
  | { proyectos: ProyectoParaTraer[] }
  | { error: true }
);

/** Con esto se abre la versión sin cuenta aunque haya sesión: si no, lleva a la cuenta. */
export const AQUI = '#/?aqui';
/** Con esto llega a la cuenta quien abrió la versión sin cuenta. */
export const DE_AQUI = '#sin-cuenta';

export const enDireccion = (datos: Pedido | Respuesta) =>
  `#${encodeURIComponent(JSON.stringify(datos))}`;

export function deDireccion(hash: string): Record<string, unknown> | null {
  try {
    const datos = JSON.parse(decodeURIComponent(hash.slice(1)));
    return typeof datos?.pase === 'string' ? datos : null;
  } catch {
    return null;
  }
}

/** Los llevados caben en una cookie: su número aquí, su fecha y su número allá. */
export const escribirLlevados = (llevados: Llevado[]) => {
  let texto = '';
  for (const { id, fecha, cuenta } of llevados) {
    const uno = `${texto && '/'}${id}_${fecha}_${cuenta ?? ''}`;
    // Los que no caben quedan sin marcar: se vuelven a ofrecer, y los iguales no se repiten.
    if (texto.length + uno.length > 3500) break;
    texto += uno;
  }
  return texto;
};
export const leerLlevados = (texto: string): Llevado[] =>
  [...texto.matchAll(/(\d{1,15})_([\dTZ:.-]{20,30})_(\d{0,15})(?:\/|$)/g)].map(
    ([, id, fecha = '', cuenta]) => ({
      id: Number(id),
      fecha,
      cuenta: cuenta ? Number(cuenta) : null,
    }),
  );
