import type { ColeccionLeida, Lectura } from '@esquemia/nucleo';
import { BSON, MongoClient } from 'mongodb';
import {
  DemasiadoGrande,
  type Destino,
  ESPERA_CONEXION,
  ESPERA_CONSULTA,
  limitarTablas,
  MAXIMO_SCRIPT,
  opcionesTls,
} from './comun.ts';

/** Solo pide la lista de colecciones y la de sus índices: nunca lee documentos. */
export async function leerMongo(
  d: Destino,
  alCerrar: (cerrar: () => unknown) => void,
): Promise<Lectura> {
  const tls = opcionesTls(d);
  const donde = d.servidor.includes(':') ? `[${d.servidor}]` : d.servidor;
  const cliente = new MongoClient(`mongodb://${donde}:${d.puerto}/`, {
    ...(d.usuario && { auth: { username: d.usuario, password: d.contrasena } }),
    // En MongoDB las cuentas viven en una base, que casi siempre es admin.
    ...(d.usuario && { authSource: d.esquema || 'admin' }),
    // Sin seguir a los demás servidores del grupo, que podrían no estar permitidos.
    directConnection: true,
    readPreference: 'secondaryPreferred',
    serverSelectionTimeoutMS: ESPERA_CONEXION,
    connectTimeoutMS: ESPERA_CONEXION,
    socketTimeoutMS: ESPERA_CONSULTA,
    maxPoolSize: 1,
    monitorCommands: false,
    ...(tls
      ? {
          tls: true,
          ...(tls.ca && { ca: tls.ca }),
          ...(!tls.rejectUnauthorized && {
            tlsAllowInvalidCertificates: true,
            tlsAllowInvalidHostnames: true,
          }),
        }
      : { tls: false }),
    // El certificado se comprueba con el nombre, y se conecta a la dirección ya comprobada.
    lookup: (_nombre: string, opciones: { all?: boolean }, listo: (...x: unknown[]) => void) => {
      const family = d.ip.includes(':') ? 6 : 4;
      if (opciones.all) listo(null, [{ address: d.ip, family }]);
      else listo(null, d.ip, family);
    },
  } as ConstructorParameters<typeof MongoClient>[1]);
  alCerrar(() => cliente.close(true));
  await cliente.connect();
  try {
    const base = cliente.db(d.base);
    const vistas: string[] = [];
    const colecciones: ColeccionLeida[] = [];
    const lista = await base.listCollections({}, { nameOnly: false }).toArray();
    limitarTablas(lista.length);
    let largo = 0;
    for (const c of lista.sort((a, b) => a.name.localeCompare(b.name))) {
      if (c.name.startsWith('system.')) continue;
      if (c.type !== 'collection') {
        vistas.push(c.name);
        continue;
      }
      const opciones = ('options' in c && c.options) || {};
      const indices = await base.collection(c.name).listIndexes().toArray();
      // Un número grande o un decimal llegan con su tipo: `{"$numberDecimal": "0.5"}`.
      const leida = JSON.parse(
        BSON.EJSON.stringify(
          {
            nombre: c.name,
            opciones,
            indices: indices.map((i) => ({ ...i, key: [...claves(i.key)] })),
          },
          { relaxed: true },
        ),
      ) as ColeccionLeida;
      largo += JSON.stringify(leida).length;
      if (largo > MAXIMO_SCRIPT) throw new DemasiadoGrande();
      colecciones.push(leida);
    }
    return { colecciones, vistas, base: d.base, esquema: '' };
  } finally {
    await cliente.close(true);
  }
}

/** El orden de los campos de un índice importa, y al pasar por JSON un nombre como `1` lo cambiaría. */
const claves = (clave: unknown) =>
  clave instanceof Map ? clave.entries() : Object.entries(clave as Record<string, unknown>);
