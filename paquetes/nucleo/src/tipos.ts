import type { Motor } from './motor.ts';
import type { TipoComun } from './tipos-comun.ts';
import { TIPOS_MARIADB, TIPOS_MYSQL, type TipoMysql } from './tipos-mysql.ts';
import { TIPOS_ORACLE } from './tipos-oracle.ts';
import { TIPOS_POSTGRES, type TipoPostgres } from './tipos-postgres.ts';
import { TIPOS_SQLITE } from './tipos-sqlite.ts';
import { TIPOS_SQLSERVER } from './tipos-sqlserver.ts';

export type MotorSql = Exclude<Motor, 'mongodb'>;
export type TipoSql = TipoMysql | TipoPostgres | TipoComun;

const TIPOS: Record<MotorSql, readonly TipoSql[]> = {
  mysql: TIPOS_MYSQL,
  mariadb: TIPOS_MARIADB,
  postgresql: TIPOS_POSTGRES,
  sqlite: TIPOS_SQLITE,
  sqlserver: TIPOS_SQLSERVER,
  oracle: TIPOS_ORACLE,
};

const OFRECIDOS = {
  ...TIPOS,
  postgresql: TIPOS_POSTGRES.filter((t) => !t.oculto),
};

const porNombre = new Map(
  Object.entries(TIPOS).map(([motor, tipos]) => [motor, new Map(tipos.map((t) => [t.nombre, t]))]),
);

/** Los tipos que ofrece un motor, en el orden en que se muestran. */
export const tiposDe = (motor: MotorSql = 'mysql'): readonly TipoSql[] => OFRECIDOS[motor];

export const tipoSqlDe = (motor: MotorSql | undefined, nombre: string): TipoSql | undefined =>
  porNombre.get(motor ?? 'mysql')?.get(nombre);
