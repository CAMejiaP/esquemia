import { FalloSql, type PiezaSqlite, recortar } from '@esquemia/nucleo';
import iniciar from '@sqlite.org/sqlite-wasm';
import type { BaseAqui } from './trabajar.ts';

/** Una base de SQLite nueva, que vive en la memoria de esta página. */
export async function abrirSqlite(): Promise<BaseAqui> {
  const sqlite = await iniciar();
  const { capi } = sqlite;
  const base = new sqlite.oo1.DB(':memory:');
  // Lo que se prueba no necesita abrir otros archivos.
  capi.sqlite3_limit(base, capi.SQLITE_LIMIT_ATTACHED, 0);
  return {
    async ejecutar(sql) {
      let consulta: ReturnType<typeof base.prepare> | undefined;
      try {
        consulta = base.prepare(sql);
        const columnas = consulta.columnCount ? consulta.getColumnNames() : [];
        const filas = function* (x: NonNullable<typeof consulta>) {
          while (x.step()) yield x.get([]) as unknown[];
        };
        const tabla = recortar(columnas, filas(consulta));
        return columnas.length ? [tabla] : [];
      } catch (e) {
        const posicion = consulta ? -1 : capi.sqlite3_error_offset(base);
        const mensaje = (e as Error).message.replace(/^SQLITE_\w+: sqlite3 result code \d+: /, '');
        throw new FalloSql(mensaje, posicion >= 0 ? { posicion } : {});
      } finally {
        consulta?.finalize();
      }
    },
    mensajes: () => [],
    async leer() {
      const piezas = base.exec({
        sql: 'SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY rowid',
        rowMode: 'object',
        returnValue: 'resultRows',
      });
      return { piezas: piezas as unknown as PiezaSqlite[], base: '', esquema: '' };
    },
    cerrar: () => base.close(),
  };
}
