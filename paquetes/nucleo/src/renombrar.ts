import type { Tabla } from './diagrama.ts';
import type { Motor } from './motor.ts';
import { nombreMysql } from './mysql.ts';
import { nombreOracle } from './oracle.ts';
import { nombrePostgres } from './postgres.ts';
import { nombreSqlite } from './sqlite.ts';
import { nombreSqlserver } from './sqlserver.ts';
import type { MotorSql } from './tipos.ts';

export const NOMBRAR: Record<MotorSql, (nombre: string) => string> = {
  mysql: (n) => nombreMysql(n),
  mariadb: (n) => nombreMysql(n),
  postgresql: (n) => nombrePostgres(n),
  sqlite: (n) => nombreSqlite(n),
  sqlserver: (n) => nombreSqlserver(n),
  oracle: (n) => nombreOracle(n),
};

const COMENTARIO = String.raw`--[^\n]*|\/\*[\s\S]*?\*\/`;
const PALABRA = String.raw`[\p{L}_][\p{L}\p{N}_$#]*`;
const ENTRE_COMILLAS = `"(?:[^"]|"")*"`;
const ENTRE_ACENTOS = String.raw`\x60(?:[^\x60]|\x60\x60)*\x60`;
const ENTRE_CORCHETES = String.raw`\[[^\]]*\]`;
const TEXTO = `'(?:[^']|'')*'`;

const PIEZAS = {
  // Aquí lo que va entre comillas dobles es un texto, y la barra se salta la letra que sigue.
  mysql: String.raw`'(?:[^'\\]|\\.|'')*'|"(?:[^"\\]|\\.|"")*"|${COMENTARIO}|(${ENTRE_ACENTOS})|(${PALABRA})`,
  postgresql: `${TEXTO}|${COMENTARIO}|(${ENTRE_COMILLAS})|(${PALABRA})`,
  otros: `${TEXTO}|${COMENTARIO}|(${ENTRE_COMILLAS}|${ENTRE_ACENTOS}|${ENTRE_CORCHETES})|(${PALABRA})`,
};

const sinCitar = (x: string) => {
  const dentro = x.slice(1, -1);
  if (x.startsWith('"')) return dentro.replaceAll('""', '"');
  return x.startsWith('[') ? dentro : dentro.replaceAll('``', '`');
};

/** Cambia los nombres que usa una sentencia o una expresión, sin tocar sus textos ni sus comentarios. */
export function conOtrosNombres(motor: MotorSql, sql: string, nombres: [string, string][]): string {
  const clave = (x: string) => (motor === 'postgresql' ? x : x.toLowerCase());
  const nuevos = new Map(nombres.map(([viejo, nuevo]) => [clave(viejo), nuevo]));
  const partes =
    motor === 'mysql' || motor === 'mariadb'
      ? PIEZAS.mysql
      : motor === 'postgresql'
        ? PIEZAS.postgresql
        : PIEZAS.otros;
  return sql.replace(
    new RegExp(partes, 'gsu'),
    (todo, citado: string | undefined, palabra: string | undefined, posicion: number) => {
      if (palabra) {
        // `lower(…)` es una función, `N'…'` un texto, y lo que sigue a `::` es un tipo.
        const funcion = /^('|\s*\()/.test(sql.slice(posicion + todo.length));
        if (funcion || sql.slice(0, posicion).trimEnd().endsWith('::')) return todo;
      }
      const nombre = citado ? sinCitar(citado) : palabra;
      if (!nombre) return todo;
      // Sin comillas, PostgreSQL lee el nombre en minúsculas.
      const cual = palabra && motor === 'postgresql' ? nombre.toLowerCase() : clave(nombre);
      const nuevo = nuevos.get(cual);
      return nuevo === undefined ? todo : NOMBRAR[motor](nuevo);
    },
  );
}

/** Las condiciones y los índices de una tabla siguen al campo cuando cambia de nombre. */
export function renombrarEnTabla(
  motor: Motor,
  t: Tabla,
  campo: string,
  viejo: string,
  nuevo: string,
): Tabla {
  if (motor === 'mongodb' || !viejo || !nuevo || viejo === nuevo) return t;
  // Si otro campo tiene uno de los dos nombres, no se sabe a cuál se refiere cada condición.
  const otros = t.campos.filter((x) => x.id !== campo).map((x) => x.nombre.toLowerCase());
  if (otros.includes(viejo.toLowerCase()) || otros.includes(nuevo.toLowerCase())) return t;
  return conExpresiones(t, (x) => conOtrosNombres(motor, x, [[viejo, nuevo]]));
}

/** Cambia lo que dicen las condiciones de una tabla y las de sus índices. */
export const conExpresiones = (t: Tabla, cambiar: (expresion: string) => string): Tabla => ({
  ...t,
  restricciones: t.restricciones.map((r) => ({ ...r, expresion: cambiar(r.expresion) })),
  indices: t.indices.map((i) =>
    i.postgres?.donde ? { ...i, postgres: { ...i.postgres, donde: cambiar(i.postgres.donde) } } : i,
  ),
});
