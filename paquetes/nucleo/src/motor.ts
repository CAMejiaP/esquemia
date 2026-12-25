/**
 * Motores para los que se puede diseñar. Se elige uno al crear el diagrama y no cambia después.
 * Las versiones son aquellas con las que se prueban sus scripts.
 */
export const MOTORES = [
  { id: 'mysql', nombre: 'MySQL', versiones: ['5.7', '8.0', '8.4', '9.7'] },
  { id: 'postgresql', nombre: 'PostgreSQL', versiones: ['14', '16', '19'] },
  { id: 'mongodb', nombre: 'MongoDB', versiones: ['7.0', '8.0', '9.0'] },
] as const;

export type Motor = (typeof MOTORES)[number]['id'];
