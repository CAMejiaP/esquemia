import {
  type Campo,
  type ContenidoDiagrama,
  type Indice,
  opcionesBase,
  type Tabla,
} from './diagrama.ts';
import { tr, trNombre } from './idioma.ts';
import { objetosSql } from './objetos.ts';
import { nombreLibre } from './operaciones.ts';
import { opcionesColeccion, opcionesIndice } from './operaciones-mongo.ts';
import { antepasados, rutaCampo, tipoMongo } from './tipos-mongo.ts';

/** Código que se escribe tal cual, como `NumberDecimal("0.5")`. */
export class Codigo {
  readonly texto: string;
  constructor(texto: string) {
    this.texto = texto;
  }
}
export type Valor = string | number | boolean | Codigo | Valor[] | { [clave: string]: Valor };

const ANCHO = 90;
const escribirClave = (clave: string) =>
  /^[A-Za-z_$][\w$]*$/.test(clave) ? clave : escribirTexto(clave);

/** JSON deja pasar dos saltos de línea raros que en un script antiguo cortan el texto. */
export const escribirTexto = (texto: string) =>
  JSON.stringify(texto).replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029');

/** Escribe un valor en una línea si cabe; si no, un dato por línea. */
export function escribirValor(valor: Valor, sangria = ''): string {
  if (valor instanceof Codigo) return valor.texto;
  if (typeof valor === 'string') return escribirTexto(valor);
  if (typeof valor !== 'object') return String(valor);
  const dentro = `${sangria}  `;
  const esLista = Array.isArray(valor);
  const partes = esLista
    ? valor.map((x) => escribirValor(x, dentro))
    : Object.entries(valor).map(([k, v]) => `${escribirClave(k)}: ${escribirValor(v, dentro)}`);
  const [abre, cierra] = esLista ? ['[', ']'] : ['{', '}'];
  if (!partes.length) return abre + cierra;
  const junto = esLista ? `[${partes.join(', ')}]` : `{ ${partes.join(', ')} }`;
  if (!junto.includes('\n') && sangria.length + junto.length <= ANCHO) return junto;
  return `${abre}\n${partes.map((p) => dentro + p).join(',\n')}\n${sangria}${cierra}`;
}

const NUMERO = /^[+-]?\d+(\.\d+)?$/;

/** El límite de un número, escrito con su tipo. Devuelve `null` si no sirve. */
export function limiteNumero(tipo: string, texto: string): Codigo | null {
  const escrito = texto.trim().replace(/^\+/, '');
  if (!NUMERO.test(escrito)) return null;
  if (tipo === 'decimal') {
    // Decimal128 guarda 34 cifras.
    return escrito.replace(/\D/g, '').length <= 34
      ? new Codigo(`NumberDecimal("${escrito}")`)
      : null;
  }
  if (tipo === 'int' || tipo === 'long') {
    if (escrito.includes('.')) return null;
    const n = BigInt(escrito);
    const tope = 2n ** (tipo === 'int' ? 31n : 63n);
    if (n >= tope || n < -tope) return null;
    return new Codigo(tipo === 'int' ? String(n) : `NumberLong("${n}")`);
  }
  return Number.isFinite(Number(escrito)) ? new Codigo(String(Number(escrito))) : null;
}

/** Una cantidad de letras o de elementos. */
export const cantidad = (texto: string): number | null =>
  /^\d{1,9}$/.test(texto.trim()) ? Number(texto) : null;

const numero = (clave: string, texto: string): Record<string, Valor> => {
  const n = cantidad(texto);
  return n === null ? {} : { [clave]: n };
};

/** Reglas de un objeto, o del documento entero si `padre` es `null`. */
function esquemaObjeto(t: Tabla, padre: string | null): Record<string, Valor> {
  const campos = t.campos.filter((c) => (c.mongo?.padre ?? null) === padre);
  const requeridos = campos.filter((c) => !c.nulo && !c.pk).map((c) => c.nombre);
  return {
    ...(requeridos.length && { required: requeridos }),
    ...(campos.length && {
      properties: Object.fromEntries(campos.map((c) => [c.nombre, esquemaCampo(t, c)])),
    }),
    // Un objeto vacío sirve para guardar lo que sea: cerrarlo no dejaría guardar nada.
    ...(opcionesColeccion(t).cerrada && campos.length && { additionalProperties: false }),
  };
}

/** Lo que se le exige a un campo, sin su descripción ni lo que tenga dentro: así se compara. */
export const reglasCampo = (t: Tabla, c: Campo): string =>
  escribirValor(
    esquemaCampo({ ...t, campos: [] }, { ...c, comentario: '', valores: [...c.valores].sort() }),
  );

