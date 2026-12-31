import { type LecturaCodigo, modeloOracle, type NodoPlsql } from '@esquemia/nucleo/revisar';
import { getParserFromInput } from '@griffithswaite/ts-plsql-parser';

/** Lo que se usa del árbol de ANTLR: los tipos del paquete no dicen todo. */
interface Contexto {
  ruleIndex?: number;
  children?: Contexto[] | null;
  symbol?: { start: number; stop: number; text: string; type: number };
}

/** La gramática abierta de PL/SQL de ANTLR. Solo lee: no tiene una base ni ejecuta nada. */
export function abrirOracle(): (sql: string) => LecturaCodigo {
  return (sql) => {
    const errores: LecturaCodigo['errores'] = [];
    const parser = getParserFromInput(`${sql.trimEnd()}\n`) as unknown as {
      sql_script(): Contexto;
      ruleNames: string[];
      _input: { tokenSource: Escucha };
    } & Escucha;
    interface Escucha {
      removeErrorListeners(): void;
      addErrorListener(x: object): void;
    }
    const oye = {
      syntaxError(
        _: unknown,
        señalado: { start?: number } | null,
        linea: number,
        __: number,
        mensaje: string,
      ) {
        const desde = señalado?.start;
        errores.push({
          mensaje,
          linea,
          ...(typeof desde === 'number' && desde >= 0 && desde < sql.length && { desde }),
        });
      },
      reportAmbiguity() {},
      reportAttemptingFullContext() {},
      reportContextSensitivity() {},
    };
    for (const x of [parser, parser._input.tokenSource]) {
      x.removeErrorListeners();
      x.addErrorListener(oye);
    }
    const arbol = parser.sql_script();
    // La gramática no conoce MATCH_RECOGNIZE: no es un error, solo no se puede leer.
    if (errores.length && /\bMATCH_RECOGNIZE\b/i.test(sql)) return { errores: [], modelo: null };
    if (errores.length) return { errores, modelo: null };
    return { errores, modelo: modeloOracle(nodo(arbol, parser.ruleNames)) };
  };
}

function nodo(x: Contexto, reglas: readonly string[]): NodoPlsql {
  if (x.symbol) {
    const { start, stop, text } = x.symbol;
    return { regla: '', texto: text, hijos: [], desde: start, hasta: stop + 1 };
  }
  const hijos = (x.children ?? []).map((y) => nodo(y, reglas));
  return {
    regla: reglas[x.ruleIndex ?? -1] ?? '?',
    texto: '',
    hijos,
    desde: hijos[0]?.desde ?? -1,
    hasta: hijos.at(-1)?.hasta ?? -1,
  };
}
