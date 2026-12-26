import type { Campo, ContenidoDiagrama, IdiomaMongo, Indice, Relacion, Tabla } from './diagrama.ts';
import { type Idioma, idiomaActual, trNombre } from './idioma.ts';
import {
  buscarTabla,
  cambiarTablas,
  crearId,
  crearTabla,
  nombreLibre,
  normalizar,
  nuevoCampo,
} from './operaciones.ts';
import { SIN_LIMITES } from './tipos-mongo.ts';

/** Cambios propios de MongoDB. Los demás están en `operaciones.ts` y sirven para todos los motores. */

/** MongoDB distingue mayúsculas en todos los nombres. */
export const exacto = (nombre: string) => nombre;

const campoId = () =>
  nuevoCampo({
    nombre: '_id',
    tipo: 'objectId',
    pk: true,
    nulo: false,
    mongo: SIN_LIMITES,
  });

export const opcionesColeccion = (t: Tabla) =>
  t.mongo ?? { cerrada: false, accion: 'error' as const };

export const opcionesIndice = (i: Indice): NonNullable<Indice['mongo']> =>
  i.mongo ?? { descendentes: [], texto: false, caduca: '' };

/** El idioma con el que nace un índice de texto. Los de antes no lo llevan, y son en español. */
export const idiomaIndice = () => DE_MONGO[idiomaActual()];

const DE_MONGO: Record<Idioma, IdiomaMongo> = {
  es: 'spanish',
  en: 'english',
  pt: 'portuguese',
  fr: 'french',
  de: 'german',
  it: 'italian',
  zh: 'none',
  ja: 'none',
};

export function crearColeccion(c: ContenidoDiagrama, x: number, y: number, id = crearId()) {
  const nombre = nombreLibre(
    trNombre('coleccion'),
    c.tablas.map((t) => t.nombre),
    exacto,
  );
  const con = crearTabla(c, x, y, id);
  return {
    ...con,
    tablas: con.tablas.map((t) => (t.id === id ? { ...t, nombre, campos: [campoId()] } : t)),
  };
}

const hermanos = (campos: Campo[], padre: string | null) =>
  campos.filter((x) => (x.mongo?.padre ?? null) === padre);

/** Agrega un campo al documento, o dentro de un objeto. */
export const agregarCampoMongo = (
  c: ContenidoDiagrama,
  coleccionId: string,
  padre: string | null = null,
  { mongo, ...datos }: Partial<Omit<Campo, 'mongo'>> & { mongo?: Partial<Campo['mongo']> } = {},
) =>
  cambiarTablas(c, coleccionId, (t) => ({
    ...t,
    campos: [
      ...t.campos,
      nuevoCampo({
        tipo: 'string',
        ...datos,
        nombre: nombreLibre(
          datos.nombre ?? trNombre('campo'),
          hermanos(t.campos, padre).map((x) => x.nombre),
          exacto,
        ),
        mongo: { ...SIN_LIMITES, ...mongo, padre },
      }),
    ],
  }));

/** Cambia el orden dentro del mismo objeto; lo que un objeto contiene se mueve con él. */
export const moverCampoMongo = (
  c: ContenidoDiagrama,
  coleccionId: string,
  campoId: string,
  paso: 1 | -1,
) =>
  cambiarTablas(c, coleccionId, (t) => {
    const campo = t.campos.find((x) => x.id === campoId);
    if (!campo) return t;
    const lista = hermanos(t.campos, campo.mongo?.padre ?? null);
    const otro = lista[lista.indexOf(campo) + paso];
    // `_id` siempre va primero.
    if (!otro || otro.pk || campo.pk) return t;
    return {
      ...t,
      campos: t.campos.map((x) => (x === campo ? otro : x === otro ? campo : x)),
    };
  });

export const agregarIndiceMongo = (c: ContenidoDiagrama, coleccionId: string) =>
  cambiarTablas(c, coleccionId, (t) => ({
    ...t,
    indices: [
      ...t.indices,
      {
        id: crearId(),
        nombre: nombreLibre(
          `ix_${t.nombre}`,
          t.indices.map((i) => i.nombre),
          exacto,
        ),
        campos: [],
        unico: false,
        mongo: { descendentes: [], texto: false, caduca: '' },
      },
    ],
  }));

/** Una referencia, su versión sin repetir, o una lista de referencias. */
export type TipoReferencia = 'una' | 'unica' | 'varias';

/** Agrega a `desdeId` el campo que guarda el `_id` de documentos de `haciaId`. */
export function relacionarColecciones(
  c: ContenidoDiagrama,
  tipo: TipoReferencia,
  desdeId: string,
  haciaId: string,
): ContenidoDiagrama {
  const hacia = buscarTabla(c, haciaId);
  const clave = hacia?.campos.find((x) => x.pk);
  if (!hacia || !clave || !buscarTabla(c, desdeId)) return c;
  const varias = tipo === 'varias';
  const con = agregarCampoMongo(c, desdeId, null, {
    nombre: `${hacia.nombre}_${varias ? 'ids' : 'id'}`,
    tipo: clave.tipo,
    nulo: false,
    unico: tipo === 'unica',
    mongo: { lista: varias, sinRepetir: varias },
  });
  const campo = buscarTabla(con, desdeId)?.campos.findLast((x) => x.mongo?.padre === null);
  if (!campo) return c;
  return normalizar({
    ...con,
    relaciones: [...con.relaciones, referencia(desdeId, campo.id, haciaId, clave.id)],
  });
}

