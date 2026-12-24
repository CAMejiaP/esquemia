import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Binary, type Db, Decimal128, Long, MongoClient, ObjectId } from 'mongodb';
import { afterAll, describe, expect, test } from 'vitest';
import {
  agregarIndiceMongo,
  anidarColeccion,
  borrarCampo,
  buscarTabla,
  type ContenidoDiagrama,
  cajaTabla,
  cambiarCampo,
  cambiarIndice,
  contenidoDiagrama,
  contiene,
  documentoEjemplo,
  generarMongo,
  guardaVarias,
  moverCampoMongo,
  PLANTILLAS,
  puedeAnidarse,
  relacionarCampos,
  relacionarColecciones,
  revisarMongo,
  rutaCampo,
  seTocan,
} from '../src/index.ts';
import { con, conColecciones, ENGANOSOS, INVALIDOS, VALIDOS } from './casos-mongo.ts';

const errores = (c: ContenidoDiagrama) => revisarMongo(c).filter((p) => p.nivel === 'error');
const nombres = (c: ContenidoDiagrama) => {
  const campos = c.tablas[0]?.campos ?? [];
  return campos.map((x) => rutaCampo(campos, x));
};

const direccion = () => {
  let c = con(conColecciones('cliente'), 'direccion', { tipo: 'object', nulo: false });
  c = con(c, 'activo', { tipo: 'bool' });
  c = con(c, 'ciudad', { nulo: false, unico: true, mongo: { maximo: '100' } }, 'direccion');
  return con(c, 'pais', { valores: ['GT', 'MX'] }, 'direccion');
};

test('genera la validación y los índices', () => {
  const c = relacionarColecciones(conColecciones('pedido', 'cliente'), 'una', 't0', 't1');
  expect(
    generarMongo(con(c, 'nota', { comentario: 'Lo que pidió' })),
  ).toBe(`db.createCollection("pedido", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: ["cliente_id"],
      properties: {
        _id: { bsonType: "objectId" },
        cliente_id: { bsonType: "objectId" },
        nota: { bsonType: "string", description: "Lo que pidió" }
      }
    }
  }
});
db.getCollection("pedido").createIndex({ cliente_id: 1 }, { name: "ix_pedido_cliente_id" });

db.createCollection("cliente", {
  validator: { $jsonSchema: { bsonType: "object", properties: { _id: { bsonType: "objectId" } } } }
});
`);
});

test('los campos anidados siguen a su objeto', () => {
  const c = direccion();
  const orden = ['_id', 'direccion', 'direccion.ciudad', 'direccion.pais', 'activo'];
  expect(nombres(c)).toEqual(orden);
  expect(contenidoDiagrama.safeParse(c).success).toBe(true);

  // Subir `activo` pasa por encima del objeto entero, pero nunca de _id.
  const subido = moverCampoMongo(c, 't0', 'activo', -1);
  expect(nombres(subido).slice(0, 3)).toEqual(['_id', 'activo', 'direccion']);
  expect(moverCampoMongo(subido, 't0', 'activo', -1)).toEqual(subido);

  // Al borrarlo o cambiar su tipo, se van con él.
  expect(nombres(borrarCampo(c, 't0', 'direccion'))).toEqual(['_id', 'activo']);
  expect(nombres(cambiarCampo(c, 't0', 'direccion', { tipo: 'string' }))).toEqual([
    '_id',
    'direccion',
    'activo',
  ]);
  expect(documentoEjemplo(buscarTabla(c, 't0') as never)).toContain('pais: "GT"');
});

test('un objeto que deja de serlo por su referencia pierde lo de dentro', () => {
  let c = relacionarColecciones(conColecciones('a', 'b'), 'una', 't0', 't1');
  const clave = c.tablas[1]?.campos[0]?.id ?? '';
  c = cambiarCampo(c, 't1', clave, { tipo: 'object' });
  c = con(c, 'dentro', {}, c.relaciones[0]?.pares[0]?.origen);
  expect(nombres(c)).toContain('b_id.dentro');
  c = cambiarCampo(c, 't1', clave, { tipo: 'objectId' });
  expect(nombres(c)).toEqual(['_id', 'b_id']);
  expect(contenidoDiagrama.safeParse(c).success).toBe(true);
});

