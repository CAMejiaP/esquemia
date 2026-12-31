import type { LecturaCodigo } from '@esquemia/nucleo/revisar';
import { modeloSqlserver } from '@esquemia/nucleo/revisar';
import { initMssqlParser, parse } from 'mssql-parser/browser';

/**
 * ScriptDom, el analizador de T-SQL que publica Microsoft. Corre en la página, y solo lee: no tiene
 * una base ni ejecuta nada.
 */
export async function abrirSqlserver(carpeta: string): Promise<(sql: string) => LecturaCodigo> {
  await initMssqlParser({ assetsPath: carpeta });
  return (sql) => {
    const { ast, errors } = parse(sql);
    const errores = errors.map((x) => ({
      mensaje: x.message,
      linea: x.line,
      ...(typeof x.offset === 'number' && { desde: x.offset }),
    }));
    return { errores, modelo: errores.length ? null : modeloSqlserver(ast, sql) };
  };
}
