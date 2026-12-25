import type { Conexion, Lectura } from '@esquemia/nucleo';
import { pedir } from '../api.ts';

export const donde = (c: Conexion) =>
  `${c.usuario && `${c.usuario}@`}${c.servidor}:${c.puerto}/${c.base}${c.esquema && ` · ${c.esquema}`}`;

export const leerBase = (conexion: number, contrasena: string | null) =>
  pedir<Lectura>('POST', `/conexiones/${conexion}/leer`, { contrasena });

export interface RecienLeida {
  lectura: Lectura;
  origen: string;
  conexion: number;
}

/** Lo que se leyó para crear un diagrama, mientras se abre. No cabe en la dirección. */
const recientes = new Map<number, RecienLeida>();
export const pasarLectura = (diagrama: number, leida: RecienLeida) =>
  recientes.set(diagrama, leida);
export const verLectura = (diagrama: number) => recientes.get(diagrama) ?? null;
export const olvidarLectura = (diagrama: number) => recientes.delete(diagrama);
