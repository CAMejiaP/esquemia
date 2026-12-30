// Analizadores que solo leen el código: no ejecutan nada ni saben qué tablas hay.
export interface Error1 {
  linea: number;
  mensaje: string;
}
export type Analizador = (sql: string) => Promise<Error1[]> | Error1[];
const P = process.env.ANALIZADORES ?? '/tmp/lab/p3/node_modules';

/** ScriptDom, el analizador de T-SQL que publica Microsoft, compilado a WebAssembly. */
async function tsql(): Promise<Analizador> {
  const m = await import(`${P}/mssql-parser/dist/browser.js`);
  // Es la versión del navegador: fuera de uno, hay que darle una dirección.
  (globalThis as { location?: unknown }).location ??= { href: 'file:///' };
  await m.initMssqlParser({ assetsPath: `${P}/mssql-parser/assets/wasm` });
  return (sql) =>
    m.parse(sql).errors.map((e: Record<string, unknown>) => ({
      linea: Number(e.line ?? e.Line),
      mensaje: String(e.message ?? e.Message),
    }));
}

/** La gramática abierta de PL/SQL de ANTLR. */
async function plsql(): Promise<Analizador> {
  const m = await import(`${P}/@griffithswaite/ts-plsql-parser/build/index.js`);
  return (sql) => {
    const errores: Error1[] = [];
    const parser = m.getParserFromInput(`${sql.trimEnd()}\n`);
    const oye = {
      syntaxError: (_: unknown, __: unknown, linea: number, ___: number, mensaje: string) =>
        errores.push({ linea, mensaje }),
      reportAmbiguity() {},
      reportAttemptingFullContext() {},
      reportContextSensitivity() {},
    };
    for (const x of [parser, parser._input.tokenSource]) {
      x.removeErrorListeners();
      x.addErrorListener(oye);
    }
    parser.sql_script();
    return errores;
  };
}
export const ANALIZADORES: Record<string, () => Promise<Analizador>> = {
  sqlserver: tsql,
  oracle: plsql,
};
