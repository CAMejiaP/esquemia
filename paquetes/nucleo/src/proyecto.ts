import { z } from 'zod';
import { correo } from './cuenta.ts';
import type { ContenidoDiagrama } from './diagrama.ts';
import { type Frase, mensaje } from './idioma.ts';
import type { Miniatura } from './miniatura.ts';
import { MOTORES, type Motor } from './motor.ts';
import { PLANTILLAS } from './plantillas.ts';
import type { EstadoPropuesta } from './propuesta.ts';
import type { AvisoBase } from './revision.ts';

const nombre = (falta: Frase) =>
  z
    .string(mensaje(falta))
    .trim()
    .min(1, mensaje(falta))
    .max(120, mensaje('Usa como máximo {maximo} caracteres.', { maximo: 120 }));

export const datosProyecto = z.object({
  nombre: nombre('Escribe un nombre para el proyecto.'),
  descripcion: z
    .string()
    .trim()
    .max(500, mensaje('Usa como máximo {maximo} caracteres.', { maximo: 500 }))
    .default(''),
});

export const datosDiagrama = z.object({
  nombre: nombre('Escribe un nombre para el diagrama.'),
  motor: z.enum(MOTORES.map((m) => m.id) as [Motor, ...Motor[]], mensaje('Elige un motor.')),
  /** Vacía para empezar en blanco. Si es de otro motor, no se usa. */
  plantilla: z.enum(['', ...PLANTILLAS.map((p) => p.id)]).default(''),
});

/** El motor no está aquí a propósito: no se puede cambiar. */
export const cambioDiagrama = z.object({ nombre: nombre('Escribe un nombre para el diagrama.') });

/** Vacío para quitarle el nombre. */
export const cambioVersion = z.object({
  nombre: z
    .string()
    .trim()
    .max(120, mensaje('Usa como máximo {maximo} caracteres.', { maximo: 120 })),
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

const rolMiembro = z.enum(ROLES_MIEMBRO, mensaje('Elige si puede editar o solo ver.'));
/** `aprueba` solo cuenta en un editor: puede aprobar propuestas, igual que el dueño. */
export const invitacion = z.object({ correo, rol: rolMiembro });
export const cambioMiembro = z.object({ rol: rolMiembro, aprueba: z.boolean().optional() });

export interface Miembro {
  id: number;
  nombre: string;
  correo: string;
  rol: RolMiembro;
  /** Puede aprobar propuestas. */
  aprueba: boolean;
}

export interface ResumenDiagrama {
  id: number;
  nombre: string;
  motor: Motor;
  fechaModificacion: string;
  tablas: number;
  /** Nula si todavía no tiene tablas. */
  miniatura: Miniatura | null;
  /** Nulo si coincide con su base real, o si no salió de ninguna. */
  aviso: AvisoBase | null;
  /** Sus tablas solo cambian con una propuesta aprobada. */
  protegido: boolean;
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
  /** Sus conexiones, sin decir a qué servidor van. */
  bases: { nombre: string; motor: Motor }[];
  /** Las que siguen abiertas, y cuántas esperan a quien pregunta. */
  propuestas: { abiertas: number; teTocan: number };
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

/** Lo que hay que saber antes de borrar la cuenta propia. */
export interface AntesDeBorrar {
  compartidos: ProyectoCompartido[];
  /** No hay más cuentas: la instalación queda vacía. */
  ultimaCuenta: boolean;
  /** Hay más cuentas, pero ninguna otra administradora fija. No se puede borrar. */
  unicaAdministradora: boolean;
}

export interface Diagrama {
  id: number;
  nombre: string;
  motor: Motor;
  proyecto: { id: number; nombre: string };
  rol: RolProyecto;
  revision: number;
  protegido: boolean;
  /** Si es la copia de una propuesta: cuál es y de qué diagrama salió. */
  propuesta: { titulo: string; estado: EstadoPropuesta; diagrama: number } | null;
  contenido: ContenidoDiagrama;
}
