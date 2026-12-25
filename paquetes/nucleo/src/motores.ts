import type { ContenidoDiagrama } from './diagrama.ts';
import { generarMongo } from './mongo.ts';
import type { Motor } from './motor.ts';
import { generarMysql } from './mysql.ts';
import { generarPostgres } from './postgres.ts';
import type { Problema } from './problema.ts';
import { revisarMongo } from './revision-mongo.ts';
import { revisarMysql } from './revision-mysql.ts';
import { revisarPostgres } from './revision-postgres.ts';

const GENERAR = {
  mysql: generarMysql,
  mariadb: generarMysql,
  postgresql: generarPostgres,
  mongodb: generarMongo,
} as const satisfies Record<Motor, unknown>;

const REVISAR = {
  mysql: revisarMysql,
  mariadb: revisarMysql,
  postgresql: revisarPostgres,
  mongodb: revisarMongo,
} as const satisfies Record<Motor, unknown>;

export const generarScript = (motor: Motor, c: ContenidoDiagrama): string => GENERAR[motor](c);

export const revisar = (motor: Motor, c: ContenidoDiagrama): Problema[] => REVISAR[motor](c);
