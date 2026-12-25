import type { ContenidoDiagrama } from './diagrama.ts';
import { generarMongo } from './mongo.ts';
import type { Motor } from './motor.ts';
import { generarMysql } from './mysql.ts';
import { generarOracle } from './oracle.ts';
import { generarPostgres } from './postgres.ts';
import type { Problema } from './problema.ts';
import { revisarMongo } from './revision-mongo.ts';
import { revisarMysql } from './revision-mysql.ts';
import { revisarObjetos } from './revision-objetos.ts';
import { revisarOracle } from './revision-oracle.ts';
import { revisarPostgres } from './revision-postgres.ts';
import { revisarSqlite } from './revision-sqlite.ts';
import { revisarSqlserver } from './revision-sqlserver.ts';
import { generarSqlite } from './sqlite.ts';
import { generarSqlserver } from './sqlserver.ts';

const GENERAR = {
  mysql: generarMysql,
  mariadb: generarMysql,
  postgresql: generarPostgres,
  sqlite: generarSqlite,
  sqlserver: generarSqlserver,
  oracle: generarOracle,
  mongodb: generarMongo,
} as const satisfies Record<Motor, unknown>;

const REVISAR = {
  mysql: revisarMysql,
  mariadb: revisarMysql,
  postgresql: revisarPostgres,
  sqlite: revisarSqlite,
  sqlserver: revisarSqlserver,
  oracle: revisarOracle,
  mongodb: revisarMongo,
} as const satisfies Record<Motor, unknown>;

export const generarScript = (motor: Motor, c: ContenidoDiagrama): string => GENERAR[motor](c);

export const revisar = (motor: Motor, c: ContenidoDiagrama): Problema[] => [
  ...REVISAR[motor](c),
  ...revisarObjetos(motor, c),
];
