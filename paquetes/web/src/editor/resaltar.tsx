import type { Motor } from '@esquemia/nucleo';
import type { ReactNode } from 'react';

const PIEZAS_MYSQL =
  /(--[^\n]*)|('(?:[^'\\]|\\.|'')*')|(`(?:[^`]|``)*`)|\b(CREATE|TABLE|DATABASE|IF|NOT|EXISTS|USE|ALTER|ADD|PRIMARY|FOREIGN|UNIQUE|KEY|CONSTRAINT|REFERENCES|CHECK|INDEX|NULL|DEFAULT|AUTO_INCREMENT|UNSIGNED|COMMENT|ON|DELETE|UPDATE|CASCADE|RESTRICT|SET|NO|ACTION|ENGINE|CHARSET|COLLATE|CHARACTER)\b/g;

/**
 * Para los demás motores SQL: la barra invertida no es especial, y los nombres solo llevan comillas si
 * hacen falta.
 */
const PIEZAS_SQL =
  /(--[^\n]*)|('(?:[^']|'')*')|("(?:[^"]|"")*")|\b(BEGIN|COMMIT|END|CREATE|OR|REPLACE|TYPE|AS|ENUM|SCHEMA|TABLE|IF|NOT|EXISTS|SET|search_path|TO|ALTER|ADD|PRIMARY|FOREIGN|UNIQUE|KEY|CONSTRAINT|REFERENCES|CHECK|INDEX|USING|WHERE|NULL|DEFAULT|GENERATED|BY|IDENTITY|AUTOINCREMENT|PRAGMA|AFTER|WHEN|IN|GO|USE|DATABASE|TRANSACTION|EXEC|JOIN|FROM|COMMENT|COLUMN|IS|ON|DELETE|UPDATE|CASCADE|RESTRICT|NO|ACTION|FUNCTION|RETURNS|RETURN|LANGUAGE|TRIGGER|BEFORE|FOR|EACH|ROW|EXECUTE|NEW)\b/g;

/** Comentario, texto, nombre de un dato y palabra, en el mismo orden que en SQL. */
const PIEZAS_JS =
  /(\/\/[^\n]*)|("(?:[^"\\]|\\.)*"(?!:))|("(?:[^"\\]|\\.)*"(?=:)|[\w$]+(?=:))|\b(db|createCollection|getCollection|createIndex|getSiblingDB|Double|NumberDecimal|NumberLong|ISODate|ObjectId|BinData|true|false|null)\b/g;

const PIEZAS: Record<Motor, RegExp> = {
  mysql: PIEZAS_MYSQL,
  mariadb: PIEZAS_MYSQL,
  postgresql: PIEZAS_SQL,
  sqlite: PIEZAS_SQL,
  sqlserver: PIEZAS_SQL,
  oracle: PIEZAS_SQL,
  mongodb: PIEZAS_JS,
};

const CLASES = ['sql-comentario', 'sql-texto', 'sql-nombre', 'sql-palabra'];

/** Colorea un script. El texto que resulta es idéntico al que recibe. */
export function resaltar(script: string, motor: Motor): ReactNode[] {
  const partes: ReactNode[] = [];
  let hasta = 0;
  for (const m of script.matchAll(PIEZAS[motor])) {
    if (m.index > hasta) partes.push(script.slice(hasta, m.index));
    const clase = CLASES[m.slice(1).findIndex((x) => x !== undefined)];
    partes.push(
      <span key={m.index} className={clase}>
        {m[0]}
      </span>,
    );
    hasta = m.index + m[0].length;
  }
  partes.push(script.slice(hasta));
  return partes;
}
