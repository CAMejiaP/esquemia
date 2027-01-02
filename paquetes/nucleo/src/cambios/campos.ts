import type { Campo, Tabla } from '../diagrama.ts';
import type { Motor } from '../motor.ts';
import { type Defecto, defectoSql, tipoSql as tipoMysql } from '../mysql.ts';
import { defectoOracle, tipoOracle } from '../oracle.ts';
import { conParametros, defectoPostgres } from '../postgres.ts';
import { defectoSqlite, tipoSqlite } from '../sqlite.ts';
import { defectoSqlserver, tipoSqlserver } from '../sqlserver.ts';
import type { MotorSql } from '../tipos.ts';
import { campoPostgres } from '../tipos-postgres.ts';
import { expresionCanonica, numeroCanonico, type OpcionesExpresion } from './expresion.ts';

/** Cómo escribe cada motor un campo, y cuándo dos escritos distintos quieren decir lo mismo. */

export const DEFECTOS: Record<MotorSql, (c: Campo) => Defecto> = {
  mysql: defectoSql,
  mariadb: defectoSql,
  postgresql: defectoPostgres,
  sqlite: defectoSqlite,
  sqlserver: defectoSqlserver,
  oracle: defectoOracle,
};

/** Lo que va después de DEFAULT, o vacío si no tiene. */
export function defectoDe(motor: MotorSql, c: Campo): string {
  const defecto = DEFECTOS[motor](c);
  // El revisor ya marca los que no sirven; aquí se ven tal como se escribieron.
  const sql = 'sql' in defecto ? defecto.sql : c.porDefecto === '' ? "''" : (c.porDefecto ?? '');
  return sql.replace(/^DEFAULT /, '');
}

/** El tipo del campo en SQL. En PostgreSQL, el de un `enum` se llama de otra forma en cada base. */
export function tipoDe(motor: MotorSql, c: Campo): string {
  switch (motor) {
    case 'mysql':
    case 'mariadb':
      return tipoMysql(c);
    case 'postgresql':
      return `${conParametros(c)}${campoPostgres(c).lista ? '[]' : ''}`;
    case 'sqlserver':
      return tipoSqlserver(c);
    case 'oracle':
      return tipoOracle(c);
    case 'sqlite':
      return tipoSqlite(c);
  }
}

/** Los parámetros que cada motor pone cuando no se escriben. */
const POR_OMISION: Partial<Record<MotorSql, Record<string, string>>> = {
  mysql: { DECIMAL: '10,0', CHAR: '1', BINARY: '1', BIT: '1' },
  mariadb: { DECIMAL: '10,0', CHAR: '1', BINARY: '1', BIT: '1' },
  postgresql: { char: '1', bit: '1', timestamptz: '6', timestamp: '6', time: '6', timetz: '6' },
  sqlserver: {
    decimal: '18,0',
    char: '1',
    nchar: '1',
    binary: '1',
    datetime2: '7',
    datetimeoffset: '7',
    time: '7',
  },
  oracle: { CHAR: '1', NCHAR: '1', TIMESTAMP: '6' },
};
const CON_ESCALA = /^(decimal|numeric|number)$/i;

export function tipoCanonico(motor: MotorSql, c: Campo): string {
  const base = motor === 'oracle' && c.tipo.startsWith('TIMESTAMP') ? 'TIMESTAMP' : c.tipo;
  let parametros = c.parametros.replace(/\s/g, '') || (POR_OMISION[motor]?.[base] ?? '');
  if (/^(DATETIME|TIMESTAMP|TIME)$/.test(c.tipo) && /^(mysql|mariadb)$/.test(motor)) {
    parametros = parametros.replace(/^0$/, '');
  }
  if (CON_ESCALA.test(c.tipo) && /^\d+$/.test(parametros)) parametros += ',0';
  // Lo que cambia en un tipo propio se dice una vez, en el tipo.
  const { propio, lista } = campoPostgres(c);
  if (motor === 'postgresql' && propio !== undefined)
    return JSON.stringify(['propio', propio, lista]);
  // El de un enum de SQL Server u Oracle lo da el valor más largo.
  const conLista = motor === 'postgresql' && c.tipo === 'enum';
  return conLista
    ? JSON.stringify(['enum', c.valores, campoPostgres(c).lista])
    : tipoDe(motor, { ...c, parametros });
}

const conCorchetes = (motor: Motor) => motor === 'sqlserver' || motor === 'sqlite';

export const opcionesDe = (motor: Motor): OpcionesExpresion => ({
  corchetes: conCorchetes(motor),
  exacto: motor === 'postgresql',
  barras: motor === 'mysql' || motor === 'mariadb',
  une: motor === 'sqlserver',
});

const NUMERICO = /int|dec|num|float|double|real|money|bool|bit|year/i;

