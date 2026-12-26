import {
  cabeceraDe,
  correr,
  FalloSql,
  guardadoOracle,
  MAXIMO_FILAS,
  type PlanPrueba,
  piezasDeCodigo,
  recortar,
  type Sesion,
  type TablaResultado,
} from '@esquemia/nucleo';
import oracledb from 'oracledb';
import {
  type AbrirTaller,
  DemasiadasFilas,
  type DestinoPrueba,
  ESPERA_CONEXION,
  lectorDe,
  MAXIMO_LEIDAS,
  MAXIMO_LEIDO,
  PREFIJO,
  type Puesto,
} from './comun.ts';

const conectar = (d: DestinoPrueba, usuario: string, clave: string) =>
  oracledb.getConnection({
    user: usuario,
    password: clave,
    connectString: `${d.servidor}:${d.puerto}/${d.base ?? 'FREEPDB1'}`,
    transportConnectTimeout: ESPERA_CONEXION / 1000,
    connectTimeout: ESPERA_CONEXION / 1000,
    expireTime: 0,
  });

const PERMISOS = ['SESSION', 'TABLE', 'VIEW', 'PROCEDURE', 'TRIGGER', 'SEQUENCE', 'TYPE'];

export const tallerOracle: AbrirTaller = async (d) => {
  const raiz = await conectar(d, d.usuario, d.contrasena);
  const consultar = async (sql: string, valores: Record<string, string> = {}) =>
    ((await raiz.execute(sql, valores)).rows ?? []) as string[][];
  return {
    // En Oracle, cada cuenta es una base.
    async bases() {
      const filas = await consultar(
        "SELECT username FROM dba_users WHERE oracle_maintained = 'N' AND username <> 'PDBADMIN'",
      );
      return filas.map(([x = '']) => x.toLowerCase());
    },
    async crear(nombre, clave) {
      const [[espacio] = []] = await consultar(
        `SELECT property_value FROM database_properties
         WHERE property_name = 'DEFAULT_PERMANENT_TABLESPACE'`,
      );
      await raiz.execute(
        `CREATE USER ${nombre} IDENTIFIED BY "${clave}" QUOTA 256M ON "${espacio}"`,
      );
      await raiz.execute(`GRANT ${PERMISOS.map((x) => `CREATE ${x}`).join(', ')} TO ${nombre}`);
    },
    abrir: (nombre, clave) => abrir(d, nombre, clave),
    async borrar(nombre) {
      if (!nombre.startsWith(PREFIJO)) throw new Error(nombre);
      const usuario = nombre.toUpperCase();
      for (let intento = 0; ; intento++) {
        const suyas = await consultar(
          `SELECT sid || ',' || serial# FROM v$session WHERE username = :usuario`,
          { usuario },
        );
        for (const [cual] of suyas) {
          // El error de «ya la marqué» el driver lo toma como propio, y cerraría esta conexión.
          await raiz.execute(
            `BEGIN
               EXECUTE IMMEDIATE 'ALTER SYSTEM DISCONNECT SESSION ''${cual}'' IMMEDIATE';
             EXCEPTION WHEN OTHERS THEN NULL;
             END;`,
          );
        }
        try {
          await raiz.execute(`DROP USER ${nombre} CASCADE`);
          return;
        } catch (e) {
          const { errorNum } = e as { errorNum?: number };
          if (errorNum === 1918) return;
          // Una sesión recién cortada tarda un momento en irse.
          if (errorNum !== 1940 || intento >= 20) throw e;
          await new Promise((listo) => setTimeout(listo, 250));
        }
      }
    },
    cerrar: () => raiz.close({ drop: true }),
  };
};

const dos = (n: number) => String(n).padStart(2, '0');
/** Oracle da las fechas en la hora de este equipo. */
const fecha = (x: Date | null) =>
  x &&
  `${x.getFullYear()}-${dos(x.getMonth() + 1)}-${dos(x.getDate())} ${dos(x.getHours())}:${dos(x.getMinutes())}:${dos(x.getSeconds())}`;

const LARGOS: unknown[] = [oracledb.DB_TYPE_CLOB, oracledb.DB_TYPE_NCLOB, oracledb.DB_TYPE_BLOB];

const alLeer = ({ dbType }: oracledb.Metadata<unknown>): oracledb.FetchTypeResponse | undefined => {
  if (dbType === oracledb.DB_TYPE_NUMBER) return { type: oracledb.STRING };
  if (dbType === oracledb.DB_TYPE_DATE || /^DB_TYPE_TIMESTAMP/.test(nombreTipo(dbType))) {
    return { converter: fecha as unknown as typeof oracledb.converter };
  }
  return undefined;
};
const nombreTipo = (tipo: unknown) => String((tipo as { name?: string } | undefined)?.name ?? '');

/** Los tipos del driver todavía no traen `getData` con un pedazo. */
interface Largo {
  type: unknown;
  length: number;
  getData(desde: number, cuanto: number): Promise<unknown>;
}
const esLargo = (x: unknown): x is Largo =>
  typeof x === 'object' && x !== null && 'getData' in x && 'length' in x;

