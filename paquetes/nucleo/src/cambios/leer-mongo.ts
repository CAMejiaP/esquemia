import type { ColeccionLeida, VistaLeida } from '../conexion.ts';
import {
  type Campo,
  type ContenidoDiagrama,
  IDIOMAS_MONGO,
  type Indice,
  type Objeto,
  type Tabla,
} from '../diagrama.ts';
import { tr } from '../idioma.ts';
import { ErrorLectura } from '../importar/lexico.ts';
import { sinTexto } from '../importar/objetos.ts';
import { escribirValor } from '../mongo.ts';
import { crearId, normalizar, nuevoCampo } from '../operaciones.ts';
import { antepasados, SIN_LIMITES, tipoMongo } from '../tipos-mongo.ts';
import { desdeJson, leerTuberia } from '../tuberia.ts';
import { type AvisoImportacion, type Reales, sinReales } from './foto.ts';

/**
 * Convierte las colecciones de una base en un diagrama. Los campos salen del validador, porque los
 * documentos no se leen; una colección sin validador solo muestra los que usan sus índices.
 */

/** Lo que se anota de una colección sin reglas para sus campos. */
export const SIN_VALIDADOR = 'sin validador';

type Esquema = Record<string, unknown>;

const esObjeto = (x: unknown): x is Esquema =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

/** Los nombres que da JSON Schema a los tipos de MongoDB. */
const ALIAS: Record<string, string> = { boolean: 'bool', integer: 'long' };

const CONOCIDAS = {
  comunes: ['bsonType', 'type', 'description', 'title'],
  objeto: ['required', 'properties', 'additionalProperties'],
  lista: ['items', 'minItems', 'maxItems', 'uniqueItems'],
  texto: ['enum', 'minLength', 'maxLength', 'pattern'],
  numero: ['minimum', 'maximum'],
};

/** Un número como texto, venga suelto o con su tipo. */
function numero(valor: unknown): string {
  if (typeof valor === 'number') return String(valor);
  if (!esObjeto(valor)) return '';
  const [dentro] = Object.values(valor);
  return typeof dentro === 'string' ? dentro : '';
}

/** Tipos que admite un esquema, y si también admite null. */
function tiposDe(e: Esquema): { tipos: string[]; conNull: boolean } {
  const escrito = e.bsonType ?? e.type;
  const lista = (Array.isArray(escrito) ? escrito : escrito === undefined ? [] : [escrito])
    .filter((x) => typeof x === 'string')
    .map((x) => ALIAS[x] ?? x);
  return { tipos: lista.filter((x) => x !== 'null'), conNull: lista.includes('null') };
}