export function defectoCanonico(motor: MotorSql, c: Campo): string {
  const sql = defectoDe(motor, c).trim();
  if (!sql || /^null$/i.test(sql)) return '';
  const sinCitar = /^\(*'([^']*)'\)*$/.exec(sql)?.[1];
  const { lista } = campoPostgres(c);
  if (lista && sinCitar !== undefined) {
    return sinCitar
      .toLowerCase()
      .replace(/\s*([,{}])\s*/g, '$1')
      .replaceAll('"', '');
  }
  if (/^(binary|varbinary|\w*blob|bytea)$/i.test(c.tipo)) {
    const bytes = bytesCanonicos(motor, c.tipo, sql);
    if (bytes !== null) return bytes;
  }
  if (/^(bytea|varbinary|raw|blob)$/i.test(c.tipo) && /^('\\x|0x|hextoraw)/i.test(sql)) {
    return sql.toLowerCase();
  }
  if (c.tipo === 'jsonb' && sinCitar !== undefined) {
    const json = jsonCanonico(sinCitar);
    if (json !== null) return json;
  }
  // Un CHAR no guarda los espacios del final.
  if (c.tipo === 'CHAR' && sinCitar !== undefined && /^(mysql|mariadb)$/.test(motor)) {
    return `'${sinCitar.replace(/ +$/, '')}'`;
  }
  if (c.tipo === 'interval' && sinCitar !== undefined) return intervaloCanonico(sinCitar);
  if (/^bit/i.test(c.tipo) && /^b'[01]+'$/i.test(sql)) {
    return motor === 'postgresql' ? sql.toLowerCase() : sql.replace(/^b'0*(?=[01])|'$/gi, '');
  }
  if (NUMERICO.test(c.tipo) && !lista) {
    const valor = (sinCitar ?? sql).replace(/^\((.*)\)$/s, '$1').trim();
    const logico = /^(true|false)$/i.exec(valor)?.[0].toLowerCase();
    if (logico) return logico === 'true' ? '1' : '0';
    if (/^[+-]?[\d.]+(e[+-]?\d+)?$/i.test(valor)) {
      const aproximado = /float|double|real/i.test(c.tipo);
      if (aproximado) return String(Number(valor));
      return numeroCanonico(c.tipo === 'DECIMAL' ? redondeado(valor, c.parametros) : valor);
    }
  }
  // `2026-01-31` en un campo con hora vuelve como `2026-01-31 00:00:00`.
  if (sinCitar !== undefined && /^\d{4}-\d\d-\d\d/.test(sinCitar) && /date|time/i.test(c.tipo)) {
    if (c.tipo === 'timestamptz') {
      const conZona = sinCitar
        .replace(/^(\d{4}-\d\d-\d\d)$/, '$1T00:00:00')
        .replace(' ', 'T')
        .replace(/([+-]\d\d)$/, '$1:00');
      const fecha = new Date(/T.*(Z|[+-]\d\d:\d\d)$/i.test(conZona) ? conZona : `${conZona}Z`);
      if (!Number.isNaN(fecha.getTime())) return fecha.toISOString();
    }
    return sinCitar
      .replace('T', ' ')
      .replace(/(\.\d*?)0+$/, '$1')
      .replace(/\.$/, '')
      .replace(/( \d\d:\d\d)$/, '$1:00')
      .replace(/ 00:00:00$/, '');
  }
  if (sinCitar !== undefined && /^\d\d:\d\d(:\d\d)?/.test(sinCitar) && /time/i.test(c.tipo)) {
    // PostgreSQL le pone la zona a una hora que la lleva: como al escribirla sin ella, en UTC.
    return (c.tipo === 'timetz' ? sinCitar.replace(/\+00(:00)?$|Z$/i, '') : sinCitar)
      .replace(/^(\d\d:\d\d)$/, '$1:00')
      .replace(/(\.\d*?)0+$/, '$1')
      .replace(/\.$/, '');
  }
  const alCambiar = /\s*ON UPDATE .*$/i.exec(sql)?.[0] ?? '';
  const valor = sql.slice(0, sql.length - alCambiar.length);
  const limpio = (x: string) => x.replace(/\(\s*\d+\s*\)/g, '()');
  const momento = /timestamp|datetime|date|time/i.test(c.tipo) ? limpio(valor) : valor;
  return `${momento && expresionCanonica(momento, opcionesDe(motor))}${alCambiar && ' y al cambiar'}`;
}

/** MySQL y MariaDB guardan el valor por defecto de un DECIMAL con los decimales del campo. */
function redondeado(valor: string, parametros: string): string {
  const [, signo = '', enteros = '', decimales = ''] =
    /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(valor) ?? [];
  const escala = Number(parametros.split(',')[1] ?? 0);
  if (!enteros || decimales.length <= escala) return valor;
  const sube = Number(decimales[escala]) >= 5 ? 1n : 0n;
  const cifras = String(BigInt(enteros + decimales.slice(0, escala)) + sube).padStart(
    escala + 1,
    '0',
  );
  const corte = cifras.length - escala;
  return `${signo}${cifras.slice(0, corte)}${escala ? `.${cifras.slice(corte)}` : ''}`;
}

