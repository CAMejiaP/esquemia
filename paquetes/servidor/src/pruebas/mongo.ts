import {
  celda,
  FalloSql,
  MAXIMO_FILAS,
  type OrdenMongo,
  type PlanMongo,
  type Resultado,
  tr,
} from '@esquemia/nucleo';
import { BSON, type Db, type Document, MongoClient, MongoServerError } from 'mongodb';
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

const conectar = (d: DestinoPrueba, usuario: string, clave: string, base: string) =>
  new MongoClient(`mongodb://${d.servidor}:${d.puerto}/`, {
    ...(usuario && { auth: { username: usuario, password: clave }, authSource: base }),
    directConnection: true,
    serverSelectionTimeoutMS: ESPERA_CONEXION,
    connectTimeoutMS: ESPERA_CONEXION,
    maxPoolSize: 2,
  }).connect();

export const tallerMongo: AbrirTaller = async (d) => {
  const raiz = await conectar(d, d.usuario, d.contrasena, 'admin');
  return {
    async bases() {
      const { databases } = await raiz.db('admin').admin().listDatabases({ nameOnly: true });
      return databases.map((x) => x.name).filter((x) => !/^(admin|config|local)$/.test(x));
    },
    async crear(nombre, clave) {
      // La cuenta vive en su propia base: con ella no se entra a ninguna otra.
      await raiz.db(nombre).command({
        createUser: nombre,
        pwd: clave,
        roles: ['readWrite', 'dbAdmin'].map((role) => ({ role, db: nombre })),
      });
    },
    abrir: (nombre, clave) => abrir(d, nombre, clave),
    async borrar(nombre) {
      if (!nombre.startsWith(PREFIJO)) throw new Error(nombre);
      const base = raiz.db(nombre);
      const { inprog = [] } = await raiz
        .db('admin')
        .command({ currentOp: 1, ns: { $regex: `^${nombre}\\.` } })
        .catch(() => ({}) as Document);
      for (const { opid } of inprog) {
        await raiz
          .db('admin')
          .command({ killOp: 1, op: opid })
          .catch(() => {});
      }
      await base.command({ dropAllUsersFromDatabase: 1 });
      await base.dropDatabase();
    },
    cerrar: () => raiz.close(true),
  };
};

const MAXIMO_CAMPOS = 200;

const leer = (x: unknown) => BSON.EJSON.deserialize(x as Document) as Document;

/** Un dato como lo escribiría mongosh, en una línea. */
function escrito(x: unknown): string | null {
  if (x === null || x === undefined) return null;
  if (typeof x !== 'object') return celda(x);
  if (x instanceof Date) return celda(x);
  if (x instanceof RegExp) return celda(String(x));
  if ('_bsontype' in x) {
    const { _bsontype: tipo } = x;
    if (tipo === 'Binary') return celda((x as BSON.Binary).value());
    if (/^(ObjectId|Decimal128|Long|Int32|Double)$/.test(String(tipo))) return celda(String(x));
  }
  return celda(BSON.EJSON.stringify(sinTipos(x), { relaxed: true }));
}

/** Adentro de un objeto los identificadores, los decimales y las fechas también se leen mejor. */
function sinTipos(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(sinTipos);
  if (typeof x !== 'object' || x === null) return x;
  if (x instanceof Date || x instanceof RegExp || '_bsontype' in x) return escrito(x);
  return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, sinTipos(v)]));
}

/** El error, si es por lo que se escribió. */
const intentar = async (hacer: () => Promise<unknown>) => {
  try {
    await hacer();
    return null;
  } catch (e) {
    // Lo que rechaza el propio driver también es por lo que se escribió.
    if (!(e instanceof MongoServerError || e instanceof BSON.BSONError)) throw e;
    const { errInfo } = e as MongoServerError;
    const reglas = errInfo ? `\n${JSON.stringify(errInfo.details ?? errInfo).slice(0, 1000)}` : '';
    return e.message + reglas;
  }
};