const referencia = (origen: string, campo: string, destino: string, clave: string): Relacion => ({
  id: crearId(),
  origen,
  destino,
  pares: [{ origen: campo, destino: clave }],
  // MongoDB no hace nada por su cuenta al borrar: estos datos solo cuentan en los motores SQL.
  alBorrar: 'NO ACTION',
  alActualizar: 'NO ACTION',
});

/**
 * Embebe `anidadaId` en `enId` y deja de ser una colección aparte. Es un objeto o una lista de
 * ellos según la referencia que las unía; sin referencia, una lista.
 * Los campos conservan su id, así que sus referencias e índices se van con ellos.
 */
export function anidarColeccion(
  c: ContenidoDiagrama,
  anidadaId: string,
  enId: string,
  objetoId = crearId(),
): ContenidoDiagrama {
  const anidada = buscarTabla(c, anidadaId);
  const en = buscarTabla(c, enId);
  if (!anidada || !en || !puedeAnidarse(c, anidadaId, enId)) return c;

  // Las referencias entre las dos sobran: una ya está dentro de la otra.
  const entreEllas = c.relaciones.filter(
    (r) =>
      (r.origen === anidadaId && r.destino === enId) ||
      (r.origen === enId && r.destino === anidadaId),
  );
  const [union] = entreEllas;
  const referencia =
    union && buscarTabla(c, union.origen)?.campos.find((x) => x.id === union.pares[0]?.origen);
  // Lo referenciado ocupa el lugar del campo que guardaba su _id.
  const enSuLugar = union?.origen === enId ? referencia : undefined;
  const padre = enSuLugar?.mongo?.padre ?? null;
  const lista = enSuLugar ? !!enSuLugar.mongo?.lista : !referencia?.unico;

  const sobran = new Set(entreEllas.flatMap((r) => r.pares.map((p) => p.origen)));
  const quedan = (campos: Campo[]) => campos.filter((x) => x.pk || !sobran.has(x.id));

  const objeto = nuevoCampo({
    id: objetoId,
    nombre: nombreLibre(
      anidada.nombre.replaceAll('.', '_'),
      hermanos(quedan(en.campos), padre).map((x) => x.nombre),
      exacto,
    ),
    tipo: 'object',
    nulo: enSuLugar ? enSuLugar.nulo : !lista,
    comentario: anidada.comentario,
    mongo: { ...SIN_LIMITES, padre, lista },
  });
  const dentro = quedan(anidada.campos)
    .filter((x) => !x.pk)
    .map((x) =>
      x.mongo && x.mongo.padre === null ? { ...x, mongo: { ...x.mongo, padre: objetoId } } : x,
    );
  const ids = new Set(dentro.map((x) => x.id));
  const nombresIndices = en.indices.map((i) => i.nombre);
  const indices = anidada.indices.flatMap((i): Indice[] => {
    const campos = i.campos.filter((x) => ids.has(x));
    if (!campos.length) return [];
    const nombre = nombreLibre(i.nombre, nombresIndices, exacto);
    nombresIndices.push(nombre);
    // Aquí la caducidad borraría el documento entero, no solo lo que está dentro.
    return [{ ...i, nombre, campos, mongo: { ...opcionesIndice(i), caduca: '' } }];
  });

  return normalizar({
    ...c,
    tablas: c.tablas
      .filter((t) => t.id !== anidadaId)
      .map((t) =>
        t.id === enId
          ? {
              ...t,
              campos: [...quedan(t.campos), objeto, ...dentro],
              // Un índice que solo tenía la referencia ya no indexa nada.
              indices: [
                ...t.indices.filter(
                  (i) => !i.campos.length || i.campos.some((x) => !sobran.has(x)),
                ),
                ...indices,
              ],
            }
          : t,
      ),
    relaciones: c.relaciones
      .filter((r) => !entreEllas.includes(r))
      .map((r) => (r.origen === anidadaId ? { ...r, origen: enId } : r)),
  });
}

/** Si otra colección, o ella misma, la referencia, tiene que seguir aparte para tener su `_id`. */
export const puedeAnidarse = (c: ContenidoDiagrama, anidadaId: string, enId: string) =>
  anidadaId !== enId && c.relaciones.every((r) => r.destino !== anidadaId || r.origen === enId);

/** Si el campo que guarda la referencia, u objetos que lo contienen, son listas. */
export function guardaVarias(c: ContenidoDiagrama, r: Relacion): boolean {
  const campos = new Map(buscarTabla(c, r.origen)?.campos.map((x) => [x.id, x]));
  let campo = campos.get(r.pares[0]?.origen ?? '');
  while (campo) {
    if (campo.mongo?.lista) return true;
    campo = campos.get(campo.mongo?.padre ?? '');
  }
  return false;
}
