import { javascript } from '@codemirror/lang-javascript';
import {
  MariaSQL,
  MSSQL,
  MySQL,
  PLSQL,
  PostgreSQL,
  SQLDialect,
  SQLite,
} from '@codemirror/lang-sql';
import type { Extension } from '@codemirror/state';
import { type Motor, type MotorSql, PALABRAS } from '@esquemia/nucleo';
import { parseMixed } from '@lezer/common';

/** El dialecto con las palabras que le faltan, como las de PL/pgSQL. */
function completo(motor: MotorSql, base: SQLDialect): SQLDialect {
  const { builtin: _, ...spec } = base.spec;
  const suyas = PALABRAS[motor].join(' ').toLowerCase();
  // Los `builtin` de MySQL y SQLite son órdenes de su programa, y no de SQL.
  return SQLDialect.define({ ...spec, keywords: `${spec.keywords ?? ''} ${suyas}` });
}

export const DIALECTO: Record<MotorSql, SQLDialect> = {
  mysql: completo('mysql', MySQL),
  mariadb: completo('mariadb', MariaSQL),
  postgresql: completo('postgresql', PostgreSQL),
  sqlite: completo('sqlite', SQLite),
  sqlserver: completo('sqlserver', MSSQL),
  oracle: completo('oracle', PLSQL),
};

/** PostgreSQL escribe el cuerpo de una función como un texto entre `$$`: se colorea como código. */
const POSTGRES = DIALECTO.postgresql.language.configure({
  wrap: parseMixed((nodo, texto) => {
    if (nodo.name !== 'String') return null;
    const abre = /^\$\w*\$/.exec(texto.read(nodo.from, Math.min(nodo.from + 70, nodo.to)))?.[0];
    if (
      !abre ||
      !/\b(AS|DO|plpgsql|sql)\s*$/i.test(texto.read(Math.max(nodo.from - 40, 0), nodo.from))
    )
      return null;
    const cierra = texto.read(Math.max(nodo.to - abre.length, 0), nodo.to) === abre;
    const desde = nodo.from + abre.length;
    const hasta = cierra ? nodo.to - abre.length : nodo.to;
    return desde < hasta
      ? { parser: DIALECTO.postgresql.language.parser, overlay: [{ from: desde, to: hasta }] }
      : null;
  }),
});

export const lenguajeDe = (motor: Motor): Extension =>
  motor === 'mongodb'
    ? javascript().language
    : motor === 'postgresql'
      ? POSTGRES
      : DIALECTO[motor].language;
