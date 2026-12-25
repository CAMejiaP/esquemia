import {
  type ContenidoDiagrama,
  type FotoBase,
  fotoDe,
  generarScript,
  type Lectura,
  type Motor,
  type MotorConConexion,
  type MotorSql,
  type PiezaSqlite,
} from '@esquemia/nucleo';
import Sqlite from 'better-sqlite3';
import { MongoClient } from 'mongodb';
import mssql from 'mssql';
import { createConnection } from 'mysql2/promise';
import oracledb from 'oracledb';
import pg from 'pg';
import { interpretar } from '../../nucleo/test/servidor-mongo.ts';
import { trozosMysql } from '../../nucleo/test/servidor-mysql.ts';
import { sentenciasOracle } from '../../nucleo/test/servidor-oracle.ts';
import { lotes } from '../../nucleo/test/servidor-sqlserver.ts';
import type { Destino } from '../src/lectores/comun.ts';
import { LECTORES } from '../src/lectores/index.ts';

/** Una base real de paso, para leerla y para ejecutar en ella los scripts de Esquemia. */
export interface BaseDePaso {
  ejecutar(script: string): Promise<void>;
  /** Una consulta, y sus filas con los nombres de sus campos en minúsculas. */
  consultar(sql: string): Promise<Record<string, unknown>[]>;
  leer(datos?: Partial<Destino>): Promise<Lectura>;
  cerrar(): Promise<unknown>;
}

const minusculas = (filas: object[]) =>
  filas.map((f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k.toLowerCase(), v])));

function destinoDe(motor: MotorConConexion, direccion: string, base: string): Destino {
  const { hostname, port, username, password } = new URL(direccion);
  return {
    motor,
    servidor: hostname,
    ip: hostname === 'localhost' ? '127.0.0.1' : hostname,
    puerto: Number(port),
    base,
    esquema: '',
    usuario: decodeURIComponent(username),
    contrasena: decodeURIComponent(password),
    cifrado: 'no',
    ca: null,
  };
}

const leerDestino = async (d: Destino) => (await LECTORES[d.motor]())(d, () => {});

type Abrir = (direccion: string, base: string) => Promise<BaseDePaso>;

const enMysql =
  (motor: 'mysql' | 'mariadb'): Abrir =>
  async (direccion, base) => {
    const conexion = await createConnection({ uri: direccion, multipleStatements: true });
    await conexion.query(`CREATE DATABASE ${base}; USE ${base}`);
    return {
      ejecutar: async (script) => {
        for (const trozo of trozosMysql(script)) await conexion.query(trozo);
      },
      consultar: async (sql) => minusculas((await conexion.query(sql))[0] as object[]),
      leer: (datos) => leerDestino({ ...destinoDe(motor, direccion, base), ...datos }),
      cerrar: async () => {
        await conexion.query(`DROP DATABASE ${base}`);
        await conexion.end();
      },
    };
  };

const ABRIR: Record<MotorConConexion | 'sqlite', Abrir> = {
  async sqlite() {
    const db = new Sqlite(':memory:');
    return {
      ejecutar: async (script) => {
        try {
          db.exec(script);
        } catch (e) {
          if (db.inTransaction) db.exec('ROLLBACK');
          throw e;
        }
      },
      consultar: async (sql) => minusculas(db.prepare(sql).all() as object[]),
      leer: async () => ({
        piezas: db
          .prepare('SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY rowid')
          .all() as PiezaSqlite[],
        base: '',
        esquema: '',
      }),
      cerrar: async () => db.close(),
    };
  },

  mysql: enMysql('mysql'),
  mariadb: enMysql('mariadb'),

  async postgresql(direccion, base) {
    const raiz = new pg.Client(direccion);
    await raiz.connect();
    await raiz.query(`CREATE DATABASE ${base}`);
    const nueva = new URL(direccion);
    nueva.pathname = base;
    const cliente = new pg.Client(String(nueva));
    await cliente.connect();
    return {
      async ejecutar(script) {
        await cliente.query(script).catch(async (e) => {
          await cliente.query('ROLLBACK');
          throw e;
        });
      },
      consultar: async (sql) => (await cliente.query(sql)).rows,
      leer: (datos) => leerDestino({ ...destinoDe('postgresql', direccion, base), ...datos }),
      async cerrar() {
        await cliente.end();
        await raiz.query(`DROP DATABASE ${base}`);
        await raiz.end();
      },
    };
  },

  async sqlserver(direccion, base) {
    const d = destinoDe('sqlserver', direccion, 'master');
    const conexion = await new mssql.ConnectionPool({
      server: d.servidor,
      port: d.puerto,
      user: d.usuario,
      password: d.contrasena,
      options: { trustServerCertificate: true },
      pool: { max: 1 },
    }).connect();
    await conexion.query(`CREATE DATABASE ${base}`);
    await conexion.batch(`USE ${base}`);
    return {
      async ejecutar(script) {
        await conexion.batch('SET QUOTED_IDENTIFIER OFF');
        try {
          for (const lote of lotes(script)) await conexion.batch(lote);
        } catch (e) {
          const antes = (e as { precedingErrors?: Error[] }).precedingErrors?.[0]?.message ?? '';
          throw new Error(`${antes} ${(e as Error).message}`);
        } finally {
          await conexion.batch('IF @@TRANCOUNT > 0 ROLLBACK; SET XACT_ABORT OFF');
        }
      },
      consultar: async (sql) => minusculas((await conexion.query(sql)).recordset ?? []),
      leer: (datos) => leerDestino({ ...d, base, ...datos }),
      async cerrar() {
        await conexion.batch(`USE master; DROP DATABASE ${base}`);
        await conexion.close();
      },
    };
  },

  async oracle(direccion) {
    const { pathname } = new URL(direccion);
    const d = destinoDe('oracle', direccion, pathname.slice(1));
    const conexion = await oracledb.getConnection({
      user: d.usuario,
      password: d.contrasena,
      connectString: `${d.ip}:${d.puerto}${pathname}`,
    });
    const limpiar = () =>
      conexion.execute(`BEGIN
        FOR o IN (SELECT object_name AS n, object_type AS t FROM user_objects
                  WHERE object_type IN ('VIEW', 'FUNCTION', 'PROCEDURE')) LOOP
          EXECUTE IMMEDIATE 'DROP ' || o.t || ' "' || o.n || '"';
        END LOOP;
        FOR t IN (SELECT table_name AS n FROM user_tables) LOOP
          EXECUTE IMMEDIATE 'DROP TABLE "' || t.n || '" CASCADE CONSTRAINTS PURGE';
        END LOOP;
      END;`);
    await limpiar();
    return {
      async ejecutar(script) {
        for (const sentencia of sentenciasOracle(script)) {
          const { warning } = await conexion.execute(sentencia).catch((e) => {
            throw new Error(`${e.message}: ${sentencia}`);
          });
          if (warning) throw new Error(`${warning.message}: ${sentencia}`);
        }
        await conexion.commit();
      },
      consultar: async (sql) =>
        minusculas(
          ((
            await conexion.execute(
              sql,
              {},
              {
                outFormat: oracledb.OUT_FORMAT_OBJECT,
                // La misma consulta trae otros campos después de cambiar la tabla.
                keepInStmtCache: false,
                fetchTypeHandler: ({ dbType }) =>
                  dbType === oracledb.DB_TYPE_CLOB || dbType === oracledb.DB_TYPE_NCLOB
                    ? { type: oracledb.STRING }
                    : dbType === oracledb.DB_TYPE_BLOB
                      ? { type: oracledb.BUFFER }
                      : undefined,
              },
            )
          ).rows ?? []) as object[],
        ),
      leer: (datos) => leerDestino({ ...d, ...datos }),
      async cerrar() {
        await limpiar();
        await conexion.close();
      },
    };
  },

  async mongodb(direccion, base) {
    const cliente = await new MongoClient(direccion).connect();
    const db = cliente.db(base);
    return {
      ejecutar: (script) => interpretar(db, script),
      consultar: async (coleccion) => db.collection(coleccion).find().toArray(),
      leer: (datos) => leerDestino({ ...destinoDe('mongodb', direccion, base), ...datos }),
      async cerrar() {
        await db.dropDatabase();
        await cliente.close();
      },
    };
  },
};

