import type { ContenidoDiagrama } from '../diagrama.ts';
import { tr } from '../idioma.ts';
import type { Motor } from '../motor.ts';
import { type Comparacion, comparar } from './comparar.ts';
import { sinCrudosPeligrosos } from './crudos.ts';
import type { FotoBase } from './foto.ts';
import { cambiosMongo } from './mongo.ts';
import { cambiosMysql } from './mysql.ts';
import { cambiosOracle } from './oracle.ts';
import { comentar, type ScriptCambios } from './plan.ts';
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
  const [limpia, habia] = sinCrudosPeligrosos(motor, foto);
  const cambios = GENERADORES[motor](comparar(motor, limpia, contenido));
  if (!habia || !cambios.script) return cambios;
  const mensaje = tr(
    'La última lectura de la base trae algo que no debe ir en un script, y se dejó fuera. Vuelve a leerla antes de usarlo.',
  );
  return {
    script: `${comentar(mensaje)}\n${cambios.script}`,
    advertencias: [{ mensaje }, ...cambios.advertencias],
  };
}
