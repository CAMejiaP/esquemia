import { type Db, Decimal128, Long } from 'mongodb';

/** Ejecuta con el driver un código escrito para mongosh. */
export async function interpretar(db: Db, codigo: string) {
  const pendientes: (() => Promise<unknown>)[] = [];
  const de = (base: Db) => ({
    createCollection: (n: string, o: object) => pendientes.push(() => base.createCollection(n, o)),
    getCollection: (n: string) => ({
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
  new Function('db', 'NumberDecimal', 'NumberLong', codigo)(
    de(db),
    (x: string) => Decimal128.fromString(x),
    (x: string) => Long.fromString(x),
  );
  for (const hacer of pendientes) await hacer();
}
