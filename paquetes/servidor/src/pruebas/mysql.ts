import {
  correr,
  FalloSql,
  MAXIMO_FILAS,
  type PlanPrueba,
  recortar,
  type Sesion,
} from '@esquemia/nucleo';
import { createConnection, type QueryError } from 'mysql2';
import { createConnection as conectar } from 'mysql2/promise';
import {
  type AbrirTaller,
  DemasiadasFilas,
  type DestinoPrueba,
  ESPERA_CONEXION,
  lectorDe,
  MAXIMO_LEIDAS,
  type MotorDePrueba,
  PREFIJO,
  type Puesto,
} from './comun.ts';

const opciones = (d: DestinoPrueba) => ({
  host: d.servidor,
  port: d.puerto,
  connectTimeout: ESPERA_CONEXION,
  // Sin esto, lo que se prueba podría pedir un archivo de este equipo.
  flags: ['-LOCAL_FILES'],
  infileStreamFactory: () => {
    throw new Error('LOCAL INFILE');
  },
  // MySQL cifra la contraseña con esa clave cuando no hay TLS, y la red es propia.
  allowPublicKeyRetrieval: true,
});

const taller =
  (motor: 'mysql' | 'mariadb'): AbrirTaller =>
  async (d) => {
    const raiz = await conectar({ ...opciones(d), user: d.usuario, password: d.contrasena });
    // Una conexión que se corta avisa por aquí, y sin nadie que escuche tumbaría el servidor.
    raiz.on('error', () => {});
    const consultar = async (sql: string, valores: string[] = []) =>
      (await raiz.query(sql, valores))[0] as Record<string, string | number>[];
    return {
      async bases() {
        const filas = await consultar(
          `SELECT SCHEMA_NAME AS nombre FROM information_schema.SCHEMATA
         WHERE SCHEMA_NAME NOT IN ('mysql', 'sys', 'information_schema', 'performance_schema')`,
        );
        return filas.map((x) => String(x.nombre));
      },
      async crear(nombre, clave) {
        await raiz.query(`CREATE DATABASE ${nombre} CHARACTER SET utf8mb4`);
        await raiz.query(`CREATE USER ${nombre}@'%' IDENTIFIED BY '${clave}'`);
        // En un GRANT, `_` vale por cualquier letra.
        await raiz.query(`GRANT ALL ON \`${nombre.replaceAll('_', '\\_')}\`.* TO ${nombre}@'%'`);
      },
      abrir: (nombre, clave) => abrir(motor, d, nombre, clave),
      async borrar(nombre) {
        if (!nombre.startsWith(PREFIJO)) throw new Error(nombre);
        const suyas = await consultar(
          'SELECT ID AS id FROM information_schema.PROCESSLIST WHERE USER = ?',
          [nombre],
        );
        for (const { id } of suyas) await raiz.query(`KILL ${id}`).catch(() => {});
        await raiz.query(`DROP DATABASE IF EXISTS ${nombre}`);
        await raiz.query(`DROP USER IF EXISTS ${nombre}@'%'`);
      },
      cerrar: async () => raiz.destroy(),
    };
  };

export const tallerMysql = taller('mysql');
export const tallerMariadb = taller('mariadb');

async function abrir(
  motor: MotorDePrueba,
  d: DestinoPrueba,
  nombre: string,
  clave: string,
): Promise<Puesto> {
  const conexion = createConnection({
    ...opciones(d),
    user: nombre,
    password: clave,
    database: nombre,
    // Los valores llegan como los escribe el motor.
    typeCast: (campo) => {
      if (/BLOB|STRING|GEOMETRY|BIT/.test(campo.type) && binaria(campo)) return campo.buffer();
      return campo.string();
    },
  });
  await new Promise<void>((listo, falla) => {
    conexion.connect((e) => (e ? falla(e) : listo()));
  });
  // Si el motor se cae, el driver lo dice en la conexión y no en la consulta.
  let alCaer: (e: Error) => void = () => {};
  conexion.on('error', (e) => alCaer(e));
  let avisos: string[] = [];

  const enviar = (sql: string) =>
    new Promise<{ columnas: string[]; filas: unknown[][]; total: number }[]>((listo, falla) => {
      const tablas: { columnas: string[]; filas: unknown[][]; total: number }[] = [];
      let leidas = 0;
      alCaer = falla;
      const consulta = conexion.query({ sql, rowsAsArray: true });
      consulta.on('error', falla);
      consulta.on('fields', (campos) => {
        if (Array.isArray(campos)) {
          tablas.push({ columnas: campos.map((x) => x.name), filas: [], total: 0 });
        }
      });
      consulta.on('result', (fila) => {
        const ultima = tablas.at(-1);
        if (!Array.isArray(fila) || !ultima) return;
        if (++leidas > MAXIMO_LEIDAS) {
          conexion.destroy();
          return falla(new DemasiadasFilas());
        }
        if (ultima.total++ < MAXIMO_FILAS) ultima.filas.push(fila);
      });
      consulta.on('end', () => listo(tablas));
    });

  const sesion: Sesion = {
    async ejecutar(sql) {
      try {
        const tablas = await enviar(sql);
        const [dichos] = await enviar('SHOW WARNINGS');
        for (const [nivel, , mensaje] of dichos?.filas ?? []) {
          avisos.push(`${nivel}: ${mensaje}`);
        }
        return tablas.map((t) => recortar(t.columnas, t.filas, t.total));
      } catch (e) {
        const { sqlMessage, sqlState, message } = e as QueryError & { sqlMessage?: string };
        // Los demás fallos son de la conexión, no de lo que se prueba.
        if (!sqlState) throw e;
        const [, linea] = /at line (\d+)$/.exec(sqlMessage ?? '') ?? [];
        throw new FalloSql(sqlMessage ?? message, linea ? { linea: Number(linea) } : {});
      }
    },
    mensajes() {
      const suyos = avisos;
      avisos = [];
      return suyos;
    },
  };
  const lector = lectorDe(motor, d, nombre, clave);
  return {
    correr: (plan) => correr(plan as PlanPrueba, sesion),
    mesa: { ejecutar: (sql) => sesion.ejecutar(sql as string), leer: lector.leer },
    leido: () => (conexion as unknown as { stream: { bytesRead: number } }).stream.bytesRead,
    soltar: () => {
      lector.cortar();
      conexion.destroy();
    },
  };
}

const binaria = (campo: unknown) =>
  (campo as { wrap?: { characterSet?: number }; characterSet?: number }).characterSet === 63;
