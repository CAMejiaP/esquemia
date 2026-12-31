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
        const { message: dicho } = e as Error;
        const [, linea] = /at line (\d+)$/.exec(dicho) ?? [];
        throw new FalloSql(dicho, linea ? { linea: Number(linea) } : {});
      }
    },
    mensajes() {
      const suyos = avisos;
      avisos = [];
      // MariaDB lo dice de cada campo UNSIGNED, aunque nadie escriba ZEROFILL.
      return motor === 'mariadb' ? suyos.filter((x) => !/Zerofilling/.test(x)) : suyos;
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

/** Lo que contesta el programa que tiene el motor. Ver aparte/LEEME.md. */
type Dicho = { listo: true } | { id?: number; tablas?: Respuesta[]; error?: string };

/**
 * Abre el motor en su propio Worker: es otro programa, con otra licencia. De aquí solo sale SQL, y de
 * allá solo vuelven tablas o el error.
 */
export async function abrirAparte(motor: 'mysql' | 'mariadb', carpeta: string): Promise<BaseAqui> {
  const programa = new Worker(`${carpeta}/programa.js`, { type: 'module' });
  const esperan = new Map<number, PromiseWithResolvers<Respuesta[]>>();
  const abierto = Promise.withResolvers<void>();
  const fallar = (mensaje: string) => {
    abierto.reject(new Error(mensaje));
    for (const x of esperan.values()) x.reject(new Error(mensaje));
    esperan.clear();
  };
  programa.addEventListener('error', (e) => {
    e.preventDefault();
    fallar(e.message ?? '');
  });
  programa.addEventListener('message', ({ data }: MessageEvent<Dicho>) => {
    if ('listo' in data) return abierto.resolve();
    if (data.id === undefined) return fallar(data.error ?? '');
    const espera = esperan.get(data.id);
    esperan.delete(data.id);
    if (data.tablas) espera?.resolve(data.tablas);
    else espera?.reject(new Error(data.error));
  });
  await abierto.promise;
  let ultimo = 0;
  const enviar: Enviar = (sql) => {
    const espera = Promise.withResolvers<Respuesta[]>();
    esperan.set(++ultimo, espera);
    programa.postMessage({ id: ultimo, sql });
    return espera.promise;
  };
  return sesionMysql(motor, enviar, () => programa.terminate());
}
