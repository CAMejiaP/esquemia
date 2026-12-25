import { createConnection } from 'mysql2/promise';
import { type ContenidoDiagrama, generarMysql } from '../src/index.ts';

/** Crea las tablas en una base nueva, que borra al terminar. Devuelve cuántas quedaron. */
export async function ejecutar(direccion: string, c: ContenidoDiagrama): Promise<number> {
  const conexion = await createConnection({ uri: direccion, multipleStatements: true });
  const base = `esquemia_${crypto.randomUUID().replaceAll('-', '')}`;
  try {
    await conexion.query(`CREATE DATABASE ${base}; USE ${base}`);
    await conexion.query(generarMysql(c));
    const [filas] = await conexion.query('SHOW FULL TABLES');
    return (filas as unknown[]).length;
  } finally {
    await conexion.query(`DROP DATABASE IF EXISTS ${base}`);
    if (c.base?.crear) {
      await conexion.query('DROP DATABASE IF EXISTS ??', [c.base.nombre]).catch(() => {});
    }
    await conexion.end();
  }
}

/** Lo que responde un servidor a una consulta, en una base de paso con las tablas del diagrama. */
export async function consultar(direccion: string, c: ContenidoDiagrama, consulta: string) {
  const conexion = await createConnection({ uri: direccion, multipleStatements: true });
  const base = `esquemia_${crypto.randomUUID().replaceAll('-', '')}`;
  try {
    await conexion.query(`CREATE DATABASE ${base}; USE ${base}`);
    await conexion.query(generarMysql(c));
    const [filas] = await conexion.query(consulta);
    return filas as Record<string, unknown>[];
  } finally {
    await conexion.query(`DROP DATABASE IF EXISTS ${base}`);
    await conexion.end();
  }
}

export async function version(direccion: string): Promise<string> {
  const conexion = await createConnection({ uri: direccion });
  const [filas] = await conexion.query('SELECT VERSION() AS v').finally(() => conexion.end());
  return (filas as { v: string }[])[0]?.v ?? '';
}

export const alcanza = (actual: string, minima: string) =>
  actual.localeCompare(minima, 'en', { numeric: true }) >= 0;
