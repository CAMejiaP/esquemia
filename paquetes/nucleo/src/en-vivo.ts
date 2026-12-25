import { z } from 'zod';
import type { Color, ContenidoDiagrama } from './diagrama.ts';
import type { Parche } from './parche.ts';

const id = z.string().min(1).max(40);
const punto = z.object({ x: z.number(), y: z.number() });

/** Lo que cada quien muestra a los demás. No se guarda. */
export const presencia = z.object({
  /** Dónde tiene el cursor, en el diagrama. Nulo si está fuera del lienzo. */
  cursor: punto.nullable(),
  /** Tablas, áreas, notas o la relación que tiene elegidas. */
  elegidos: z.array(id).max(100),
  /** Lo que está arrastrando, antes de soltarlo. */
  arrastre: z.record(id, punto),
});
export type Presencia = z.infer<typeof presencia>;

export const SIN_PRESENCIA: Presencia = { cursor: null, elegidos: [], arrastre: {} };

/** Alguien que tiene abierto el diagrama. Una misma cuenta puede estar en varias pestañas. */
export interface Persona extends Presencia {
  conexion: string;
  usuario: number;
  nombre: string;
  color: Color;
}

/** Primero los que más se distinguen de la interfaz. */
const COLORES_PERSONA: Color[] = [
  'naranja',
  'azul',
  'rosa',
  'violeta',
  'amarillo',
  'rojo',
  'verde',
  'gris',
];

export function colorLibre(usados: Color[]): Color {
  const veces = (c: Color) => usados.filter((u) => u === c).length;
  return COLORES_PERSONA.reduce((mejor, c) => (veces(c) < veces(mejor) ? c : mejor));
}

export interface CambioDiagrama {
  /** La que queda al aplicarlo. */
  revision: number;
  envio: string;
  parche: Parche;
}

/** Lo que le falta a quien preguntó: los cambios, o todo si lleva demasiado sin preguntar. */
export type PuestaAlDia =
  { cambios: CambioDiagrama[] } | { revision: number; contenido: ContenidoDiagrama };

export type MensajeEnVivo =
  | { tipo: 'entrada'; revision: number; gente: Persona[] }
  | { tipo: 'llega'; persona: Persona }
  | { tipo: 'sale'; conexion: string }
  | ({ tipo: 'presencia'; conexion: string } & Presencia)
  | ({ tipo: 'cambio' } & CambioDiagrama)
  /** Cambió lo que esta cuenta puede hacer: hay que volver a pedir el diagrama. */
  | { tipo: 'acceso' };
