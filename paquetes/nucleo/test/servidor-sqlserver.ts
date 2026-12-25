import sql from 'mssql';
import { afterAll, beforeAll } from 'vitest';

/** Los scripts separan sus lotes con una línea GO, que es de sqlcmd y no del servidor. */
export const lotes = (script: string) => script.split(/^GO$/m).filter((x) => x.trim());

/** Una conexión que crea una base de paso para cada prueba. */
export function servidorSqlserver(direccion: string) {
  let conexion: sql.ConnectionPool;
  beforeAll(async () => {
    const { hostname, port, username, password } = new URL(direccion);
    conexion = await new sql.ConnectionPool({
      server: hostname,
      port: Number(port),
      user: decodeURIComponent(username),
      password: decodeURIComponent(password),
      options: { trustServerCertificate: true },
      // Las opciones que cambia un script son de su conexión.
      pool: { max: 1 },
    }).connect();
  });
  afterAll(() => conexion?.close());

  /** Ejecuta un script en una base nueva, y devuelve lo que responde una última consulta. */
  return async (script: string, consulta: string): Promise<Record<string, unknown>[]> => {
    const base = `esquemia_${crypto.randomUUID().replaceAll('-', '')}`;
    await conexion.query(`CREATE DATABASE ${base}`);
    try {
      await conexion.batch(`USE ${base}`);
      // Como sqlcmd, que lo trae apagado.
      await conexion.batch('SET QUOTED_IDENTIFIER OFF');
      for (const lote of lotes(script)) await conexion.batch(lote);
      return (await conexion.query(consulta)).recordset ?? [];
    } catch (e) {
      // Lo que dice por qué falló va antes que el último error.
      const antes = (e as { precedingErrors?: Error[] }).precedingErrors?.[0]?.message ?? '';
      throw new Error(`${antes} ${(e as Error).message}`);
    } finally {
      await conexion.batch('IF @@TRANCOUNT > 0 ROLLBACK; SET XACT_ABORT OFF');
      await conexion.batch(`USE master; DROP DATABASE ${base}`);
    }
  };
}
