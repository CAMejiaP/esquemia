import type { Parametros } from './tipos-mysql.ts';

/** Qué guarda un tipo, para saber qué valores admite. */
export type Clase =
  | 'entero'
  | 'decimal'
  | 'flotante'
  | 'texto'
  | 'valores'
  | 'booleano'
  | 'fecha'
  | 'hora'
  | 'momento'
  | 'uuid'
  | 'json'
  | 'binario'
  | 'otro';

/** Un tipo de SQLite, SQL Server u Oracle. */
export interface TipoComun {
  nombre: string;
  grupo: 'Números' | 'Texto' | 'Fecha y hora' | 'Booleano y UUID' | 'JSON' | 'Binarios' | 'Otros';
  clase: Clase;
  parametros: Parametros;
  /** Valor que se propone al elegir el tipo. */
  inicial?: string;
  /** Sin longitud, el motor rechaza el tipo. */
  obligatorio?: boolean;
  /** Puede numerarse solo. */
  entero?: boolean;
  /** Puede guardar cuándo cambió la fila por última vez. */
  fecha?: boolean;
  /** Entre qué longitudes, decimales de segundo o cifras. */
  limites?: [number, number];
  /** Qué enteros caben. */
  rango?: [bigint, bigint];
  /** Lo que usa el motor si no se escriben los parámetros. */
  porOmision?: string;
  /** Un número de precisión simple, que llega hasta 3.4e38. */
  simple?: boolean;
  /** Puede indexarse, pero no ser parte de una clave ni único. */
  sinClave?: boolean;
  /** No puede estar en una clave ni en un índice, siempre o cuando no lleva longitud. */
  sinIndice?: boolean | 'sin largo';
}

/** Enteros con signo de tantos bits. */
export const conBits = (bits: number): [bigint, bigint] => [
  -(2n ** BigInt(bits - 1)),
  2n ** BigInt(bits - 1) - 1n,
];