const ESCAPES: Record<string, string> = { 0: '\0', n: '\n', r: '\r', t: '\t', b: '\b', Z: '\x1a' };

/**
 * Los bytes de un texto fijo en hexadecimal. MariaDB y PostgreSQL los devuelven así, y MySQL rellena
 * un BINARY con ceros. Nulo si es otra cosa, como una función.
 */
function bytesCanonicos(motor: MotorSql, tipo: string, sql: string): string | null {
  const deMysql = motor === 'mysql' || motor === 'mariadb';
  if (!deMysql && motor !== 'postgresql') return null;
  const limpio = sql.replace(/^\(+|\)+$/g, '');
  const enHexa = (deMysql ? /^(?:x'([\da-f]*)'|0x([\da-f]+))$/i : /^'\\x([\da-f]*)'$/i).exec(
    limpio,
  );
  const texto = (deMysql ? /^(?:_\w+)?'((?:[^'\\]|\\[\s\S]|'')*)'$/ : /^'((?:[^']|'')*)'$/).exec(
    limpio,
  );
  let hexa = (enHexa?.[1] ?? enHexa?.[2])?.toLowerCase();
  if (hexa === undefined && texto) {
    const valor = (texto[1] ?? '').replaceAll("''", "'");
    const escapado = deMysql
      ? valor.replace(/\\([\s\S])/g, (_, x: string) => ESCAPES[x] ?? x)
      : // PostgreSQL también admite `\\` y un byte en octal.
        valor.replace(/\\(\\|[0-3][0-7]{2})/g, (_, x: string) =>
          x === '\\' ? x : String.fromCharCode(Number.parseInt(x, 8)),
        );
    hexa = Array.from(new TextEncoder().encode(escapado), (n) =>
      n.toString(16).padStart(2, '0'),
    ).join('');
  }
  if (hexa === undefined) return null;
  return `bytes:${/^binary$/i.test(tipo) ? hexa.replace(/(00)+$/, '') : hexa}`;
}

/** PostgreSQL ordena las claves de un jsonb, quita las repetidas y escribe los números completos. */
function jsonCanonico(texto: string): string | null {
  const ordenar = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(ordenar);
    if (!x || typeof x !== 'object') return x;
    const pares = Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1));
    return Object.fromEntries(pares.map(([clave, valor]) => [clave, ordenar(valor)]));
  };
  try {
    JSON.parse(texto);
    // Los números van como texto: uno grande perdería cifras.
    const conNumeros = texto.replace(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi, (x) =>
      x.startsWith('"') ? x : `"\\u0000${numeroCanonico(x)}"`,
    );
    return JSON.stringify(ordenar(JSON.parse(conNumeros)));
  } catch {
    return null;
  }
}

const SEGUNDOS: Record<string, number> = {
  s: 1,
  sec: 1,
  second: 1,
  min: 60,
  minute: 60,
  hour: 3600,
};
const DIAS: Record<string, number> = { day: 1, week: 7 };
const MESES: Record<string, number> = { mon: 1, month: 1, year: 12, decade: 120 };

/** `30 minutes` y `00:30:00` son el mismo intervalo de PostgreSQL. */
function intervaloCanonico(texto: string): string {
  let [meses, dias, segundos] = [0, 0, 0];
  const resto = texto
    .toLowerCase()
    .replace(/(-?)(\d+):(\d\d)(?::(\d\d(?:\.\d+)?))?/g, (_, signo, h, m, s = 0) => {
      segundos += (signo ? -1 : 1) * (Number(h) * 3600 + Number(m) * 60 + Number(s));
      return '';
    })
    .replace(/([+-]?\d+(?:\.\d+)?)\s*([a-z]+)/g, (todo, n, unidad: string) => {
      const una = unidad.length > 1 ? unidad.replace(/s$/, '') : unidad;
      if (SEGUNDOS[una]) segundos += Number(n) * SEGUNDOS[una];
      else if (DIAS[una]) dias += Number(n) * DIAS[una];
      else if (MESES[una]) meses += Number(n) * MESES[una];
      else return todo;
      return '';
    });
  return resto.trim() ? texto.trim().toLowerCase() : `${meses} ${dias} ${segundos}`;
}

/** Quién guarda los comentarios de tablas y campos. SQLite no. En MongoDB van en el validador. */
export const guardaComentarios = (motor: Motor) => motor !== 'sqlite';

/** En Oracle, un comentario de varias líneas puede quedar en una sola: ver `enLinea`. */
export const comentarioCanonico = (motor: Motor, texto: string) =>
  motor === 'oracle' ? texto.replace(/\s+/g, ' ').trim() : texto.replaceAll('\0', '');

export const clavesDe = (t: Tabla) => t.campos.filter((c) => c.pk).map((c) => c.id);
