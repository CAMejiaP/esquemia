import { FalloSql, leerEsquemaMysql, recortar, tr } from '@esquemia/nucleo';
import type { BaseAqui } from './trabajar.ts';

/** Una respuesta del motor, con sus filas como listas. */
export interface Respuesta {
  columnas: string[];
  filas: unknown[][];
}
/** Manda una sentencia, y devuelve las tablas que dé. */
type Enviar = (sql: string) => Promise<Respuesta[]>;

const BASE = 'esquemia';
const texto = (x: string) => `'${x.replaceAll('\\', '\\\\').replaceAll("'", "''")}'`;

/** Una base recién creada en cualquiera de los dos. */
export async function sesionMysql(
  motor: 'mysql' | 'mariadb',
  enviar: Enviar,
  cerrar: () => unknown,
): Promise<BaseAqui> {
  await enviar(`CREATE DATABASE ${BASE} CHARACTER SET utf8mb4`);
  await enviar(`USE ${BASE}`);
  let avisos: string[] = [];
  const consultar = async (sql: string, valores: string[] = []) => {
    let i = 0;
    const [r] = await enviar(sql.replaceAll('?', () => texto(valores[i++] ?? '')));
    return (r?.filas ?? []).map((fila) =>
      Object.fromEntries(fila.map((x, j) => [r?.columnas[j] ?? '', String(x ?? '')])),
    );
  };
  return {
    async ejecutar(sql) {
      try {
        const tablas = await enviar(sql);
        const [dichos] = await enviar('SHOW WARNINGS');
        for (const [nivel, , mensaje] of dichos?.filas ?? []) avisos.push(`${nivel}: ${mensaje}`);
        for (const { columnas } of tablas) {
          const repetida = columnas.find((x, i) => columnas.indexOf(x) !== i);
          if (motor === 'mariadb' && repetida) avisos.push(dosIguales(repetida));
        }
        return tablas.map((t) => recortar(t.columnas, t.filas));
      } catch (e) {
        const { sqlMessage, message } = e as Error & { sqlMessage?: string };
        const dicho = sqlMessage ?? message;
        const [, linea] = /at line (\d+)$/.exec(dicho) ?? [];
        throw new FalloSql(dicho, linea ? { linea: Number(linea) } : {});
      }
    },
    mensajes() {
      const suyos = avisos;
      avisos = [];
      return suyos;
    },
    async leer() {
      const [antes] = await consultar('SELECT @@sql_mode AS modo');
      await enviar("SET SESSION sql_mode = '', sql_quote_show_create = 1");
      try {
        return await leerEsquemaMysql(consultar, BASE, motor);
      } finally {
        await enviar(`SET SESSION sql_mode = ${texto(antes?.modo ?? '')}`);
      }
    },
    cerrar,
  };
}

/** Este motor da cada fila con los nombres de sus campos: si dos se llaman igual, queda uno. */
const dosIguales = (nombre: string) =>
  tr('Dos campos se llaman {nombre}, y aquí se ve el mismo valor en los dos. Ponles un alias.', {
    nombre,
  });

/** Lo que se usa de mysql-wasm. */
export interface Mysql {
  query(sql: string, valores: undefined, opciones: { rowMode: 'array' }): Promise<Crudo>;
  exec(sql: string): Promise<Crudo[]>;
  close(): Promise<void>;
}
interface Crudo {
  fields: { name: string }[];
  rows: unknown[];
}

export async function conMysql(db: Mysql): Promise<BaseAqui> {
  // Sin esto compara los textos sueltos letra por letra: 'a' = 'A' da falso.
  await db.query('SET collation_connection = utf8mb4_0900_ai_ci', undefined, { rowMode: 'array' });
  return sesionMysql(
    'mysql',
    async (sql) => {
      // `exec` da todas las tablas, y cuenta las líneas distinto. `query` da solo una.
      const dadas = /^\s*(CALL|SHOW)\b/i.test(sql)
        ? await db.exec(sql)
        : [await db.query(sql, undefined, { rowMode: 'array' })];
      return dadas
        .filter((x) => x.fields.length)
        .map(({ fields, rows }) => {
          const columnas = fields.map((x) => x.name);
          return { columnas, filas: rows.map((x) => enLista(x, columnas)) };
        });
    },
    () => db.close(),
  );
}

const enLista = (fila: unknown, columnas: string[]): unknown[] =>
  Array.isArray(fila) ? fila : columnas.map((x) => (fila as Record<string, unknown>)[x]);

/** Lo que se usa de mariadb-wasm, por su lado que se parece a mysql2. */
export interface Mariadb {
  query(sql: string): Promise<unknown>;
  end(): Promise<void>;
}
type Campos = { name: string }[];

export async function conMariadb(db: Mariadb): Promise<BaseAqui> {
  const base = await sesionMysql(
    'mariadb',
    async (sql) => {
      const [filas, campos] = (await db.query(sql)) as [unknown[], (Campos | undefined)[] | Campos];
      if (!campos) return [];
      const una = (suyas: unknown, suyos: Campos) => {
        const columnas = suyos.map((x) => x.name);
        return { columnas, filas: (suyas as unknown[]).map((x) => enLista(x, columnas)) };
      };
      // Un procedimiento da varias, y al final algo que no es una tabla.
      const varias = campos.some((x) => !x || Array.isArray(x));
      if (!varias) return [una(filas, campos as Campos)];
      return campos.flatMap((x, i) => (Array.isArray(x) ? [una(filas[i], x)] : []));
    },
    () => db.end(),
  );
  // Lo dice de cada campo UNSIGNED, aunque nadie escriba ZEROFILL.
  const { mensajes } = base;
  return { ...base, mensajes: () => mensajes().filter((x) => !/Zerofilling/.test(x)) };
}

/** Van aparte, tal cual los publica su autor, y se piden solo al usarlos. Ver motores.ts. */
export async function abrirMysql(carpeta: string): Promise<BaseAqui> {
  const { MySQL } = await import(/* @vite-ignore */ `${carpeta}/src/browser.mjs`);
  return conMysql(await MySQL.create());
}

export async function abrirMariadb(carpeta: string): Promise<BaseAqui> {
  const { createConnection } = await import(/* @vite-ignore */ `${carpeta}/mysql2-driver.mjs`);
  return conMariadb(await createConnection(OPCIONES_MARIADB));
}
export const OPCIONES_MARIADB = {
  dateStrings: true,
  supportBigNumbers: true,
  bigNumberStrings: true,
};