async function abrir(d: DestinoPrueba, nombre: string, clave: string): Promise<Puesto> {
  const conexion = await conectar(d, nombre, clave);
  await conexion.execute('BEGIN DBMS_OUTPUT.ENABLE(200000); END;');
  let avisos: string[] = [];
  let leidas = 0;
  let letras = 0;

  const vaciar = async (dado: oracledb.ResultSet<unknown>): Promise<TablaResultado> => {
    const columnas = dado.metaData.map((x) => x.name);
    const filas: unknown[][] = [];
    let total = 0;
    for (;;) {
      const tanda = (await dado.getRows(100)) as unknown[][];
      if (!tanda.length) break;
      leidas += tanda.length;
      if (leidas > MAXIMO_LEIDAS) throw new DemasiadasFilas();
      for (const fila of tanda) {
        if (total++ >= MAXIMO_FILAS) continue;
        const suya = await Promise.all(fila.map(pedazo));
        for (const x of suya) letras += typeof x === 'string' ? x.length : 0;
        if (letras > MAXIMO_LEIDO) throw new DemasiadasFilas();
        filas.push(suya);
      }
    }
    await dado.close();
    return recortar(columnas, filas, total);
  };

  /** De un texto largo solo hace falta el principio. */
  const pedazo = async (x: unknown) => {
    if (!esLargo(x)) return x;
    return LARGOS.includes(x.type) && x.length ? x.getData(1, Math.min(x.length, 3000)) : '';
  };

  const escuchar = async () => {
    const { outBinds } = await conexion.execute<{ lineas: string[] }>(
      'BEGIN DBMS_OUTPUT.GET_LINES(:lineas, :cuantas); END;',
      {
        lineas: {
          dir: oracledb.BIND_OUT,
          type: oracledb.STRING,
          maxSize: 32767,
          maxArraySize: 200,
        },
        cuantas: { dir: oracledb.BIND_INOUT, type: oracledb.NUMBER, val: 200 },
      } as oracledb.BindParameters,
    );
    // El último siempre llega vacío.
    avisos.push(...(outBinds?.lineas ?? []).filter((x) => x !== null));
  };

  const sesion: Sesion = {
    async ejecutar(sql) {
      leidas = 0;
      letras = 0;
      try {
        const dado = await conexion.execute(
          sql,
          {},
          {
            autoCommit: true,
            resultSet: true,
            outFormat: oracledb.OUT_FORMAT_ARRAY,
            fetchTypeHandler: alLeer,
            keepInStmtCache: false,
          },
        );
        if (dado.warning) throw await deCompilar(conexion, sql, dado.warning.message);
        const tablas: TablaResultado[] = [];
        if (dado.resultSet) tablas.push(await vaciar(dado.resultSet));
        for (const x of dado.implicitResults ?? []) {
          tablas.push(await vaciar(x as oracledb.ResultSet<unknown>));
        }
        await escuchar();
        return tablas;
      } catch (e) {
        const { errorNum, message, offset } = e as oracledb.DBError;
        if (!errorNum) throw e;
        await escuchar().catch(() => {});
        throw deEjecutar(message, offset);
      }
    },
    mensajes() {
      const suyos = avisos;
      avisos = [];
      return suyos;
    },
  };
  const lector = lectorDe('oracle', d, nombre, clave);
  return {
    correr: (plan) => correr(plan as PlanPrueba, sesion),
    mesa: { ejecutar: (sql) => sesion.ejecutar(sql as string), leer: lector.leer },
    leido: () => 0,
    soltar: () => {
      lector.cortar();
      conexion.close({ drop: true }).catch(() => {});
    },
  };
}

/** Oracle crea lo que no compila, y solo después se le pregunta qué tenía. */
async function deCompilar(conexion: oracledb.Connection, sql: string, aviso: string) {
  // Con una comilla abierta el texto no se puede partir en sentencias, y aquí solo hay una.
  const cabecera = cabeceraDe([...piezasDeCodigo('oracle', sql)]);
  const { rows = [] } = await conexion.execute<[number, string]>(
    `SELECT line, text FROM user_errors WHERE name = :nombre AND attribute = 'ERROR'
     ORDER BY sequence`,
    { nombre: guardadoOracle(cabecera?.nombre ?? '') },
  );
  // Cada error arrastra otro que solo dice que se saltó la sentencia.
  const causas = rows.filter(([, texto]) => !/ignored\s*$/.test(texto));
  const [primera] = causas;
  return primera
    ? new FalloSql(causas.map(([, texto]) => texto.trim()).join('\n'), {
        linea: primera[0],
        ...(cabecera && { donde: cabecera.nombre }),
      })
    : new FalloSql(aviso);
}

function deEjecutar(mensaje: string, posicion: number | undefined): FalloSql {
  const [, donde, linea] = /ORA-06512: at "[^"]*?\.?([^".]+)", line (\d+)/.exec(mensaje) ?? [];
  const [, suya] = /ORA-06550: line (\d+)/.exec(mensaje) ?? [];
  const [, bloque] = /ORA-06512: at line (\d+)/.exec(mensaje) ?? [];
  const limpio = mensaje
    .split('\n')
    .filter((x) => !/^(ORA-0651[02]:|ORA-04088:|Help:)|Statement ignored$/.test(x.trim()))
    .join('\n')
    .trim();
  const texto = limpio || mensaje;
  if (donde) return new FalloSql(texto, { donde, linea: Number(linea) });
  if (suya ?? bloque) return new FalloSql(texto, { linea: Number(suya ?? bloque) });
  return new FalloSql(texto, posicion ? { posicion } : {});
}