test('el ejemplo no falla sin nombre ni con un mínimo enorme', () => {
  const ejemplo = (nombre: string, minimo: string) => {
    const [t] = con(conColecciones('a'), 'x', { nombre, mongo: { minimo } }).tablas;
    return documentoEjemplo(t as NonNullable<typeof t>);
  };
  expect(ejemplo('', '')).toContain('texto');
  expect(ejemplo('nota', '999999999').length).toBeLessThan(2000);
});

test('rechaza un campo anidado en algo que no es un objeto anterior', () => {
  const c = direccion();
  const alReves = c.tablas.map((t) => ({ ...t, campos: t.campos.toReversed() }));
  expect(contenidoDiagrama.safeParse({ ...c, tablas: alReves }).success).toBe(false);
});

test('una referencia toma el tipo de _id y puede guardar varias', () => {
  let c = relacionarColecciones(conColecciones('producto', 'categoria'), 'varias', 't0', 't1');
  const [relacion] = c.relaciones;
  if (!relacion) throw new Error('No se creó');
  expect(guardaVarias(c, relacion)).toBe(true);
  const clave = c.tablas[1]?.campos[0]?.id ?? '';
  c = cambiarCampo(c, 't1', clave, { tipo: 'string' });
  expect(c.tablas[0]?.campos[1]).toMatchObject({ nombre: 'categoria_ids', tipo: 'string' });
  // Un objeto no puede ser una referencia: perdería lo que tiene dentro.
  const objeto = con(c, 'o', { tipo: 'object' });
  const [a, b] = [
    { tabla: 't0', campo: 'o' },
    { tabla: 't1', campo: clave },
  ];
  expect(relacionarCampos(objeto, a, b)).toBeNull();
});

const pedidoConLineas = () => {
  let c = conColecciones('pedido', 'linea', 'producto');
  c = relacionarColecciones(c, 'una', 't1', 't0');
  c = relacionarColecciones(c, 'una', 't1', 't2');
  c = {
    ...c,
    tablas: c.tablas.map((t) => (t.id === 't1' ? { ...t, comentario: 'Lo que lleva' } : t)),
  };
  c = agregarIndiceMongo(c, 't1');
  const linea = buscarTabla(c, 't1');
  const producto = linea?.campos.find((x) => x.nombre === 'producto_id')?.id ?? '';
  return cambiarIndice(c, 't1', linea?.indices[0]?.id ?? '', { campos: [producto], unico: true });
};

test('una colección se guarda dentro de otra con sus campos, referencias e índices', () => {
  const c = pedidoConLineas();
  const dentro = anidarColeccion(c, 't1', 't0');
  expect(dentro.tablas.map((t) => t.nombre)).toEqual(['pedido', 'producto']);
  // La referencia al pedido que la contiene ya no hace falta; la del producto sigue.
  expect(nombres(dentro)).toEqual(['_id', 'linea', 'linea.producto_id']);
  expect(dentro.tablas[0]?.campos[1]).toMatchObject({
    tipo: 'object',
    comentario: 'Lo que lleva',
    mongo: { lista: true, padre: null },
  });
  expect(dentro.relaciones.map((r) => [r.origen, r.destino])).toEqual([['t0', 't2']]);
  expect(contenidoDiagrama.safeParse(dentro).success).toBe(true);
  expect(revisarMongo(dentro)).toEqual([]);
  expect(generarMongo(dentro)).toContain(
    '{ "linea.producto_id": 1 }, { name: "ix_linea", unique: true, sparse: true }',
  );
});

test('lo embebido es un objeto o una lista según la referencia que había', () => {
  const embebida = (c: ContenidoDiagrama, tabla: string, nombre: string) =>
    buscarTabla(c, tabla)?.campos.find((x) => x.nombre === nombre);
  const unidas = (tipo: 'una' | 'unica' | 'varias') =>
    relacionarColecciones(conColecciones('pedido', 'cliente'), tipo, 't0', 't1');

  // El pedido guardaba el _id de un cliente: ahora guarda el cliente.
  const cliente = embebida(anidarColeccion(unidas('una'), 't1', 't0'), 't0', 'cliente');
  expect(cliente).toMatchObject({ nulo: false, mongo: { lista: false } });
  const varios = embebida(anidarColeccion(unidas('varias'), 't1', 't0'), 't0', 'cliente');
  expect(varios?.mongo?.lista).toBe(true);
  // Al revés, un cliente guarda todos sus pedidos, o el único que puede tener.
  const pedidos = embebida(anidarColeccion(unidas('una'), 't0', 't1'), 't1', 'pedido');
  expect(pedidos?.mongo?.lista).toBe(true);
  const pedido = embebida(anidarColeccion(unidas('unica'), 't0', 't1'), 't1', 'pedido');
  expect(pedido).toMatchObject({ nulo: true, mongo: { lista: false } });

  // Si la referencia estaba dentro de un objeto, lo embebido queda ahí.
  const lineas = anidarColeccion(pedidoConLineas(), 't1', 't0');
  const completo = anidarColeccion(lineas, 't2', 't0');
  expect(nombres(completo)).toEqual(['_id', 'linea', 'linea.producto']);
  expect(revisarMongo(completo).filter((p) => p.nivel === 'error')).toEqual([]);
});