function esquemaCampo(t: Tabla, c: Campo): Record<string, Valor> {
  const m = c.mongo;
  const conNull = (tipo: string, nulo: boolean | undefined): Record<string, Valor> =>
    tipo === 'mixed' ? {} : { bsonType: nulo ? [tipo, 'null'] : tipo };
  const nuloAqui = m?.aceptaNull && !m.lista;

  const valor: Record<string, Valor> = conNull(c.tipo, nuloAqui);
  if (c.tipo === 'object') Object.assign(valor, esquemaObjeto(t, c.id));
  if (c.tipo === 'string' && m) {
    if (c.valores.length) {
      valor.enum = [...c.valores, ...(nuloAqui ? [new Codigo('null')] : [])];
    }
    Object.assign(valor, numero('minLength', m.minimo), numero('maxLength', m.maximo));
    if (m.patron) valor.pattern = m.patron;
  }
  if (tipoMongo(c.tipo)?.numero && m) {
    const [minimo, maximo] = [limiteNumero(c.tipo, m.minimo), limiteNumero(c.tipo, m.maximo)];
    if (minimo) valor.minimum = minimo;
    if (maximo) valor.maximum = maximo;
  }
  const descripcion = c.comentario && { description: c.comentario };
  if (!m?.lista) return { ...valor, ...descripcion };
  return {
    ...conNull('array', m.aceptaNull),
    ...descripcion,
    ...numero('minItems', m.minElementos),
    ...numero('maxItems', m.maxElementos),
    ...(m.sinRepetir && { uniqueItems: true }),
    ...(Object.keys(valor).length && { items: valor }),
  };
}

export interface IndiceMongo {
  claves: Record<string, 1 | -1 | 'text'>;
  opciones: Record<string, Valor>;
  /** De dónde sale: `in:` y el id del índice que se dibujó, `uq:` y un campo, o `ix:` y una referencia. */
  llave: string;
}

/** Todos los índices de una colección, sin repetir los que ya cubre otro. */
export function indicesMongo(contenido: ContenidoDiagrama, t: Tabla): IndiceMongo[] {
  const porId = new Map(t.campos.map((c) => [c.id, c]));
  const ruta = (id: string) => {
    const campo = porId.get(id);
    return campo ? rutaCampo(t.campos, campo) : '';
  };
  // Sin esto, dos documentos a los que les falta el campo contarían como repetidos.
  const puedeFaltar = (c: Campo) =>
    c.nulo || antepasados(t.campos, c).some((x) => x.nulo || x.mongo?.lista);
  const usados = t.indices.map((i) => i.nombre);
  const nombrar = (base: string) => {
    const nombre = nombreLibre(base, usados, (x) => x);
    usados.push(nombre);
    return nombre;
  };

  const unicos = t.campos
    .filter((c) => c.unico)
    .map((c): IndiceMongo => {
      return {
        llave: `uq:${c.id}`,
        claves: { [ruta(c.id)]: 1 },
        opciones: {
          name: nombrar(`uq_${t.nombre}_${ruta(c.id)}`),
          unique: true,
          ...(puedeFaltar(c) && { sparse: true }),
        },
      };
    });
  const propios = t.indices.map((i) => {
    const faltan = i.campos.every((id) => {
      const campo = porId.get(id);
      return campo && puedeFaltar(campo);
    });
    return indicePropio(i, ruta, i.unico && faltan);
  });
  const lista = [...unicos, ...propios];

  // MongoDB no indexa las referencias por su cuenta, y sin índice seguirlas al revés es lento.
  for (const r of contenido.relaciones.filter((r) => r.origen === t.id)) {
    const clave = ruta(r.pares[0]?.origen ?? '');
    // Un índice disperso no sirve para todas las consultas, pero sí para buscar por un valor.
    if (
      !clave ||
      clave === '_id' ||
      lista.some((i) => Object.keys(i.claves)[0] === clave && i.claves[clave] !== 'text')
    )
      continue;
    lista.push({
      llave: `ix:${r.id}`,
      claves: { [clave]: 1 },
      opciones: { name: nombrar(`ix_${t.nombre}_${clave}`) },
    });
  }
  return lista;
}

function indicePropio(i: Indice, ruta: (id: string) => string, disperso: boolean): IndiceMongo {
  const { texto, idioma = 'spanish', caduca, descendentes } = opcionesIndice(i);
  const sentido = (id: string) => (texto ? 'text' : descendentes.includes(id) ? -1 : 1);
  const segundos = cantidad(caduca) ?? (/^\d{10}$/.test(caduca) ? Number(caduca) : null);
  return {
    llave: `in:${i.id}`,
    claves: Object.fromEntries(i.campos.map((id) => [ruta(id), sentido(id)])),
    opciones: {
      name: i.nombre,
      ...(i.unico && { unique: true }),
      ...(disperso && { sparse: true }),
      ...(segundos !== null && { expireAfterSeconds: segundos }),
      // Así «canción» y «canciones» cuentan como la misma palabra.
      ...(texto && { default_language: idioma }),
    },
  };
}

