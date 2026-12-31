/** Lo que la versión con cuentas le pide a la otra, y lo que contesta. Ver demo/puente.ts. */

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

export interface Pedidos {
  lista: { datos: null; respuesta: ProyectoLocal[] };
  proyectos: { datos: number[]; respuesta: ProyectoParaTraer[] };
  llevados: { datos: Llevado[]; respuesta: null };
}
export type Pedido = {
  [Q in keyof Pedidos]: { esquemia: number; que: Q; datos: Pedidos[Q]['datos'] };
}[keyof Pedidos];

/** Lo dice el puente cuando ya puede contestar. */
export const PUENTE_LISTO = 'esquemia-puente';
