import type { MotorConConexion } from '@esquemia/nucleo';
import type { Lector } from './comun.ts';

/** Cada driver se carga solo si se usa: juntos ocupan mucha memoria. */
export const LECTORES: Record<MotorConConexion, () => Promise<Lector>> = {
  mysql: async () => (await import('./mysql.ts')).leerMysql,
  mariadb: async () => (await import('./mysql.ts')).leerMysql,
  postgresql: async () => (await import('./postgres.ts')).leerPostgres,
  sqlserver: async () => (await import('./sqlserver.ts')).leerSqlserver,
  oracle: async () => (await import('./oracle.ts')).leerOracle,
  mongodb: async () => (await import('./mongo.ts')).leerMongo,
};
