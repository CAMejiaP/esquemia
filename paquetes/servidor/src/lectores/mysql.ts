import { type Lectura, leerEsquemaMysql } from '@esquemia/nucleo';
import { createConnection, type RowDataPacket } from 'mysql2/promise';
import {
  type Destino,
  EnchufeFijo,
  ESPERA_CONEXION,
  ESPERA_CONSULTA,
  limitarTablas,
  opcionesTls,
} from './comun.ts';

/** MySQL y MariaDB escriben ellos mismos el CREATE TABLE de cada tabla. */
export async function leerMysql(
  d: Destino,
  alCerrar: (cerrar: () => unknown) => void,
): Promise<Lectura> {
  const ssl = opcionesTls(d);
  const enchufe = new EnchufeFijo(d);
  const abierta = createConnection({
    host: d.servidor,
    port: d.puerto,
    stream: () => enchufe.connect(),
    user: d.usuario,
    password: d.contrasena,
    database: d.base,
    connectTimeout: ESPERA_CONEXION,
    // Sin esto, un servidor malicioso podría pedir que se le envíe un archivo de este equipo.
    flags: ['-LOCAL_FILES'],
    infileStreamFactory: () => {
      throw new Error('LOCAL INFILE');
    },
    supportBigNumbers: true,
    dateStrings: true,
    ...(ssl && { ssl: { ...ssl, verifyIdentity: ssl.rejectUnauthorized } }),
  });
  alCerrar(() => enchufe.destroy());
  const conexion = await abierta;
  try {
    const consultar = async (sql: string, valores: unknown[] = []) =>
      (
        await conexion.query<RowDataPacket[]>({ sql, timeout: ESPERA_CONSULTA }, valores)
      )[0] as Record<string, string>[];
    await conexion
      .query("SET SESSION TRANSACTION READ ONLY, sql_mode = '', sql_quote_show_create = 1")
      .catch(async () => {
        await conexion.query('SET SESSION TRANSACTION READ ONLY');
        await conexion.query("SET SESSION sql_mode = '', sql_quote_show_create = 1");
      });
    return await leerEsquemaMysql(
      consultar,
      d.base,
      d.motor === 'mysql' ? 'mysql' : 'mariadb',
      limitarTablas,
    );
  } finally {
    conexion.destroy();
  }
}