test('no se guarda dentro de otra si alguien más necesita su _id', () => {
  const c = pedidoConLineas();
  expect(puedeAnidarse(c, 't2', 't0')).toBe(false);
  expect(anidarColeccion(c, 't2', 't0')).toBe(c);
  expect(puedeAnidarse(c, 't0', 't0')).toBe(false);
  // Aquí quien la referencia es la que la va a contener.
  expect(puedeAnidarse(c, 't2', 't1')).toBe(true);
});

test('los valores por defecto quedan anotados en el script', () => {
  let c = con(conColecciones('pedido'), 'intentos', { tipo: 'int', porDefecto: '0' });
  c = con(c, 'nota', { porDefecto: 'sin\nnota' });
  expect(generarMongo(c)).toMatch(
    /^\/\/ Valores.*\n\/\/ {3}intentos: 0\n\/\/ {3}nota: sin nota\ndb\./,
  );
  expect(revisarMongo(c)).toEqual([]);

  c = con(c, 'activo', { tipo: 'bool', porDefecto: 'sí' });
  c = con(c, 'total', { tipo: 'int', porDefecto: '1.5' });
  c = con(c, 'estado', { valores: ['a', 'b'], porDefecto: 'c' });
  c = con(c, 'fecha', { tipo: 'date', porDefecto: 'null' });
  const avisos = revisarMongo(c);
  expect(avisos.map((p) => p.campo)).toEqual(['activo', 'total', 'estado', 'fecha']);
  expect(avisos.reduce((x, p) => p.arreglo?.aplicar(x) ?? x, c)).toSatisfy(
    (x: ContenidoDiagrama) => revisarMongo(x).length === 0,
  );
});

test.each(Object.entries(VALIDOS))('sin errores: %s', (_, c) => {
  expect(errores(c)).toEqual([]);
  expect(contenidoDiagrama.safeParse(c).success).toBe(true);
});

test.each(Object.entries({ ...INVALIDOS, ...ENGANOSOS }))('con errores: %s', (_, c) => {
  const antes = errores(c);
  expect(antes.length).toBeGreaterThan(0);
  for (const p of antes) {
    if (p.arreglo) expect(errores(p.arreglo.aplicar(c)).length).toBeLessThan(antes.length);
  }
});

const plantillas = PLANTILLAS.filter((p) => p.motor === 'mongodb').map(
  (p) => [p.nombre, p.crear()] as const,
);

test.each(plantillas)('la plantilla %s no tiene problemas ni colecciones encimadas', (_, c) => {
  expect(revisarMongo(c)).toEqual([]);
  expect(contenidoDiagrama.safeParse(c).success).toBe(true);
  for (const a of c.tablas) {
    const encimadas = c.tablas.filter((b) => a !== b && seTocan(cajaTabla(a), cajaTabla(b)));
    expect(encimadas, a.nombre).toEqual([]);
    expect(c.areas?.filter((z) => contiene(z, cajaTabla(a))).length, a.nombre).toBe(1);
  }
});

