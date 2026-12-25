import { z } from 'zod';
import { diferencias } from './cambios/diferencias.ts';
import type { FotoBase } from './cambios/foto.ts';
import type { ContenidoDiagrama } from './diagrama.ts';
import type { Motor } from './motor.ts';

/** Comparar cada diagrama con la base de donde salió, sin que nadie se acuerde. */

const DIA = 24 * 60 * 60 * 1000;

export interface Conteo {
  /** Lo que alguien cambió en la base desde la última vez que se comparó. */
  enBase: number;
  /** Lo que el diagrama tiene distinto, y la base todavía no. */
  pendientes: number;
}

/** Lo que ve de la última revisión quien puede editar el diagrama. */
export interface Revision extends Conteo {
  /** Nula si la conexión se borró. */
  conexion: { id: number; nombre: string; guardada: boolean } | null;
  diaria: boolean;
  /** Cuándo se leyó la base por última vez. */
  fecha: string | null;
  /** Nulo si la última lectura salió bien. */
  fallo: { fecha: string; motivo: string } | null;
  /** Desde cuándo el diagrama tiene algo que la base no. */
  pendientesDesde: string | null;
}

/** Por qué dejó de revisarse sola. */
export type Detenida = 'conexion' | 'contrasena' | 'fallo';

/** Lo que se dice de un diagrama sin abrirlo. */
export type AvisoBase =
  | { clase: 'base'; n: number }
  | { clase: 'script'; n: number; desde: string }
  | { clase: 'detenida'; por: Detenida }
  /** Quien solo puede ver el proyecto no sabe qué cambió. */
  | { clase: 'diferencias' };

export interface EstadoRevision {
  /** Nula si el diagrama no salió de ninguna base, y para quien solo puede verlo. */
  revision: Revision | null;
  aviso: AvisoBase | null;
}

/** Al revisarse sola usa la contraseña guardada: sin ella no puede. */
export const pedidoRevision = z.object({ diaria: z.boolean() });

/** Compara lo que se leyó con el diagrama, y separa quién cambió qué. */
export function contar(
  motor: Motor,
  foto: FotoBase,
  diagrama: ContenidoDiagrama,
  anterior: FotoBase | null,
): Conteo {
  const lista = diferencias(motor, foto, diagrama, anterior);
  const enBase = lista.filter((d) => d.sugerida || d.choca).length;
  return { enBase, pendientes: lista.length - enBase };
}

export function detenida(r: Revision): Detenida | null {
  if (!r.diaria) return null;
  if (!r.conexion) return 'conexion';
  if (!r.conexion.guardada) return 'contrasena';
  return r.fallo && 'fallo';
}

/** Lo más importante que hay que decir, o nada. */
export function avisoDe(r: Revision, ahora = Date.now()): AvisoBase | null {
  if (r.enBase) return { clase: 'base', n: r.enBase };
  const por = detenida(r);
  if (por) return { clase: 'detenida', por };
  const { pendientes: n, pendientesDesde: desde } = r;
  // Quien está diseñando todavía no tiene por qué haber ejecutado nada.
  return n && desde && ahora - Date.parse(desde) >= DIA ? { clase: 'script', n, desde } : null;
}

export const avisoParaLector = (aviso: AvisoBase | null): AvisoBase | null =>
  aviso && (aviso.clase === 'detenida' ? null : { clase: 'diferencias' });