/** MongoDB no tiene valores por defecto: quedan anotados para quien programe la aplicación. */
function porDefecto(t: Tabla): string[] {
  const enUnaLinea = (texto: string) => texto.replace(/[\s\u2028\u2029]+/g, ' ').trim();
  const lineas = t.campos.flatMap((c) =>
    c.porDefecto?.trim()
      ? [`//   ${enUnaLinea(rutaCampo(t.campos, c))}: ${enUnaLinea(c.porDefecto)}`]
      : [],
  );
  return lineas.length
    ? [tr('// Valores por defecto que debe poner tu aplicación al guardar:'), ...lineas]
    : [];
}

/** Las reglas que cumple cada documento de una colección. */
export function validadorMongo(t: Tabla): Record<string, Valor> {
  const { accion } = opcionesColeccion(t);
  const esquema = {
    bsonType: 'object',
    ...(t.comentario && { description: t.comentario }),
    ...esquemaObjeto(t, null),
  };
  const opciones: Record<string, Valor> = { validator: { $jsonSchema: esquema } };
  if (accion === 'warn') opciones.validationAction = accion;
  return opciones;
}

export function coleccionMongo(contenido: ContenidoDiagrama, t: Tabla): string {
  const nombre = escribirTexto(t.nombre);
  const indices = indicesMongo(contenido, t).map(
    (i) =>
      `db.getCollection(${nombre}).createIndex(${escribirValor(i.claves)}, ${escribirValor(i.opciones)});`,
  );
  return [
    ...porDefecto(t),
    `db.createCollection(${nombre}, ${escribirValor(validadorMongo(t))});`,
    ...indices,
  ].join('\n');
}

/** Script para mongosh. Solo es ejecutable si `revisarMongo` no encuentra errores. */
export function generarMongo(contenido: ContenidoDiagrama): string {
  const vistas = objetosSql('mongodb', contenido);
  if (!contenido.tablas.length && !vistas.length) return '';
  const base = opcionesBase(contenido);
  const partes = contenido.tablas.map((t) => coleccionMongo(contenido, t));
  partes.push(...vistas);
  if (base.crear) {
    partes.unshift(`db = db.getSiblingDB(${escribirTexto(base.nombre)});`);
  }
  return `${partes.join('\n\n')}\n`;
}

// --- Documento de ejemplo ---

/** Un texto más largo ya no ayuda a entender el documento, y podría agotar la memoria. */
const LARGO_EJEMPLO = 1000;

function repetir(texto: string, minimo: number, maximo: number): string {
  const letras = [...(texto || trNombre('texto'))];
  const largo = Math.min(Math.max(minimo, Math.min(letras.length, maximo)), LARGO_EJEMPLO);
  return Array.from({ length: largo }, (_, i) => letras[i % letras.length]).join('');
}

/** mongosh guarda un `2` como entero, y un campo `double` no lo acepta. */
export const conDecimales = (n: number): Valor =>
  Number.isInteger(n) ? new Codigo(`Double(${n})`) : n;

function ejemploNumero(c: Campo): Valor {
  const minimo = limiteNumero(c.tipo, c.mongo?.minimo ?? '');
  const maximo = limiteNumero(c.tipo, c.mongo?.maximo ?? '');
  const limite = minimo ?? maximo;
  if (limite) return c.tipo === 'double' ? conDecimales(Number(limite.texto)) : limite;
  if (c.tipo === 'decimal') return new Codigo('NumberDecimal("19.90")');
  if (c.tipo === 'long') return new Codigo('NumberLong("1")');
  return c.tipo === 'double' ? 1.5 : 1;
}

function ejemploCampo(t: Tabla, c: Campo): Valor {
  const uno = (): Valor => {
    switch (c.tipo) {
      case 'string':
        return (
          c.valores[0] ??
          repetir(
            c.nombre,
            cantidad(c.mongo?.minimo ?? '') ?? 0,
            cantidad(c.mongo?.maximo ?? '') ?? 200,
          )
        );
      case 'bool':
        return true;
      case 'date':
        return new Codigo('ISODate("2026-01-31T08:30:00Z")');
      case 'objectId':
        return new Codigo('ObjectId("65b9f1a2c3d4e5f6a7b8c9d0")');
      case 'binData':
        return new Codigo('BinData(0, "RXNxdWVtaWE=")');
      case 'object':
        return ejemploObjeto(t, c.id);
      case 'mixed':
        return tr('lo que sea');
      default:
        return ejemploNumero(c);
    }
  };
  if (!c.mongo?.lista) return uno();
  return cantidad(c.mongo.maxElementos) === 0 ? [] : [uno()];
}

const ejemploObjeto = (t: Tabla, padre: string | null): Record<string, Valor> =>
  Object.fromEntries(
    t.campos
      .filter((c) => (c.mongo?.padre ?? null) === padre)
      .map((c) => [c.nombre, ejemploCampo(t, c)]),
  );

/** Cómo se vería un documento guardado, para entender los objetos y las listas de un vistazo. */
export const documentoEjemplo = (t: Tabla): string => escribirValor(ejemploObjeto(t, null));
