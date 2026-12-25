import oracledb from 'oracledb';
import { afterAll, beforeAll } from 'vitest';

/**
 * Las sentencias de un script, cortadas como SQL*Plus: con un punto y coma al final de una línea, o
 * con una barra sola si traen PL/SQL.
 */
export function sentenciasOracle(script: string): string[] {
  const sentencias: string[] = [];
  let actual: string[] = [];
  for (const linea of script.split('\n')) {
    if (!actual.length && (!linea.trim() || /^(SET |--)/.test(linea))) continue;
    const plsql = /^(CREATE (OR REPLACE )?(TRIGGER|FUNCTION|PROCEDURE)|BEGIN)/.test(
      actual[0] ?? linea,
    );
    const barra = /^\s*\/\s*$/.test(linea);
    if (!barra) actual.push(linea);
    if (!barra && (plsql || !/;\s*$/.test(linea))) continue;
    const texto = actual.join('\n');
    sentencias.push(plsql ? texto : texto.replace(/;\s*$/, ''));
    actual = [];
  }
  if (actual.length) sentencias.push(actual.join('\n'));
  return sentencias;
}

const LIMPIAR = `BEGIN
  FOR t IN (SELECT table_name AS n FROM user_tables) LOOP
    EXECUTE IMMEDIATE 'DROP TABLE "' || t.n || '" CASCADE CONSTRAINTS PURGE';
  END LOOP;
  FOR o IN (SELECT object_type AS t, object_name AS n FROM user_objects
    WHERE object_type IN ('VIEW', 'FUNCTION', 'PROCEDURE')) LOOP
    EXECUTE IMMEDIATE 'DROP ' || o.t || ' "' || o.n || '"';
  END LOOP;
END;`;

/** Una conexión a un usuario que solo se usa para probar: cada prueba empieza borrando sus tablas. */
export function servidorOracle(direccion: string) {
  let conexion: oracledb.Connection;
  beforeAll(async () => {
    const { host, pathname, username, password } = new URL(direccion);
    conexion = await oracledb.getConnection({
      user: decodeURIComponent(username),
      password: decodeURIComponent(password),
      connectString: host + pathname,
    });
  });
  afterAll(async () => {
    await conexion?.execute(LIMPIAR);
    await conexion?.close();
  });

  /** Ejecuta un script, y devuelve lo que responde una última consulta. */
  return async (script: string, consulta: string): Promise<Record<string, unknown>[]> => {
    await conexion.execute(LIMPIAR);
    for (const sentencia of sentenciasOracle(script)) {
      const { warning } = await conexion.execute(sentencia);
      // Un disparador con errores se crea igual.
      if (warning) throw new Error(`${warning.message}: ${sentencia}`);
    }
    const { rows } = await conexion.execute(
      consulta,
      {},
      {
        outFormat: oracledb.OUT_FORMAT_OBJECT,
        fetchTypeHandler: ({ dbType }) =>
          dbType === oracledb.DB_TYPE_CLOB || dbType === oracledb.DB_TYPE_NCLOB
            ? { type: oracledb.STRING }
            : undefined,
      },
    );
    return (rows as Record<string, unknown>[] | undefined) ?? [];
  };
}
