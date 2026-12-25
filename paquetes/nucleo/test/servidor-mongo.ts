import { Binary, type Db, Decimal128, Double, Long, ObjectId } from 'mongodb';

/** Ejecuta con el driver un código escrito para mongosh. */
export async function interpretar(db: Db, codigo: string) {
  const pendientes: (() => Promise<unknown>)[] = [];
  const de = (base: Db) => ({
    createCollection: (n: string, o: object) => pendientes.push(() => base.createCollection(n, o)),
    createRole: ({ role, ...resto }: { role: string }) =>
      pendientes.push(() => base.command({ createRole: role, ...resto })),
    createUser: ({ user, ...resto }: { user: string }) =>
      pendientes.push(() => base.command({ createUser: user, ...resto })),
    dropRole: (nombre: string) => pendientes.push(() => base.command({ dropRole: nombre })),
    dropUser: (nombre: string) => pendientes.push(() => base.command({ dropUser: nombre })),
    createView: (n: string, de: string, pasos: object[]) =>
      pendientes.push(() => base.createCollection(n, { viewOn: de, pipeline: pasos })),
    runCommand: (orden: object) => pendientes.push(() => base.command(orden)),
    getCollection: (n: string) => ({
      renameCollection: (a: string) => pendientes.push(() => base.collection(n).rename(a)),
      dropIndex: (i: string) => pendientes.push(() => base.collection(n).dropIndex(i)),
      drop: () => pendientes.push(() => base.collection(n).drop()),
      updateMany: (filtro: object, cambio: object, o: object) =>
        pendientes.push(() => base.collection(n).updateMany(filtro, cambio, o)),
      insertOne: (x: object) => pendientes.push(() => base.collection(n).insertOne(x)),
      // Una consulta de las que acompañan al script: solo se comprueba que el servidor la acepte.
      countDocuments: (filtro: object) =>
        pendientes.push(() => base.collection(n).countDocuments(filtro)),
      aggregate: (pasos: object[]) =>
        pendientes.push(() => base.collection(n).aggregate(pasos).toArray()),
      createIndex: (k: Record<string, 1>, o: object) =>
        pendientes.push(() => base.collection(n).createIndex(Object.entries(k), o)),
    }),
    // Las pruebas no salen de su propia base; el nombre se comprueba igual.
    getSiblingDB: (nombre: string) => {
      pendientes.push(async () => {
        if (/\s/.test(nombre)) throw new Error('mongosh no admite ese nombre');
      });
      return de(base);
    },
  });
  new Function(
    'Double',
    'db',
    'NumberDecimal',
    'NumberLong',
    'ISODate',
    'ObjectId',
    'BinData',
    codigo,
  )(
    (x: number) => new Double(x),
    de(db),
    (x: string) => Decimal128.fromString(x),
    (x: string) => Long.fromString(x),
    (x: string) => new Date(x),
    (x: string) => new ObjectId(x),
    (clase: number, x: string) => new Binary(Buffer.from(x, 'base64'), clase),
  );
  for (const hacer of pendientes) await hacer();
}
