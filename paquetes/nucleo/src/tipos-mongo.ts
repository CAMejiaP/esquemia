import type { Campo, CampoMongo } from './diagrama.ts';
import type { Frase } from './idioma.ts';

export interface TipoMongo {
  /** El nombre que usa MongoDB en `bsonType`. `mixed` es propio: no limita el tipo. */
  nombre: string;
  descripcion: Frase;
  numero?: boolean;
}

export const TIPOS_MONGO: readonly TipoMongo[] = [
  { nombre: 'string', descripcion: 'Texto' },
  { nombre: 'int', descripcion: 'Entero de hasta 2 147 483 647', numero: true },
  { nombre: 'long', descripcion: 'Entero muy grande', numero: true },
  { nombre: 'double', descripcion: 'Número con decimales aproximados', numero: true },
  { nombre: 'decimal', descripcion: 'Número con decimales exactos, para dinero', numero: true },
  { nombre: 'number', descripcion: 'Cualquier número', numero: true },
  { nombre: 'bool', descripcion: 'Verdadero o falso' },
  { nombre: 'date', descripcion: 'Fecha y hora' },
  { nombre: 'objectId', descripcion: 'Identificador de MongoDB' },
  { nombre: 'object', descripcion: 'Objeto con campos dentro' },
  { nombre: 'binData', descripcion: 'Datos binarios' },
  { nombre: 'mixed', descripcion: 'Cualquier tipo' },
];

const porNombre = new Map(TIPOS_MONGO.map((t) => [t.nombre, t]));

export const tipoMongo = (nombre: string): TipoMongo | undefined => porNombre.get(nombre);

export const SIN_LIMITES: CampoMongo = {
  padre: null,
  lista: false,
  aceptaNull: false,
  minimo: '',
  maximo: '',
  patron: '',
  minElementos: '',
  maxElementos: '',
  sinRepetir: false,
};

/** Quita lo que el tipo no admite. `_id` siempre existe, no se repite y no puede ser una lista. */
export function normalizarCampoMongo(campo: Campo): Campo {
  const m = campo.mongo ?? SIN_LIMITES;
  const esTexto = campo.tipo === 'string';
  const conLimites = esTexto || !!tipoMongo(campo.tipo)?.numero;
  const lista = m.lista && !campo.pk;
  return {
    ...campo,
    parametros: '',
    valores: esTexto ? campo.valores : [],
    nulo: campo.nulo && !campo.pk,
    unico: campo.unico && !campo.pk && campo.tipo !== 'object',
    porDefecto: campo.pk || campo.tipo === 'object' ? null : campo.porDefecto,
    mongo: {
      padre: m.padre,
      lista,
      aceptaNull: m.aceptaNull && !campo.pk,
      minimo: conLimites ? m.minimo : '',
      maximo: conLimites ? m.maximo : '',
      patron: esTexto ? m.patron : '',
      minElementos: lista ? m.minElementos : '',
      maxElementos: lista ? m.maxElementos : '',
      sinRepetir: lista && m.sinRepetir,
    },
  };
}

const padreDe = (c: Campo) => c.mongo?.padre ?? null;

/** Pone cada campo detrás del objeto que lo contiene, y quita los que se quedaron sin él. */
export function ordenarArbol(campos: Campo[]): Campo[] {
  const hijos = Map.groupBy(campos, padreDe);
  const recorrer = (padre: string | null): Campo[] =>
    (hijos.get(padre) ?? []).flatMap((c) => [c, ...(c.tipo === 'object' ? recorrer(c.id) : [])]);
  return recorrer(null);
}

/** Objetos que contienen a un campo, de fuera hacia dentro. */
export function antepasados(campos: Campo[], campo: Campo): Campo[] {
  const padre = campos.find((c) => c.id === padreDe(campo));
  return padre ? [...antepasados(campos, padre), padre] : [];
}

/** `direccion.ciudad`, como se escribe en una consulta. */
export const rutaCampo = (campos: Campo[], campo: Campo): string =>
  [...antepasados(campos, campo), campo].map((c) => c.nombre).join('.');
