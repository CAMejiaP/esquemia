import { type Lectura, leerEsquemaPostgres, tr } from '@esquemia/nucleo';
import pg from 'pg';
import {
  type Destino,
  EnchufeFijo,
  ErrorBase,
  ESPERA_CONEXION,
  ESPERA_CONSULTA,
  limitarTablas,
  opcionesTls,
} from './comun.ts';

export async function leerPostgres(
  d: Destino,
  alCerrar: (cerrar: () => unknown) => void,
): Promise<Lectura> {
  const enchufe = new EnchufeFijo(d);
  alCerrar(() => enchufe.destroy());
  const cliente = new pg.Client({
    host: d.servidor,
    port: d.puerto,
    stream: () => enchufe,
    user: d.usuario,
    password: d.contrasena,
    database: d.base,
    connectionTimeoutMillis: ESPERA_CONEXION,
    query_timeout: ESPERA_CONSULTA,
    statement_timeout: ESPERA_CONSULTA,
    options: '-c default_transaction_read_only=on',
    ssl: opcionesTls(d) ?? false,
  });
  // Si el servidor corta la conexión, falla la consulta: no hace falta caer con ella.
  cliente.on('error', () => {});
  await cliente.connect();
  const esquema = d.esquema || 'public';
  try {
    const script = await leerEsquemaPostgres(
      async <T extends object>(sql: string, valores: string[]) =>
        (await cliente.query<T>(sql, valores)).rows,
      esquema,
      limitarTablas,
    );
    if (script === null) {
      throw new ErrorBase(tr('Esa base no tiene el esquema {esquema}.', { esquema }));
    }
    return { script, base: d.base, esquema };
  } finally {
    enchufe.destroy();
  }
}
