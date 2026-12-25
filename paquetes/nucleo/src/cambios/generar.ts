import type { ContenidoDiagrama } from '../diagrama.ts';
import type { Motor } from '../motor.ts';
import { type Comparacion, comparar } from './comparar.ts';
import type { FotoBase } from './foto.ts';
import { cambiosMongo } from './mongo.ts';
import { cambiosMysql } from './mysql.ts';
import { cambiosOracle } from './oracle.ts';
import type { ScriptCambios } from './plan.ts';
import { cambiosPostgres } from './postgres.ts';
import { cambiosSqlite } from './sqlite.ts';
import { cambiosSqlserver } from './sqlserver.ts';

const GENERADORES: Record<Motor, (cmp: Comparacion) => ScriptCambios> = {
  mysql: cambiosMysql,
  mariadb: cambiosMysql,
  postgresql: cambiosPostgres,
  sqlserver: cambiosSqlserver,
  oracle: cambiosOracle,
  sqlite: cambiosSqlite,
  mongodb: cambiosMongo,
};

/** El script que deja la base de la foto como el diagrama. Vacío si ya son iguales. */
export function generarCambios(
  motor: Motor,
  foto: FotoBase,
  contenido: ContenidoDiagrama,
): ScriptCambios {
  return GENERADORES[motor](comparar(motor, foto, contenido));
}