/** Las órdenes que escribe Esquemia en sus scripts, y mirar una vista. Ninguna otra se ejecuta. */
async function ejecutarOrden(base: Db, { coleccion, orden, datos }: OrdenMongo): Promise<unknown> {
  const [uno, dos, tres] = datos;
  const suya = base.collection(coleccion || '-');
  switch (coleccion ? orden : `db.${orden}`) {
    case 'db.createCollection':
      return base.createCollection(String(uno), leer(dos ?? {}));
    case 'db.createView':
      return base.createCollection(String(uno), {
        viewOn: String(dos),
        pipeline: (tres as unknown[]).map(leer),
      });
    case 'db.runCommand': {
      const comando = leer(uno);
      if (Object.keys(comando)[0] !== 'collMod') break;
      return base.command(comando);
    }
    case 'find':
      return suya.find(leer(uno)).limit(MAXIMO_FILAS).toArray();
    case 'renameCollection':
      return suya.rename(String(uno));
    case 'dropIndex':
      return suya.dropIndex(String(uno));
    case 'drop':
      return suya.drop();
    case 'insertOne':
      return suya.insertOne(leer(uno));
    case 'createIndex':
      return suya.createIndex(leer(uno) as never, leer(dos ?? {}));
    case 'updateMany':
      return suya.updateMany(
        leer(uno),
        (Array.isArray(dos) ? dos.map(leer) : leer(dos)) as Document[],
        leer(tres ?? {}),
      );
  }
  throw new FalloSql(tr('No se esperaba {letra}', { letra: orden }));
}

async function abrir(d: DestinoPrueba, nombre: string, clave: string): Promise<Puesto> {
  const cliente = await conectar(d, nombre, clave, nombre);
  const base = cliente.db(nombre);

  const correr = async (plan: PlanMongo): Promise<Resultado> => {
    const inicio = performance.now();
    const resultado: Resultado = {
      tablas: [],
      cambios: [],
      mensajes: [],
      avisos: [...plan.avisos],
      milisegundos: 0,
    };
    const terminar = (fallo?: Resultado['fallo']) => ({
      ...resultado,
      milisegundos: Math.round(performance.now() - inicio),
      ...(fallo && { fallo }),
    });
    for (const c of plan.colecciones) {
      const mensaje =
        (await intentar(() => base.createCollection(c.nombre, leer(c.opciones)))) ??
        (await intentar(async () => {
          for (const i of c.indices) {
            await base.collection(c.nombre).createIndex(leer(i.claves) as never, leer(i.opciones));
          }
        }));
      if (mensaje !== null) return terminar({ fase: 'tablas', mensaje });
    }
    for (const c of plan.colecciones) {
      for (const [i, x] of c.documentos.entries()) {
        const mensaje = await intentar(() => base.collection(c.nombre).insertOne(leer(x)));
        if (mensaje === null) continue;
        resultado.avisos.push(
          tr('El documento {n} de {tabla} no se puso: {mensaje}', {
            n: i + 1,
            tabla: c.nombre,
            mensaje,
          }),
        );
      }
    }
    for (const v of plan.vistas) {
      const mensaje = await intentar(() =>
        base.createCollection(v.nombre, { viewOn: v.coleccion, pipeline: v.pasos.map(leer) }),
      );
      if (mensaje === null) continue;
      if (v.id === plan.objeto) {
        return terminar({ fase: 'objeto', objeto: v.id, nombre: v.nombre, mensaje });
      }
      resultado.avisos.push(
        tr('{nombre} no se pudo crear: {mensaje}', { nombre: v.nombre, mensaje }),
      );
    }

    const vista = plan.vistas.find((v) => v.id === plan.objeto);
    if (!vista) return terminar();
    // Cada documento puede pesar 16 MB: se guarda solo lo que se va a enseñar.
    const primeros: Record<string, string | null>[] = [];
    let total = 0;
    let letras = 0;
    const mensaje = await intentar(async () => {
      const dados = base.collection(vista.nombre).find({}, { batchSize: MAXIMO_FILAS });
      for await (const x of dados) {
        letras += BSON.calculateObjectSize(x);
        if (++total > MAXIMO_LEIDAS || letras > MAXIMO_LEIDO) throw new DemasiadasFilas();
        if (total > MAXIMO_FILAS) continue;
        const suyos = Object.entries(x).slice(0, MAXIMO_CAMPOS);
        primeros.push(Object.fromEntries(suyos.map(([k, v]) => [k, escrito(v)])));
      }
    });
    if (mensaje !== null) return terminar({ fase: 'llamada', mensaje });
    const columnas = [...new Set(primeros.flatMap((x) => Object.keys(x)))].slice(0, MAXIMO_CAMPOS);
    const filas = primeros.map((x) => columnas.map((k) => x[k] ?? null));
    resultado.tablas.push({ columnas, filas, total });
    return terminar();
  };

  const lector = lectorDe('mongodb', d, nombre, clave);
  return {
    correr: (plan) => correr(plan as PlanMongo),
    mesa: {
      async ejecutar(orden) {
        const mensaje = await intentar(() => ejecutarOrden(base, orden as OrdenMongo));
        if (mensaje !== null) throw new FalloSql(mensaje);
      },
      leer: lector.leer,
    },
    leido: () => 0,
    soltar: () => {
      lector.cortar();
      cliente.close(true).catch(() => {});
    },
  };
}
