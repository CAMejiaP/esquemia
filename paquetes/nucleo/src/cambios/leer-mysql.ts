import type { Lectura } from '../conexion.ts';
import { Redactor } from './redactor.ts';

/** Ejecuta una consulta y devuelve sus filas, cada una con los nombres de sus columnas. */
export type ConsultarMysql = (sql: string, valores?: string[]) => Promise<Record<string, string>[]>;

const citar = (nombre: string) => `\`${nombre.replaceAll('`', '``')}\``;

/** En qué columna viene el texto de cada cosa. */
const TEXTOS: Record<string, string> = {
  VIEW: 'Create View',
  FUNCTION: 'Create Function',
  PROCEDURE: 'Create Procedure',
  TRIGGER: 'SQL Original Statement',
};

/** El cuerpo de una rutina tiene sus propios puntos y comas. */
function conDelimitador(sql: string): string {
  let fin = '$$';
  for (let n = 1; sql.includes(fin); n++) fin = `$fin${n}$`;
  return `DELIMITER ${fin}\n${sql}\n${fin}\nDELIMITER ;`;
}

/**
 * La estructura de una base de MySQL o MariaDB, que escriben ellos mismos el CREATE TABLE de cada
 * tabla. Antes, quien llama deja `sql_mode` vacío y `sql_quote_show_create` encendido.
 */
export async function leerEsquemaMysql(
  consultar: ConsultarMysql,
  base: string,
  motor: 'mysql' | 'mariadb',
  alContar: (tablas: number) => void = () => {},
): Promise<Lectura> {
  const [ajustes] = await consultar(
    'SELECT @@lower_case_table_names AS minusculas, VERSION() AS version',
  );
  const [fechas] = await consultar(
    `SHOW VARIABLES LIKE 'explicit_defaults_for_timestamp'`,
    // El que corre en el navegador no tiene performance_schema, de donde sale esa lista.
  ).catch(() => consultar('SELECT @@explicit_defaults_for_timestamp AS Value'));
  const objetos = await consultar(
    `SELECT TABLE_NAME AS nombre, TABLE_TYPE AS tipo FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME`,
    [base],
  );
  // MariaDB cuenta aparte las tablas que guardan su historial y las secuencias.
  const tablas = objetos.filter((x) => /^(BASE TABLE|SYSTEM VERSIONED)$/.test(x.tipo ?? ''));
  alContar(tablas.length);
  const redactor = new Redactor();
  for (const { nombre = '' } of tablas) {
    const [fila] = await consultar(`SHOW CREATE TABLE ${citar(base)}.${citar(nombre)}`);
    redactor.poner(`${fila?.['Create Table'] ?? ''};`);
  }
  const otros = await consultar(
    `SELECT ROUTINE_TYPE AS tipo, ROUTINE_NAME AS nombre FROM information_schema.ROUTINES
       WHERE ROUTINE_SCHEMA = ?
     UNION ALL SELECT 'TRIGGER', TRIGGER_NAME FROM information_schema.TRIGGERS
       WHERE TRIGGER_SCHEMA = ?
     UNION ALL SELECT 'EVENT', EVENT_NAME FROM information_schema.EVENTS WHERE EVENT_SCHEMA = ?`,
    [base, base, base],
  );
  const permisos = (await consultar('SHOW GRANTS')).map((x) => Object.values(x).join());
  const puede = (cual: RegExp) => permisos.some((x) => /^GRANT ALL\b/.test(x) || cual.test(x));
  const hay = (cual: RegExp) => otros.some((x) => cual.test(x.tipo ?? ''));
  const sinRutinas =
    (!hay(/^(FUNCTION|PROCEDURE)$/) && !puede(/\b(EXECUTE|SHOW_ROUTINE|SHOW CREATE ROUTINE)\b/)) ||
    (!hay(/^TRIGGER$/) && !puede(/\bTRIGGER\b/));
  // Ver cómo está hecha una vista o un trigger pide permisos que no se le piden a la cuenta: si no
  // los tiene, queda solo el nombre.
  const sinPermiso = () => [] as Record<string, string>[];
  const todos: Record<string, string>[] = [
    ...objetos.filter((x) => /VIEW/.test(x.tipo ?? '')).map((x) => ({ ...x, tipo: 'VIEW' })),
    ...otros,
  ];
  for (const { tipo = '', nombre = '' } of todos) {
    const columna = TEXTOS[tipo];
    if (!columna) {
      if (tipo === 'EVENT') redactor.poner(`CREATE EVENT ${citar(nombre)};`);
      continue;
    }
    const [fila] = await consultar(`SHOW CREATE ${tipo} ${citar(base)}.${citar(nombre)}`).catch(
      sinPermiso,
    );
    const sql = fila?.[columna];
    redactor.poner(
      sql
        ? conDelimitador(sql.replaceAll(`${citar(base)}.`, ''))
        : `CREATE ${tipo} ${citar(nombre)};`,
    );
  }
  return {
    script: redactor.texto,
    base,
    esquema: '',
    tablasEnMinusculas: Number(ajustes?.minusculas) === 1,
    ...(sinRutinas && { sinRutinas }),
    fechasSolas: /^(OFF|0)$/.test(fechas?.Value ?? ''),
    sinCondiciones: motor === 'mysql' && anteriorA(ajustes?.version ?? '', [8, 0, 16]),
  };
}

function anteriorA(version: string, minima: number[]): boolean {
  const partes = version.split(/[^\d]+/).map(Number);
  const i = minima.findIndex((x, i) => (partes[i] ?? 0) !== x);
  return i >= 0 && (partes[i] ?? 0) < (minima[i] ?? 0);
}
