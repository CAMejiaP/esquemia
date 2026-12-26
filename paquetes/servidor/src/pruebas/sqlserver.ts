import { once } from 'node:events';
import { connect, type Socket } from 'node:net';
import {
  correr,
  FalloSql,
  MAXIMO_FILAS,
  type PlanPrueba,
  recortar,
  type Sesion,
} from '@esquemia/nucleo';
import sql from 'mssql';
import {
  type AbrirTaller,
  DemasiadasFilas,
  type DestinoPrueba,
  ESPERA_CONEXION,
  lectorDe,
  MAXIMO_AVISOS,
  MAXIMO_LEIDAS,
  PREFIJO,
  type Puesto,
} from './comun.ts';

const conectar = async (
  d: DestinoPrueba,
  base: string,
  usuario: string,
  clave: string,
  alConectar: (enchufe: Socket) => void = () => {},
) => {
  const conexion = new sql.ConnectionPool({
    server: d.servidor,
    port: d.puerto,
    user: usuario,
    password: clave,
    database: base,
    connectionTimeout: ESPERA_CONEXION,
    // Quien corta lo que tarda es el laboratorio, no el driver.
    requestTimeout: 0,
    pool: { max: 1, min: 0 },
    // El certificado lo inventó el contenedor.
    options: {
      encrypt: true,
      trustServerCertificate: true,
      serverName: 'pruebas',
      // El pool abre una conexión para probar y después otra: la que cuenta es la última.
      connector: async () => {
        const enchufe = connect(d.puerto, d.servidor);
        await once(enchufe, 'connect');
        alConectar(enchufe);
        return enchufe;
      },
    },
  } as sql.config);
  conexion.on('error', () => {});
  return conexion.connect();
};

export const tallerSqlserver: AbrirTaller = async (d) => {
  const raiz = await conectar(d, 'master', d.usuario, d.contrasena);
  return {
    async bases() {
      const { recordset } = await raiz.query<{ name: string }>(
        "SELECT name FROM sys.databases WHERE name NOT IN ('master', 'tempdb', 'model', 'msdb')",
      );
      return recordset.map((x) => x.name);
    },
    async crear(nombre, clave) {
      await raiz.batch(`CREATE DATABASE ${nombre}`);
      await raiz.batch(`ALTER DATABASE ${nombre} SET RECOVERY SIMPLE;
        ALTER DATABASE ${nombre} MODIFY FILE (NAME = ${nombre}, MAXSIZE = 512MB);
        ALTER DATABASE ${nombre} MODIFY FILE (NAME = ${nombre}_log, MAXSIZE = 512MB);
        CREATE LOGIN ${nombre} WITH PASSWORD = '${clave}', CHECK_POLICY = OFF,
          DEFAULT_DATABASE = ${nombre}`);
      // Sin ser dueña de la base, la cuenta no puede escribir copias ni archivos en el servidor.
      await raiz.batch(`USE ${nombre};
        CREATE USER ${nombre} FOR LOGIN ${nombre} WITH DEFAULT_SCHEMA = dbo;
        ALTER ROLE db_ddladmin ADD MEMBER ${nombre};
        ALTER ROLE db_datareader ADD MEMBER ${nombre};
        ALTER ROLE db_datawriter ADD MEMBER ${nombre};
        GRANT EXECUTE, REFERENCES, VIEW DEFINITION TO ${nombre};
        USE master`);
    },
    abrir: (nombre, clave) => abrir(d, nombre, clave),
    async borrar(nombre) {
      if (!nombre.startsWith(PREFIJO)) throw new Error(nombre);
      await raiz.batch(`USE master;
        IF DB_ID('${nombre}') IS NOT NULL BEGIN
          ALTER DATABASE ${nombre} SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
          DROP DATABASE ${nombre};
        END`);
      await raiz.batch(`IF SUSER_ID('${nombre}') IS NOT NULL DROP LOGIN ${nombre}`);
    },
    cerrar: () => raiz.close(),
  };
};

interface Columna {
  name: string;
  type: unknown;
}

async function abrir(d: DestinoPrueba, nombre: string, clave: string): Promise<Puesto> {
  let enchufe: Socket | undefined;
  const conexion = await conectar(d, nombre, nombre, clave, (x) => {
    enchufe = x;
  });
  let avisos: string[] = [];
  let leidas = 0;

  const enviar = (texto: string) =>
    new Promise<{ columnas: Columna[]; filas: unknown[][]; total: number }[]>((listo, falla) => {
      const tablas: { columnas: Columna[]; filas: unknown[][]; total: number }[] = [];
      let fallo: Error | undefined;
      const pedido = conexion.request();
      pedido.stream = true;
      pedido.arrayRowMode = true;
      pedido.on('recordset', (columnas) => {
        tablas.push({ columnas: columnas as unknown as Columna[], filas: [], total: 0 });
      });
      pedido.on('row', (fila) => {
        const ultima = tablas.at(-1);
        if (!ultima || fallo) return;
        if (++leidas > MAXIMO_LEIDAS) {
          fallo = new DemasiadasFilas();
          return falla(fallo);
        }
        if (ultima.total++ < MAXIMO_FILAS) ultima.filas.push(fila as unknown as unknown[]);
      });
      pedido.on('info', ({ message }) => {
        if (avisos.length < MAXIMO_AVISOS) avisos.push(message);
      });
      // El primero es la causa: los que siguen suelen ser consecuencia.
      pedido.on('error', (e) => {
        fallo ??= e;
      });
      pedido.on('done', () => (fallo ? falla(fallo) : listo(tablas)));
      pedido.batch(texto);
    });

  const sesion: Sesion = {
    async ejecutar(texto) {
      leidas = 0;
      try {
        const tablas = await enviar(texto);
        return tablas.map((t) =>
          recortar(
            t.columnas.map((x) => x.name),
            t.filas.map((fila) => fila.map((x, i) => valorDe(x, t.columnas[i]?.type))),
            t.total,
          ),
        );
      } catch (e) {
        if (!(e instanceof sql.RequestError) || e.code !== 'EREQUEST') throw e;
        const { lineNumber, procName } = e as { lineNumber?: number; procName?: string };
        const donde = procName?.split('.').at(-1);
        throw new FalloSql(e.message, {
          ...(lineNumber && { linea: lineNumber }),
          ...(donde && { donde }),
        });
      }
    },
    mensajes() {
      const suyos = avisos;
      avisos = [];
      return suyos;
    },
  };
  const lector = lectorDe('sqlserver', d, nombre, clave);
  return {
    correr: (plan) => correr(plan as PlanPrueba, sesion),
    mesa: { ejecutar: (sql) => sesion.ejecutar(sql as string), leer: lector.leer },
    leido: () => enchufe?.bytesRead ?? 0,
    soltar: () => {
      lector.cortar();
      enchufe?.destroy();
      conexion.close().catch(() => {});
    },
  };
}

/** Los valores como los escribe SQL Server, y no como los entiende JavaScript. */
function valorDe(x: unknown, tipo: unknown): unknown {
  if (typeof x === 'boolean') return x ? 1 : 0;
  if (x instanceof Date) {
    if (tipo === sql.Date) return x.toISOString().slice(0, 10);
    if (tipo === sql.Time) return x.toISOString().slice(11, 19);
  }
  return x;
}
