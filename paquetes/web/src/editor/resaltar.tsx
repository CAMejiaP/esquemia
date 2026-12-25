import type { Motor } from '@esquemia/nucleo';
import type { ReactNode } from 'react';

const PIEZAS_SQL =
  /(--[^\n]*)|('(?:[^'\\]|\\.|'')*')|(`(?:[^`]|``)*`)|\b(CREATE|TABLE|DATABASE|IF|NOT|EXISTS|USE|ALTER|ADD|PRIMARY|FOREIGN|UNIQUE|KEY|CONSTRAINT|REFERENCES|CHECK|INDEX|NULL|DEFAULT|AUTO_INCREMENT|UNSIGNED|COMMENT|ON|DELETE|UPDATE|CASCADE|RESTRICT|SET|NO|ACTION|ENGINE|CHARSET|COLLATE|CHARACTER)\b/g;

/** Aquí la barra invertida no es especial, y los nombres solo llevan comillas si hacen falta. */
const PIEZAS_POSTGRES =
  /(--[^\n]*)|('(?:[^']|'')*')|("(?:[^"]|"")*")|\b(BEGIN|COMMIT|END|CREATE|OR|REPLACE|TYPE|AS|ENUM|SCHEMA|TABLE|IF|NOT|EXISTS|SET|search_path|TO|ALTER|ADD|PRIMARY|FOREIGN|UNIQUE|KEY|CONSTRAINT|REFERENCES|CHECK|INDEX|USING|WHERE|NULL|DEFAULT|GENERATED|BY|IDENTITY|COMMENT|COLUMN|IS|ON|DELETE|UPDATE|CASCADE|RESTRICT|NO|ACTION|FUNCTION|RETURNS|RETURN|LANGUAGE|TRIGGER|BEFORE|FOR|EACH|ROW|EXECUTE|NEW)\b/g;

/** Comentario, texto, nombre de un dato y palabra, en el mismo orden que en SQL. */
const PIEZAS_JS =
  /(\/\/[^\n]*)|("(?:[^"\\]|\\.)*"(?!:))|("(?:[^"\\]|\\.)*"(?=:)|[\w$]+(?=:))|\b(db|createCollection|getCollection|createIndex|getSiblingDB|NumberDecimal|NumberLong|ISODate|ObjectId|BinData|true|false|null)\b/g;

const PIEZAS: Record<Motor, RegExp> = {
  mysql: PIEZAS_SQL,
  mariadb: PIEZAS_SQL,
  postgresql: PIEZAS_POSTGRES,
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
