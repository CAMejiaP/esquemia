/** Motores para los que se puede diseñar. Se elige uno al crear el diagrama y no cambia después. */
export const MOTORES = [
  { id: 'mysql', nombre: 'MySQL', versiones: ['8.4', '9.7'] },
  { id: 'postgresql', nombre: 'PostgreSQL', versiones: ['15', '19'] },
  { id: 'mongodb', nombre: 'MongoDB', versiones: ['8.0', '9.0'] },
] as const;

export type Motor = (typeof MOTORES)[number]['id'];
