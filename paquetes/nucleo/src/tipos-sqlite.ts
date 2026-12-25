import { conBits, type TipoComun } from './tipos-comun.ts';

/**
 * SQLite guarda cualquier valor en cualquier campo, pero el tipo dice cómo lo compara y qué se
 * espera en él. ENUM y JSON no existen: el script los escribe como un texto con su CHECK.
 */
export const TIPOS_SQLITE: readonly TipoComun[] = [
  {
    nombre: 'INTEGER',
    grupo: 'Números',
    clase: 'entero',
    parametros: 'ninguno',
    entero: true,
    rango: conBits(64),
  },
  { nombre: 'REAL', grupo: 'Números', clase: 'flotante', parametros: 'ninguno' },
  {
    nombre: 'NUMERIC',
    grupo: 'Números',
    clase: 'decimal',
    parametros: 'precision',
    inicial: '10,2',
    limites: [1, 1000],
  },
  { nombre: 'BOOLEAN', grupo: 'Números', clase: 'booleano', parametros: 'ninguno' },
  { nombre: 'TEXT', grupo: 'Texto', clase: 'texto', parametros: 'ninguno' },
  {
    nombre: 'VARCHAR',
    grupo: 'Texto',
    clase: 'texto',
    parametros: 'longitud',
    inicial: '255',
    limites: [1, 1_000_000_000],
  },
  { nombre: 'ENUM', grupo: 'Texto', clase: 'valores', parametros: 'valores', obligatorio: true },
  {
    nombre: 'DATETIME',
    grupo: 'Fecha y hora',
    clase: 'momento',
    parametros: 'ninguno',
    fecha: true,
  },
  { nombre: 'DATE', grupo: 'Fecha y hora', clase: 'fecha', parametros: 'ninguno', fecha: true },
  { nombre: 'TIME', grupo: 'Fecha y hora', clase: 'hora', parametros: 'ninguno' },
  { nombre: 'JSON', grupo: 'Otros', clase: 'json', parametros: 'ninguno' },
  { nombre: 'BLOB', grupo: 'Otros', clase: 'binario', parametros: 'ninguno' },
];