/** En Oracle, la cuenta de las pruebas no puede crear otras. */
export async function comoSistema(direccion: string) {
  const { hostname, port, password, pathname } = new URL(direccion);
  const conexion = await oracledb.getConnection({
    user: 'system',
    password: decodeURIComponent(password),
    connectString: `${hostname}:${port}${pathname}`,
  });
  return {
    async ejecutar(script: string) {
      for (const x of sentenciasOracle(script)) await conexion.execute(x);
    },
    cerrar: () => conexion.close(),
  };
}

/** Una consulta con otra cuenta. */
export async function consultarComo(
  motor: MotorSql,
  direccion: string,
  { base, esquema }: { base: string; esquema: string },
  { usuario, contrasena }: { usuario: string; contrasena: string },
  sql: string,
) {
  const { hostname: host, port, pathname } = new URL(direccion);
  const datos = { host, port: Number(port), user: usuario, password: contrasena, database: base };
  if (motor === 'postgresql') {
    const cliente = new pg.Client(datos);
    await cliente.connect();
    return cliente.query(sql).finally(() => cliente.end());
  }
  if (motor === 'sqlserver') {
    const { host: server, ...resto } = datos;
    const conexion = new mssql.ConnectionPool({
      ...resto,
      server,
      options: { trustServerCertificate: true },
    });
    await conexion.connect();
    return conexion.query(sql).finally(() => conexion.close());
  }
  if (motor === 'oracle') {
    const conexion = await oracledb.getConnection({
      user: usuario,
      password: contrasena,
      connectString: `${host}:${port}${pathname}`,
    });
    await conexion.execute(`ALTER SESSION SET CURRENT_SCHEMA = "${esquema}"`);
    return conexion.execute(sql).finally(() => conexion.close());
  }
  const ssl = motor === 'mysql' && { ssl: { rejectUnauthorized: false } };
  const conexion = await createConnection({ ...datos, ...ssl });
  return conexion.query(sql).finally(() => conexion.end());
}

/** Hace algo en una base nueva, y la borra al terminar. */
export async function enBaseDePaso(
  motor: Motor,
  direccion: string,
  hacer: (base: BaseDePaso) => Promise<void>,
) {
  const base = await ABRIR[motor](direccion, `esquemia_${crypto.randomUUID().replaceAll('-', '')}`);
  try {
    await hacer(base);
  } finally {
    await base.cerrar();
  }
}

/** Un diagrama sin lo que crea la base: las tablas van en la de paso. */
export const sinCrearBase = (c: ContenidoDiagrama): ContenidoDiagrama =>
  c.base ? { ...c, base: { ...c.base, crear: false } } : c;

export async function leerFoto(
  motor: Motor,
  base: BaseDePaso,
  diagrama: ContenidoDiagrama,
  anterior: FotoBase | null = null,
): Promise<FotoBase> {
  return fotoDe(motor, await base.leer(), 'prueba', diagrama, anterior);
}

export const crearDiagrama = (motor: Motor, base: BaseDePaso, c: ContenidoDiagrama) =>
  base.ejecutar(generarScript(motor, sinCrearBase(c)));
