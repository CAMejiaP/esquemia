import type { Campo } from './diagrama.ts';
import type { TipoComun } from './tipos-comun.ts';

const numero = (nombre: string, datos: Partial<TipoComun>): TipoComun => ({
  nombre,
  grupo: 'Números',
  clase: 'flotante',
  parametros: 'ninguno',
  ...datos,
});
const texto = (nombre: string, maximo: number, inicial = '255'): TipoComun => ({
  nombre,
  grupo: 'Texto',
  clase: 'texto',
  parametros: 'longitud',
  inicial,
  obligatorio: true,
  limites: [1, maximo],
});
const largo = (nombre: string, datos: Partial<TipoComun>): TipoComun => ({
  nombre,
  grupo: 'Texto',
  clase: 'texto',
  parametros: 'ninguno',
  sinIndice: true,
  ...datos,
});
const momento = (nombre: string, datos: Partial<TipoComun> = {}): TipoComun => ({
  nombre,
  grupo: 'Fecha y hora',
  clase: 'momento',
  parametros: 'longitud',
  limites: [0, 9],
  fecha: true,
  ...datos,
});

/**
 * BOOLEAN, ENUM y JSON no existen en todas las versiones: el script los escribe como un número o un
 * texto con su CHECK.
 */
export const TIPOS_ORACLE: readonly TipoComun[] = [
  numero('NUMBER', { clase: 'decimal', parametros: 'precision', entero: true, limites: [1, 38] }),
  numero('BINARY_DOUBLE', {}),
  numero('BINARY_FLOAT', { simple: true }),
  numero('BOOLEAN', { clase: 'booleano' }),
  texto('VARCHAR2', 4000),
  texto('NVARCHAR2', 2000),
  texto('CHAR', 2000, '10'),
  texto('NCHAR', 1000, '10'),
  largo('CLOB', {}),
  largo('NCLOB', {}),
  { nombre: 'ENUM', grupo: 'Texto', clase: 'valores', parametros: 'valores', obligatorio: true },
  momento('DATE', { parametros: 'ninguno' }),
  momento('TIMESTAMP'),
  momento('TIMESTAMP WITH TIME ZONE', { sinClave: true }),
  momento('TIMESTAMP WITH LOCAL TIME ZONE'),
  momento('INTERVAL DAY TO SECOND', { clase: 'otro', parametros: 'ninguno', fecha: false }),
  momento('INTERVAL YEAR TO MONTH', { clase: 'otro', parametros: 'ninguno', fecha: false }),
  largo('JSON', { grupo: 'JSON', clase: 'json' }),
  {
    nombre: 'RAW',
    grupo: 'Binarios',
    clase: 'binario',
    parametros: 'longitud',
    inicial: '16',
    obligatorio: true,
    limites: [1, 2000],
  },
  largo('BLOB', { grupo: 'Binarios', clase: 'binario' }),
  largo('XMLTYPE', { grupo: 'Otros', clase: 'otro' }),
];

export const letrasLista = (valores: string[]) =>
  valores.reduce((n, v) => Math.max(n, [...v].length), 1);

/** Cuántos bytes puede ocupar en una clave: una letra llega a cuatro, y un texto no pasa de 4000. */
export function bytesOracle(c: Campo): number {
  const n = Number(c.parametros) || 0;
  switch (c.tipo) {
    case 'ENUM':
      return Math.min(4 * letrasLista(c.valores), 4000);
    case 'VARCHAR2':
    case 'CHAR':
      return Math.min(4 * n, 4000);
    case 'NVARCHAR2':
    case 'NCHAR':
      return 2 * n;
    case 'RAW':
      return n;
  }
  return 13;
}