export function leerMongo(
  colecciones: ColeccionLeida[],
  vistas: VistaLeida[] = [],
): { contenido: ContenidoDiagrama; reales: Reales; avisos: AvisoImportacion[] } {
  const reales = sinReales();
  reales.ocupados.push(...vistas.map((v) => v.nombre));
  const avisos = new Set<string>();

  const leerColeccion = (coleccion: ColeccionLeida): Tabla => {
    const { nombre, opciones } = coleccion;
    const id = crearId();
    const campos: Campo[] = [];
    const perdidas = new Set<string>();
    const validador = esObjeto(opciones.validator) ? opciones.validator : {};
    const esquema = esObjeto(validador.$jsonSchema) ? validador.$jsonSchema : null;
    for (const clave of Object.keys(validador)) if (clave !== '$jsonSchema') perdidas.add(clave);
    const cerrada = esquema?.additionalProperties === false;

    const revisarClaves = (e: Esquema, grupos: (keyof typeof CONOCIDAS)[]) => {
      const conocidas = ['comunes' as const, ...grupos].flatMap((g) => CONOCIDAS[g]);
      for (const clave of Object.keys(e)) if (!conocidas.includes(clave)) perdidas.add(clave);
    };

    const leerObjeto = (e: Esquema, padre: string | null) => {
      const propiedades = esObjeto(e.properties) ? e.properties : {};
      const requeridos = Array.isArray(e.required) ? e.required : [];
      const nombres = Object.keys(propiedades);
      // Uno requerido puede no decir nada más.
      for (const x of requeridos)
        if (typeof x === 'string' && !nombres.includes(x)) nombres.push(x);
      if (nombres.length && (e.additionalProperties === false) !== cerrada) {
        perdidas.add('additionalProperties');
      }
      if (esObjeto(e.additionalProperties)) perdidas.add('additionalProperties');
      for (const x of nombres) {
        const suyo = propiedades[x];
        leerCampo(x, esObjeto(suyo) ? suyo : {}, padre, requeridos.includes(x));
      }
    };

    const leerCampo = (nombre: string, entero: Esquema, padre: string | null, fijo: boolean) => {
      const fuera = tiposDe(entero);
      const lista = fuera.tipos.length === 1 && fuera.tipos[0] === 'array';
      const e = lista ? (esObjeto(entero.items) ? entero.items : {}) : entero;
      const { tipos, conNull } = lista ? tiposDe(e) : fuera;
      if (lista && (conNull || tipos.includes('array'))) perdidas.add('items');
      if (tipos.length > 1) perdidas.add('bsonType');
      const unico = tipos.length === 1 ? (tipos[0] ?? '') : '';
      const conocido = unico !== 'mixed' && tipoMongo(unico);
      if (unico && !conocido) perdidas.add(unico);
      const tipo = conocido ? unico : 'mixed';
      const objeto = tipo === 'object';
      const numerico = !!tipoMongo(tipo)?.numero;
      const propias = [
        objeto && ('objeto' as const),
        tipo === 'string' && ('texto' as const),
        numerico && ('numero' as const),
      ].filter((x) => x !== false);
      if (lista) revisarClaves(entero, ['lista']);
      revisarClaves(e, propias);
      const valores = tipo === 'string' && Array.isArray(e.enum) ? e.enum : [];
      if (valores.some((x) => typeof x !== 'string' && x !== null)) perdidas.add('enum');
      const comentario = entero.description ?? e.description;
      const campo = nuevoCampo({
        nombre,
        tipo,
        pk: nombre === '_id' && padre === null,
        nulo: !fijo,
        valores: valores.filter((x) => typeof x === 'string'),
        comentario: typeof comentario === 'string' ? comentario.slice(0, 2000) : '',
        mongo: {
          ...SIN_LIMITES,
          padre,
          lista,
          aceptaNull: fuera.conNull,
          minimo: numero(numerico ? e.minimum : e.minLength),
          maximo: numero(numerico ? e.maximum : e.maxLength),
          patron: typeof e.pattern === 'string' ? e.pattern.slice(0, 1000) : '',
          minElementos: lista ? numero(entero.minItems) : '',
          maxElementos: lista ? numero(entero.maxItems) : '',
          sinRepetir: lista && entero.uniqueItems === true,
        },
      });
      campos.push(campo);
      if (objeto) leerObjeto(e, campo.id);
    };

    if (esquema) {
      revisarClaves(esquema, ['objeto']);
      leerObjeto(esquema, null);
    }
    const posicion = campos.findIndex((c) => c.pk);
    const [clave] = posicion < 0 ? [] : campos.splice(posicion, 1);
    campos.unshift(
      clave ??
        // Todos los documentos tienen `_id`, y aquí la base no dice de qué tipo es.
        nuevoCampo({ nombre: '_id', tipo: 'mixed', pk: true, nulo: false, mongo: SIN_LIMITES }),
    );

    /** El campo de una ruta como `direccion.ciudad`. Si no estaba, se agrega sin limitar su tipo. */
    const campoDe = (ruta: string): Campo | undefined => {
      let padre: Campo | undefined;
      for (const parte of ruta.split('.')) {
        const contenedor: string | null = padre?.id ?? null;
        if (padre && padre.tipo !== 'object') {
          if (padre.tipo !== 'mixed') return undefined;
          padre.tipo = 'object';
        }
        let campo = campos.find(
          (c) => c.nombre === parte && (c.mongo?.padre ?? null) === contenedor,
        );
        if (!campo) {
          campo = nuevoCampo({
            nombre: parte,
            tipo: 'mixed',
            mongo: { ...SIN_LIMITES, padre: contenedor },
          });
          campos.push(campo);
          if (esquema) perdidas.add(ruta);
        }
        padre = campo;
      }
      return padre;
    };

    const indices: Indice[] = [];
    for (const i of coleccion.indices) {
      const suNombre = String(i.name ?? '');
      if (suNombre === '_id_') continue;
      const lugar = tr('{nombre}: el índice {nombre2}', { nombre, nombre2: suNombre });
      const pesos = esObjeto(i.weights) ? Object.keys(i.weights) : [];
      const texto = i.key.some(([, valor]) => valor === 'text');
      const llaves: [string, unknown][] = texto ? pesos.map((x) => [x, 'text']) : i.key;
      const raro = texto
        ? i.key.some(([k]) => !k.startsWith('_fts')) || pesos.includes('$**')
        : llaves.some(([k, v]) => (v !== 1 && v !== -1) || k.includes('$**'));
      const suyos = raro ? [] : llaves.map(([k]) => campoDe(k));
      if (raro || !suyos.length || suyos.some((c) => !c)) {
        avisos.add(
          tr('{lugar} es de una clase que Esquemia no tiene, y no se importa.', { lugar }),
        );
        reales.ocupados.push(suNombre);
        continue;
      }
      const deTexto = texto && {
        idioma: IDIOMAS_MONGO.find((x) => x === i.default_language) ?? 'english',
      };
      const ids = suyos.flatMap((c) => (c ? [c.id] : []));
      const [solo, ...mas] = suyos;
      const unico = i.unique === true;
      const caduca = numero(i.expireAfterSeconds);
      const extra = [
        'partialFilterExpression',
        'collation',
        'hidden',
        'wildcardProjection',
        ...(texto && !IDIOMAS_MONGO.some((x) => x === i.default_language)
          ? ['default_language']
          : []),
      ].filter((k) => i[k] !== undefined && i[k] !== false);
      const puedeFaltar = suyos.every(
        (c) => c && (c.nulo || antepasados(campos, c).some((x) => x.nulo || x.mongo?.lista)),
      );
      if ((i.sparse === true) !== (unico && puedeFaltar)) {
        extra.push(i.sparse === true ? 'sparse' : 'sparse: false');
      }
      let llave: string;
      // Un objeto no puede ser único por sí mismo en el diagrama, pero sí con su índice.
      const suyo = solo && !mas.length && !solo.pk && solo.tipo !== 'object';
      if (suyo && unico && !texto && !caduca && i.key[0]?.[1] === 1) {
        solo.unico = true;
        llave = `uq:${solo.id}`;
      } else {
        const id = crearId();
        llave = `in:${id}`;
        indices.push({
          id,
          nombre: suNombre,
          campos: ids,
          unico,
          mongo: {
            descendentes: texto ? [] : ids.filter((_, n) => i.key[n]?.[1] === -1),
            texto,
            caduca,
            ...deTexto,
          },
        });
      }
      reales.nombres[llave] = suNombre;
      if (extra.length) {
        reales.detalles[llave.startsWith('in:') ? llave.slice(3) : llave] = extra.join(', ');
        avisos.add(
          tr('{lugar} tiene {detalles}, que Esquemia no guarda.', {
            lugar,
            detalles: extra.join(', '),
          }),
        );
      }
    }

    if (!esquema) {
      reales.opciones[id] = SIN_VALIDADOR;
      avisos.add(
        tr('{nombre} no tiene validador: solo se dibujan los campos de sus índices.', { nombre }),
      );
    }
    for (const x of ['capped', 'timeseries', 'clusteredIndex', 'collation', 'encryptedFields']) {
      if (opciones[x]) perdidas.add(x);
    }
    if (opciones.validationLevel === 'moderate' || opciones.validationLevel === 'off') {
      perdidas.add(`validationLevel: ${opciones.validationLevel}`);
    }
    if (perdidas.size) {
      const detalles = [...perdidas].slice(0, 20).join(', ');
      reales.detalles[id] = detalles;
      avisos.add(
        tr('{lugar} tiene {detalles}, que Esquemia no guarda.', { lugar: nombre, detalles }),
      );
    }
    return {
      id,
      nombre,
      x: 0,
      y: 0,
      color: 'verde',
      comentario:
        typeof esquema?.description === 'string' ? esquema.description.slice(0, 2000) : '',
      campos: enOrden(campos),
      indices,
      restricciones: [],
      mongo: { cerrada, accion: opciones.validationAction === 'warn' ? 'warn' : 'error' },
    };
  };

  const tablas = colecciones.map(leerColeccion);
  const objetos: Objeto[] = [];
  const perdidas = new Set<string>();
  for (const { nombre, coleccion, pasos } of vistas) {
    const origen = tablas.find((t) => t.nombre === coleccion)?.id;
    const sql = origen ? pasosEscritos(pasos) : '';
    if (origen && sql) {
      objetos.push({ id: crearId(), clase: 'vista', nombre, sql, coleccion: origen, x: 0, y: 0 });
    } else perdidas.add(nombre);
  }
  if (perdidas.size) avisos.add(sinTexto(new Map([['vista', perdidas]])));
  return {
    contenido: normalizar({
      tablas,
      relaciones: [],
      ...(objetos.length && { objetos: objetos.slice(0, 1000) }),
    }),
    reales,
    avisos: [...avisos].map((mensaje) => ({ mensaje })),
  };
}

/** Los campos que se agregaron por un índice van dentro de su objeto. */
function enOrden(campos: Campo[]): Campo[] {
  const recorrer = (padre: string | null): Campo[] =>
    campos.filter((c) => (c.mongo?.padre ?? null) === padre).flatMap((c) => [c, ...recorrer(c.id)]);
  return recorrer(null);
}

/** Los pasos de una vista como se escriben en el editor, o vacío si llevan algo que no admite. */
function pasosEscritos(pasos: unknown[]): string {
  try {
    const escrito = escribirValor(desdeJson(pasos));
    leerTuberia(escrito);
    return escrito.length > 200_000 ? '' : escrito;
  } catch (e) {
    if (e instanceof ErrorLectura) return '';
    throw e;
  }
}
