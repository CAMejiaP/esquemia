import type { Campo } from './diagrama.ts';
import { conBits, type TipoComun } from './tipos-comun.ts';

const numero = (nombre: string, datos: Partial<TipoComun>): TipoComun => ({
  nombre,
  grupo: 'Números',
  clase: 'entero',
  parametros: 'ninguno',
  ...datos,
});
const texto = (nombre: string, maximo: number, datos: Partial<TipoComun>): TipoComun => ({
  nombre,
  grupo: 'Texto',
  clase: 'texto',
  parametros: 'longitud',
  limites: [1, maximo],
  ...datos,
});
const momento = (nombre: string, datos: Partial<TipoComun>): TipoComun => ({
  nombre,
  grupo: 'Fecha y hora',
  clase: 'momento',
  parametros: 'longitud',
  limites: [0, 7],
  ...datos,
});
const otro = (nombre: string, datos: Partial<TipoComun>): TipoComun => ({
  nombre,
  grupo: 'Otros',
  clase: 'otro',
  parametros: 'ninguno',
  ...datos,
});

/** `enum` y `json` no existen en todas las versiones: el script los escribe como texto con su CHECK. */
export const TIPOS_SQLSERVER: readonly TipoComun[] = [
  numero('int', { entero: true, rango: conBits(32) }),
  numero('bigint', { entero: true, rango: conBits(64) }),
  numero('smallint', { entero: true, rango: conBits(16) }),
  numero('tinyint', { entero: true, rango: [0n, 255n] }),
  numero('decimal', {
    clase: 'decimal',
    parametros: 'precision',
    inicial: '10,2',
    porOmision: '18,0',
    limites: [1, 38],
  }),
  numero('money', { clase: 'decimal', rango: [-922337203685476n, 922337203685476n] }),
  numero('float', { clase: 'flotante' }),
  numero('real', { clase: 'flotante', simple: true }),
  texto('nvarchar', 4000, { inicial: '255', sinIndice: 'sin largo' }),
  texto('varchar', 8000, { inicial: '255', sinIndice: 'sin largo' }),
  texto('nchar', 4000, { inicial: '10', obligatorio: true }),
  texto('char', 8000, { inicial: '10', obligatorio: true }),
  { nombre: 'enum', grupo: 'Texto', clase: 'valores', parametros: 'valores', obligatorio: true },
  momento('datetime2', { fecha: true }),
  momento('date', { clase: 'fecha', parametros: 'ninguno', fecha: true }),
  momento('time', { clase: 'hora' }),
  momento('datetimeoffset', { fecha: true }),
  momento('datetime', { parametros: 'ninguno', fecha: true }),
  otro('bit', { grupo: 'Booleano y UUID', clase: 'booleano' }),
  otro('uniqueidentifier', { grupo: 'Booleano y UUID', clase: 'uuid' }),
  otro('json', { grupo: 'JSON', clase: 'json', sinIndice: true }),
  otro('varbinary', {
    grupo: 'Binarios',
    clase: 'binario',
    parametros: 'longitud',
    limites: [1, 8000],
    sinIndice: 'sin largo',
  }),
  otro('binary', {
    grupo: 'Binarios',
    clase: 'binario',
    parametros: 'longitud',
    inicial: '16',
    obligatorio: true,
    limites: [1, 8000],
  }),
  otro('xml', { sinIndice: true }),
  otro('geography', { sinIndice: true }),
  otro('geometry', { sinIndice: true }),
];

/** Letras del valor más largo de una lista, contadas como las cuenta SQL Server. */
export const largoLista = (valores: string[]) => valores.reduce((n, v) => Math.max(n, v.length), 1);

const FIJOS: Record<string, number> = {
  int: 4,
  smallint: 2,
  tinyint: 1,
  bit: 1,
  real: 4,
  date: 3,
  time: 5,
  decimal: 17,
  datetimeoffset: 10,
  uniqueidentifier: 16,
};

/** Cuántos bytes ocupa como máximo, y si los ocupa siempre. */
export function bytesSqlserver(c: Campo): { bytes: number; fijo: boolean } {
  const n = Number(c.parametros) || 0;
  switch (c.tipo) {
    case 'enum':
      return { bytes: 2 * largoLista(c.valores), fijo: false };
    case 'nvarchar':
      return { bytes: 2 * n, fijo: false };
    case 'varchar':
    case 'varbinary':
      return { bytes: n, fijo: false };
    case 'nchar':
      return { bytes: 2 * n, fijo: true };
    case 'char':
    case 'binary':
      return { bytes: n, fijo: true };
    case 'json':
    case 'xml':
    case 'geography':
    case 'geometry':
      return { bytes: 0, fijo: false };
  }
  return { bytes: FIJOS[c.tipo] ?? 8, fijo: true };
}