/** Ejecuta con el driver un código escrito para mongosh. */
async function interpretar(db: Db, codigo: string) {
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

const documento = (codigo: string) =>
  new Function('ObjectId', 'ISODate', 'NumberDecimal', 'NumberLong', 'BinData', `return ${codigo}`)(
    (x: string) => new ObjectId(x),
    (x: string) => new Date(x),
    (x: string) => Decimal128.fromString(x),
    (x: string) => Long.fromString(x),
    (_: number, x: string) => Binary.createFromBase64(x),
  );

// Direcciones separadas por comas, por ejemplo mongodb://localhost:27017.
const direcciones = process.env.MONGO_URLS?.split(',') ?? [];

describe.each(direcciones)('en MongoDB, %s', (direccionServidor: string) => {
  // Un campo `undefined` no se envía: así se prueba que falte.
  const cliente = new MongoClient(direccionServidor, { ignoreUndefined: true });
  afterAll(() => cliente.close());

  async function enBase(hacer: (db: Db) => Promise<void>) {
    const db = cliente.db(`esquemia_${crypto.randomUUID().replaceAll('-', '')}`);
    try {
      await hacer(db);
    } finally {
      await db.dropDatabase();
    }
  }

  test.each([...Object.entries(VALIDOS), ...plantillas])('crea: %s', async (nombre, c) => {
    await enBase(async (db) => {
      await interpretar(db, generarMongo(c));
      expect(await db.listCollections().toArray()).toHaveLength(c.tablas.length);
      // El patrón es lo único que el ejemplo no sabe cumplir.
      for (const t of c.tablas) {
        if (t.campos.some((x) => x.mongo?.patron)) continue;
        await expect(
          db.collection(t.nombre).insertOne(documento(documentoEjemplo(t))),
          `${nombre}: ${t.nombre}`,
        ).resolves.toBeDefined();
      }
    });
  });

  test.each(Object.entries(INVALIDOS))('rechaza el script: %s', async (_, c) => {
    await enBase((db) => expect(interpretar(db, generarMongo(c))).rejects.toThrow());
  });

  test('rechaza los documentos inválidos', async () => {
    const tienda = plantillas.find(([nombre]) => nombre === 'Tienda en línea')?.[1];
    if (!tienda) throw new Error('Falta la plantilla');
    await enBase(async (db) => {
      await interpretar(db, generarMongo(tienda));
      const pedidos = db.collection('pedido');
      const tabla = tienda.tablas.find((t) => t.nombre === 'pedido');
      const valido = () => {
        const { _id, ...resto } = documento(documentoEjemplo(tabla as never));
        return resto;
      };
      await pedidos.insertOne(valido());
      const [linea] = valido().lineas;
      const malos = {
        'falta un campo': { cliente_id: undefined },
        'otro tipo': { cliente_id: 'texto' },
        'valor no permitido': { estado: 'perdido' },
        'lista vacía': { lineas: [] },
        'dentro de una lista': { lineas: [{ ...linea, cantidad: 0 }] },
        'falta dentro de una lista': { lineas: [{ nombre: 'x' }] },
        'dentro de un objeto': { envio: { calle: 'x', ciudad: 'y' } },
        'por debajo del mínimo': { total: Decimal128.fromString('-0.01') },
        null: { creado_en: null },
      };
      for (const [caso, cambio] of Object.entries(malos)) {
        const malo = { ...valido(), ...cambio };
        await expect(pedidos.insertOne(malo), caso).rejects.toThrow('failed validation');
      }
    });
  });

  test('un campo único puede faltar en varios documentos, pero no repetirse', async () => {
    for (const caso of ['único que puede faltar', 'único dentro de una lista']) {
      await enBase(async (db) => {
        await interpretar(db, generarMongo(VALIDOS[caso] as ContenidoDiagrama));
        const a = db.collection('a');
        const lista = caso.includes('lista');
        await a.insertMany(lista ? [{ l: [] }, { l: [] }] : [{}, {}]);
        const lleno = () => (lista ? { l: [{ sku: 'z' }] } : { x: 'z' });
        await a.insertOne(lleno());
        await expect(a.insertOne(lleno())).rejects.toThrow('duplicate key');
      });
    }
  });
});

// Una orden por servidor, separadas por comas, por ejemplo: docker exec mongo mongosh --quiet.
const consolas = process.env.MONGOSH?.split(',') ?? [];

test.each(consolas)('mongosh entiende los scripts: %s', async (consola: string) => {
  const [orden = '', ...partes] = consola.trim().split(/\s+/);
  const base = `esquemia_${crypto.randomUUID().replaceAll('-', '')}`;
  const cuerpo = [...plantillas, ['raros', VALIDOS['nombres raros']] as const]
    .map(
      ([, c]) =>
        `${generarMongo(c as ContenidoDiagrama)}\nprint(db.getCollectionNames().length); db.dropDatabase();`,
    )
    .join('\n');
  const script = `db = db.getSiblingDB("${base}");\n${cuerpo}`;
  const { stdout } = await promisify(execFile)(orden, [...partes, '--eval', script]);
  expect(stdout.match(/^\d+$/gm)?.map(Number)).toEqual([
    ...plantillas.map(([, c]) => c.tablas.length),
    1,
  ]);
});
