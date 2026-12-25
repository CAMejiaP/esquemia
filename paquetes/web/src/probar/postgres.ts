import { PGlite, types } from '@electric-sql/pglite';
import { FalloSql, recortar, type Sesion } from '@esquemia/nucleo';

/** Los valores llegan como los escribe PostgreSQL, sin pasar por los tipos de JavaScript. */
const TAL_CUAL = Object.fromEntries(
  Object.values(types)
    .filter((x) => typeof x === 'number')
    .map((oid) => [oid, (valor: string) => valor]),
);

interface ErrorPostgres {
  message: string;
  detail?: string;
  hint?: string;
  position?: string;
  where?: string;
}

const EN_RUTINA = /PL\/pgSQL function (?:"([^"]+)"|([^\s("]+))(?:\([^)]*\))? (?:near )?line (\d+)/;

function fallo(e: unknown): FalloSql {
  const { message, detail, hint, position, where } = e as ErrorPostgres;
  const [, citado, suelto, linea] = EN_RUTINA.exec(where ?? '') ?? [];
  const donde = (citado ?? suelto)?.split('.').at(-1);
  return new FalloSql([message, detail, hint].filter(Boolean).join('\n'), {
    ...(donde && donde !== 'inline_code_block'
      ? { donde, linea: Number(linea) }
      : position && { posicion: Number(position) - 1 }),
  });
}

/** Una base de PostgreSQL nueva, que vive en la memoria de esta página. */
export async function abrirPostgres(): Promise<Sesion & { cerrar(): Promise<void> }> {
  const base = await PGlite.create({ parsers: TAL_CUAL });
  let avisos: string[] = [];
  return {
    async ejecutar(sql) {
      try {
        const dadas = await base.exec(sql, {
          rowMode: 'array',
          // Un ciclo puede decir lo mismo un millón de veces.
          onNotice: ({ message }) => {
            if (avisos.length < 1000) avisos.push(message ?? '');
          },
        });
        return dadas
          .filter((x) => x.fields.length)
          .map((x) =>
            recortar(
              x.fields.map((f) => f.name),
              x.rows as unknown as unknown[][],
            ),
          );
      } catch (e) {
        throw fallo(e);
      }
    },
    mensajes() {
      const dichos = avisos;
      avisos = [];
      return dichos;
    },
    cerrar: () => base.close(),
  };
}
