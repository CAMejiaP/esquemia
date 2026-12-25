/**
 * Motores para los que se puede diseñar. Se elige uno al crear el diagrama y no cambia después.
 * Las versiones son aquellas con las que se prueban sus scripts.
 */
export const MOTORES = [
  { id: 'mysql', nombre: 'MySQL', versiones: ['5.7', '8.0', '8.4', '9.7'] },
  { id: 'mariadb', nombre: 'MariaDB', versiones: ['10.6', '10.11', '11.4', '12.3'] },
  { id: 'postgresql', nombre: 'PostgreSQL', versiones: ['14', '16', '19'] },
  { id: 'sqlserver', nombre: 'SQL Server', versiones: ['2017', '2019', '2022', '2025'] },
  { id: 'oracle', nombre: 'Oracle', versiones: ['18c', '21c', '26ai'] },
  { id: 'sqlite', nombre: 'SQLite', versiones: ['3.27', '3.54'] },
  { id: 'mongodb', nombre: 'MongoDB', versiones: ['7.0', '8.0', '9.0'] },
] as const;

export type Motor = (typeof MOTORES)[number]['id'];

/**
 * Los motores que quedan escritos en el diagrama. Los que ya existían antes de guardarlo no lo
 * llevan: MongoDB se reconoce por sus campos, y lo demás es MySQL.
 */
export const MOTORES_GUARDADOS = [
  'mariadb',
  'postgresql',
  'sqlite',
  'sqlserver',
  'oracle',
] as const;

export const nombreMotor = (motor: Motor = 'mysql'): string =>
  MOTORES.find((m) => m.id === motor)?.nombre ?? '';
