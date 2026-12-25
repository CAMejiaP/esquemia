import type { ContenidoDiagrama } from '../diagrama.ts';
import type { Motor } from '../motor.ts';
import { type Comparacion, comparar } from './comparar.ts';
import type { FotoBase } from './foto.ts';
import { cambiosMysql } from './mysql.ts';
import { cambiosOracle } from './oracle.ts';
import type { ScriptCambios } from './plan.ts';
import { cambiosPostgres } from './postgres.ts';
import { cambiosSqlite } from './sqlite.ts';
import { cambiosSqlserver } from './sqlserver.ts';

const GENERADORES: Partial<Record<Motor, (cmp: Comparacion) => ScriptCambios>> = {
  mysql: cambiosMysql,
  mariadb: cambiosMysql,
  postgresql: cambiosPostgres,
  sqlserver: cambiosSqlserver,
  oracle: cambiosOracle,
  sqlite: cambiosSqlite,
};

/** El script que deja la base de la foto como el diagrama. Vacío si ya son iguales. */
export function generarCambios(
  motor: Motor,
  foto: FotoBase,
  contenido: ContenidoDiagrama,
): ScriptCambios {
  const generar = GENERADORES[motor];
  if (!generar) throw new Error(`Falta el script de cambios de ${motor}`);
  return generar(comparar(motor, foto, contenido));
}
