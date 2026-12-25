import { z } from 'zod';
import { correo } from './cuenta.ts';
import type { ContenidoDiagrama } from './diagrama.ts';
import type { Miniatura } from './miniatura.ts';
import { MOTORES, type Motor } from './motor.ts';
import { PLANTILLAS } from './plantillas.ts';

const nombre = (de: string) =>
  z
    .string(`Escribe un nombre para el ${de}.`)
    .trim()
    .min(1, `Escribe un nombre para el ${de}.`)
    .max(120, 'Usa como máximo 120 caracteres.');

export const datosProyecto = z.object({
  nombre: nombre('proyecto'),
  descripcion: z.string().trim().max(500, 'Usa como máximo 500 caracteres.').default(''),
});

export const datosDiagrama = z.object({
  nombre: nombre('diagrama'),
  motor: z.enum(MOTORES.map((m) => m.id) as [Motor, ...Motor[]], 'Elige un motor.'),
  /** Vacía para empezar en blanco. Si es de otro motor, no se usa. */
  plantilla: z.enum(['', ...PLANTILLAS.map((p) => p.id)]).default(''),
});

/** El motor no está aquí a propósito: no se puede cambiar. */
export const cambioDiagrama = z.object({ nombre: nombre('diagrama') });

/** Vacío para quitarle el nombre. */
export const cambioVersion = z.object({
  nombre: z.string().trim().max(120, 'Usa como máximo 120 caracteres.'),
});

export interface ResumenVersion {
  id: number;
  /** Vacío si se guardó sola. */
  nombre: string;
  fecha: string;
  tablas: number;
}

/** Lo que puede hacer en un proyecto alguien con quien se comparte. */
export const ROLES_MIEMBRO = ['editor', 'lector'] as const;
export type RolMiembro = (typeof ROLES_MIEMBRO)[number];
export type RolProyecto = RolMiembro | 'dueno';

const rolMiembro = z.enum(ROLES_MIEMBRO, 'Elige si puede editar o solo ver.');
export const invitacion = z.object({ correo, rol: rolMiembro });
export const cambioMiembro = z.object({ rol: rolMiembro });

export interface Miembro {
  id: number;
  nombre: string;
  correo: string;
  rol: RolMiembro;
}

export interface ResumenDiagrama {
  id: number;
  nombre: string;
  motor: Motor;
  fechaModificacion: string;
  tablas: number;
  /** Nula si todavía no tiene tablas. */
  miniatura: Miniatura | null;
}

export interface ResumenProyecto {
  id: number;
  nombre: string;
  descripcion: string;
  fechaModificacion: string;
  /** El de quien pregunta. */
  rol: RolProyecto;
  /** Nombre de la cuenta dueña. */
  dueno: string;
  /** Con cuántas cuentas más se comparte. */
  miembros: number;
  /** Del último que cambió al más antiguo. */
  diagramas: Pick<ResumenDiagrama, 'id' | 'nombre' | 'motor'>[];
}

export interface Proyecto extends Omit<ResumenProyecto, 'diagramas'> {
  diagramas: ResumenDiagrama[];
}

/** Proyecto que otras personas perderían si se borra la cuenta dueña. */
export interface ProyectoCompartido {
  id: number;
  nombre: string;
  miembros: Miembro[];
}

export interface Diagrama {
  id: number;
  nombre: string;
  motor: Motor;
  proyecto: { id: number; nombre: string };
  rol: RolProyecto;
  revision: number;
  contenido: ContenidoDiagrama;
}
