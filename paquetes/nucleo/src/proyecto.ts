import { z } from 'zod';
import { esDelMotor } from './archivo-esquemia.ts';
import { correo } from './cuenta.ts';
import { type ContenidoDiagrama, contenidoDiagrama } from './diagrama.ts';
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

export const datosDiagrama = z
  .object({
    nombre: nombre('Escribe un nombre para el diagrama.'),
    motor: z.enum(MOTORES.map((m) => m.id) as [Motor, ...Motor[]], mensaje('Elige un motor.')),
    /** Vacía para empezar en blanco. Si es de otro motor, no se usa. */
    plantilla: z.enum(['', ...PLANTILLAS.map((p) => p.id)]).default(''),
    /** Lo que trae un archivo de Esquemia. */
    contenido: contenidoDiagrama.optional(),
  })
  .refine((d) => !d.contenido || esDelMotor(d.motor, d.contenido), mensaje('Datos no válidos.'));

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
  /** Solo sin cuenta: ya se llevó a una, con ese número si se sabe, y aquí no ha cambiado. */
  enCuenta?: { id: number | null };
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
  /** Sus tablas solo cambian con una propuesta aprobada, por el escudo o por venir de una base. */
  protegido: boolean;
  deBase: boolean;
  /** En un diagrama protegido, la propuesta que quien pregunta tiene abierta. */
  miPropuesta: number | null;
  /** Si es la copia de una propuesta. */
  propuesta: EnPropuesta | null;
  contenido: ContenidoDiagrama;
}

/** Lo que se sabe de una propuesta desde su copia. */
export interface EnPropuesta {
  titulo: string;
  estado: EstadoPropuesta;
  /** El diagrama de donde salió. */
  diagrama: number;
  /** Solo para quien la está editando. */
  original: Original | null;
  /** Quien la hizo también puede aprobar: la aplica sin enviársela a nadie. */
  aplica: boolean;
  /** A quiénes se les pidió revisarla. */
  revisores: string[];
  /** Lo último que pidieron corregir, si está por corregir. */
  corregir: { nombre: string; texto: string } | null;
  /** Quién la aprobó, y si eso ya estaba en la base real. */
  aprobada: { nombre: string; esMia: boolean; enBase: boolean } | null;
}

/** El diagrama del que salió una copia, como está ahora. */
export interface Original
  extends Pick<Diagrama, 'rol' | 'protegido' | 'deBase' | 'revision' | 'contenido'> {
  /** Como estaba al hacer la copia, si desde entonces cambió. */
  partida: ContenidoDiagrama | null;
}
