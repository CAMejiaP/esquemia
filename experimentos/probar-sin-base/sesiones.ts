// Una base vacía por caso. Las del navegador y las reales dan lo mismo: una `Sesion`.
import { FalloSql, recortar, type Sesion } from '../../paquetes/nucleo/src/index.ts';

export type Abierta = Sesion & { cerrar(): Promise<unknown> };
export interface Fuente {
  abrir(): Promise<Abierta>;
}
const PAQUETES = process.env.PAQUETES ?? '/tmp/lab/pk';
const MARIADB = process.env.MARIADB_WASM ?? '/tmp/lab/ma/node_modules/@adrianfalleiro/mariadb-wasm';
type Tablas = { c: string[]; f: unknown[][] }[];
type Campo = { name: string };
type Fila = Record<string, unknown>;
let numero = 0;

function sesionMysql(enviar: (sql: string) => Promise<Tablas>): Sesion {
  let avisos: string[] = [];
  return {
    async ejecutar(sql) {
      try {
        const t = await enviar(sql);
        for (const [n, , m] of (await enviar('SHOW WARNINGS'))[0]?.f ?? [])
          avisos.push(`${n}: ${m}`);
        return t.map((y) => recortar(y.c, y.f));
      } catch (e) {
        const m = (e as { sqlMessage?: string }).sqlMessage ?? (e as Error).message;
        const l = /at line (\d+)$/.exec(m)?.[1];
        throw new FalloSql(m, l ? { linea: Number(l) } : {});
      }
    },
    mensajes: () => {
      const y = avisos;
      avisos = [];
      return y;
    },
  };
}

const enBases = (enviar: (sql: string) => Promise<Tablas>): Fuente => ({
  async abrir() {
    const base = `caso_${numero++}`;
    await enviar(`CREATE DATABASE ${base} CHARACTER SET utf8mb4`);
    await enviar(`USE ${base}`);
    return { ...sesionMysql(enviar), cerrar: () => enviar(`DROP DATABASE ${base}`) };
  },
});

export async function mysqlReal(uri: string): Promise<Fuente> {
  const { createConnection } = await import('mysql2');
  const x = createConnection({
    uri,
    allowPublicKeyRetrieval: true,
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
  });
  return enBases(
    (sql) =>
      new Promise((si, no) => {
        const t: Tablas = [];
        const q = x.query({ sql, rowsAsArray: true });
        q.on('error', no);
        q.on('fields', (c) => Array.isArray(c) && t.push({ c: c.map((y) => y.name), f: [] }));
        q.on('result', (f) => Array.isArray(f) && t.at(-1)?.f.push(f));
        q.on('end', () => si(t));
      }),
  );
}

const una = (f: Fila[], k: Campo[]) => ({
  c: k.map((x) => x.name),
  f: f.map((x) => k.map((y) => x[y.name])),
});

export async function mysqlWasm(): Promise<Fuente> {
  const { MySQL } = await import(`${PAQUETES}/mysql-wasm/package/src/index.mjs`);
  const db = await MySQL.create();
  // Sin esto compara los textos sueltos letra por letra: 'a' = 'A' da falso.
  await db.query('SET collation_connection = utf8mb4_0900_ai_ci');
  // `exec` acepta varias sentencias juntas y cuenta las líneas distinto; `query` da solo una tabla.
  const varias = /^\s*(CALL|SHOW)\b/i;
  return enBases(async (sql) =>
    (
      (varias.test(sql) ? await db.exec(sql) : [await db.query(sql)]) as {
        fields: Campo[];
        rows: Fila[];
      }[]
    )
      .filter((y) => y.fields.length)
      .map((y) => una(y.rows, y.fields)),
  );
}

export async function mariadbWasm(): Promise<Fuente> {
  const { createServer } = await import(`${MARIADB}/lib/node/index.js`);
  const { createConnection } = await import(`${MARIADB}/lib/node/mysql2.js`);
  const db = await createConnection({ server: await createServer() });
  return enBases(async (sql) => {
    const [filas, campos] = (await db.query(sql)) as [
      unknown[],
      (Campo | Campo[] | undefined)[] | undefined,
    ];
    if (!campos) return [];
    if (campos.some((x) => !x || Array.isArray(x))) {
      return campos.flatMap((k, i) => (Array.isArray(k) ? [una(filas[i] as Fila[], k)] : []));
    }
    return [una(filas as Fila[], campos as Campo[])];
  });
}

type Destino = { config: object; soltar(): Promise<unknown> };

export async function bitsql(): Promise<Fuente> {
  const { default: emulador } = await import(`${PAQUETES}/bitsql/package/dist/index.js`);
  return deMssql(async () => {
    const s = await emulador.start({ databases: ['app'] });
    return { config: s.mssql('app'), soltar: () => s.stop() };
  });
}

export async function sqlserverReal(direccion: string): Promise<Fuente> {
  const { default: mssql } = await import('mssql');
  const u = new URL(direccion);
  const de = (database: string) => ({
    server: u.hostname,
    port: Number(u.port),
    user: u.username,
    password: u.password,
    database,
    options: { encrypt: true, trustServerCertificate: true },
  });
  const raiz = await new mssql.ConnectionPool(de('master')).connect();
  return deMssql(async () => {
    const base = `caso_${process.pid}_${numero++}`;
    await raiz.batch(`CREATE DATABASE ${base}`);
    return {
      config: de(base),
      soltar: () =>
        raiz.batch(
          `ALTER DATABASE ${base} SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE ${base}`,
        ),
    };
  });
}

function deMssql(nueva: () => Promise<Destino>): Fuente {
  return {
    async abrir() {
      const { default: mssql } = await import('mssql');
      const s = await nueva();
      const x = await new mssql.ConnectionPool({
        ...s.config,
        requestTimeout: 15000,
        pool: { max: 1, min: 0 },
      } as never).connect();
      let avisos: string[] = [];
      return {
        ejecutar: (sql) =>
          new Promise((si, no) => {
            const t: Tablas = [];
            let fallo: Error | undefined;
            const p = x.request();
            p.stream = true;
            p.arrayRowMode = true;
            p.on('recordset', (c) => {
              t.push({ c: (c as unknown as Campo[]).map((y) => y.name), f: [] });
            });
            p.on('row', (f) => {
              t.at(-1)?.f.push(
                (f as unknown as unknown[]).map((v) => (typeof v === 'boolean' ? Number(v) : v)),
              );
            });
            p.on('info', ({ message }) => avisos.push(message));
            p.on('error', (e) => {
              fallo ??= e;
            });
            p.on('done', () => {
              if (!fallo) return si(t.map((y) => recortar(y.c, y.f)));
              const { lineNumber, procName, message } = fallo as Error & {
                lineNumber?: number;
                procName?: string;
              };
              const donde = procName?.split('.').at(-1);
              no(
                new FalloSql(message, {
                  ...(lineNumber && { linea: lineNumber }),
                  ...(donde && { donde }),
                }),
              );
            });
            p.batch(sql);
          }),
        mensajes: () => {
          const y = avisos;
          avisos = [];
          return y;
        },
        async cerrar() {
          await x.close();
          await s.soltar();
        },
      };
    },
  };
}
