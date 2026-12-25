import type { MotorSql } from '../tipos.ts';
import type { Lexico } from './lexico.ts';

const MYSQL: Lexico = {
  comillaNombre: '`',
  comillaTexto: '"',
  escapes: true,
  comentariosMysql: true,
  psql: false,
};

/** Cómo se lee el SQL de cada motor. */
export const LEXICOS: Record<MotorSql, Lexico> = {
  mysql: MYSQL,
  mariadb: MYSQL,
  postgresql: { comillaNombre: '"', escapes: false, comentariosMysql: false, psql: true },
  sqlite: {
    comillaNombre: '"`',
    corchetes: true,
    escapes: false,
    comentariosMysql: false,
    psql: false,
    rutina: /CREATE\s+(?:TEMP\s+|TEMPORARY\s+)?TRIGGER\b/iy,
  },
  sqlserver: {
    comillaNombre: '"',
    corchetes: true,
    escapes: false,
    barraUneLineas: true,
    comentariosMysql: false,
    psql: false,
    separador: 'GO',
    sinPuntoYComa: true,
    rutina: /CREATE\s+(?:OR\s+ALTER\s+)?(?:TRIGGER|PROC|PROCEDURE|FUNCTION|VIEW)\b/iy,
  },
  oracle: {
    comillaNombre: '"',
    escapes: false,
    comentariosMysql: false,
    psql: false,
    oracle: true,
    separador: '/',
    rutina:
      /CREATE\s+(?:OR\s+REPLACE\s+)?(?:(?:NON)?EDITIONABLE\s+)?(?:TRIGGER|PROCEDURE|FUNCTION|PACKAGE|TYPE)\b/iy,
  },
};
