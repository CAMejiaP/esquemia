import { z } from 'zod';
import type { ContenidoDiagrama } from './diagrama.ts';
import { iguales, normalizar } from './operaciones.ts';

/**
 * Lo que cambió entre dos contenidos, y nada más. Así varias personas editan a la vez: cada cambio
 * se aplica sobre lo que haya en ese momento. Si dos tocan el mismo dato, queda el último; si una
 * borra lo que otra cambiaba, queda borrado. Aplicarlo dos veces da lo mismo que aplicarlo una.
 */
export interface Parche {
  /** Datos que se reemplazan enteros. */
  poner?: Record<string, unknown> | undefined;
  quitar?: string[] | undefined;
  /** Objetos de los que solo cambió una parte. */
  dentro?: Record<string, Parche> | undefined;
  listas?: Record<string, ParcheLista> | undefined;
}

/** Cambios en una lista cuyos elementos tienen `id`. */
export interface ParcheLista {
  quitar?: string[] | undefined;
  /** Cada uno va detrás de `tras`, o al principio. */
  poner?: { valor: ConId; tras: string | null }[] | undefined;
  cambiar?: Record<string, Parche> | undefined;
  /** Todos los `id`, si los que ya estaban cambiaron de orden. */
  orden?: string[] | undefined;
}

type ConId = { id: string; [clave: string]: unknown };
type Objeto = Record<string, unknown>;

const texto = z.string().max(100);
const conId = z.looseObject({ id: texto });
/** Un diagrama no llega a la mitad de esto. Sin tope, leer un parche podría agotar la pila. */
const NIVELES = 12;
const parcheDe = (niveles: number): z.ZodType<Parche> => {
  if (!niveles) return z.never();
  const interior = parcheDe(niveles - 1);
  return z.strictObject({
    poner: z.record(texto, z.unknown()).optional(),
    quitar: z.array(texto).optional(),
    dentro: z.record(texto, interior).optional(),
    listas: z.record(texto, listaDe(interior)).optional(),
  });
};
const listaDe = (interior: z.ZodType<Parche>): z.ZodType<ParcheLista> =>
  z.strictObject({
    quitar: z.array(texto).optional(),
    poner: z.array(z.object({ valor: conId, tras: texto.nullable() })).optional(),
    cambiar: z.record(texto, interior).optional(),
    orden: z.array(texto).optional(),
  });

export const parcheRecibido = parcheDe(NIVELES);

export const envioCambio = z.object({
  /** Última revisión que tiene quien envía: la respuesta trae lo que le falta. */
  desde: z.number().int(),
  /** Identifica el envío, por si se repite al perderse la respuesta. */
  envio: texto.min(1),
  parche: parcheRecibido,
  /** Conserva en el historial lo que había, aunque se guardara hace un momento. */
  aparte: z.boolean().default(false),
});

export const estaVacio = (p: Parche | ParcheLista) =>
  Object.values(p).every((x) => x === undefined);

const esObjeto = (x: unknown): x is Objeto =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const esListaConId = (x: unknown): x is ConId[] =>
  Array.isArray(x) && x.every((e) => esObjeto(e) && typeof e.id === 'string');

/** Un dato vacío no se manda, para que `estaVacio` y el mensaje sean simples. */
const siTiene = <T extends object>(x: T): T | undefined => (Object.keys(x).length ? x : undefined);

function compacto<T extends object>(x: T): T {
  return Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) as T;
}

function entreObjetos(antes: Objeto, despues: Objeto): Parche {
  const poner = new Map<string, unknown>();
  const quitar: string[] = [];
  const dentro = new Map<string, Parche>();
  const listas = new Map<string, ParcheLista>();
  for (const clave of new Set([...Object.keys(antes), ...Object.keys(despues)])) {
    const a = antes[clave];
    const b = despues[clave];
    if (a === b) continue;
    if (b === undefined) quitar.push(clave);
    else if (esListaConId(b) && (a === undefined || esListaConId(a)) && (a?.length || b.length)) {
      const p = entreListas(a ?? [], b);
      if (!estaVacio(p)) listas.set(clave, p);
    } else if (esObjeto(a) && esObjeto(b)) {
      const p = entreObjetos(a, b);
      if (!estaVacio(p)) dentro.set(clave, p);
    } else if (!iguales(a, b)) poner.set(clave, b);
  }
  return compacto({
    poner: siTiene(Object.fromEntries(poner)),
    quitar: siTiene(quitar),
    dentro: siTiene(Object.fromEntries(dentro)),
    listas: siTiene(Object.fromEntries(listas)),
  });
}

function entreListas(antes: ConId[], despues: ConId[]): ParcheLista {
  if (antes === despues) return {};
  const viejos = new Map(antes.map((x) => [x.id, x]));
  const nuevos = new Set(despues.map((x) => x.id));
  const cambiar = new Map<string, Parche>();
  const poner: NonNullable<ParcheLista['poner']> = [];
  despues.forEach((x, i) => {
    const viejo = viejos.get(x.id);
    if (!viejo) poner.push({ valor: x, tras: despues[i - 1]?.id ?? null });
    else if (viejo !== x) {
      const p = entreObjetos(viejo, x);
      if (!estaVacio(p)) cambiar.set(x.id, p);
    }
  });
  const siguen = antes.filter((x) => nuevos.has(x.id));
  const estaban = despues.filter((x) => viejos.has(x.id));
  return compacto({
    quitar: siTiene(antes.filter((x) => !nuevos.has(x.id)).map((x) => x.id)),
    poner: siTiene(poner),
    cambiar: siTiene(Object.fromEntries(cambiar)),
    orden: siguen.some((x, i) => x.id !== estaban[i]?.id) ? despues.map((x) => x.id) : undefined,
  });
}

function enObjeto(o: Objeto, p: Parche): Objeto {
  if (estaVacio(p)) return o;
  const claves = new Map(Object.entries(o));
  for (const [clave, valor] of Object.entries(p.poner ?? {})) claves.set(clave, valor);
  for (const clave of p.quitar ?? []) claves.delete(clave);
  for (const [clave, parte] of Object.entries(p.dentro ?? {})) {
    const actual = claves.get(clave);
    // Si otra persona lo quitó, sigue quitado.
    if (esObjeto(actual)) claves.set(clave, enObjeto(actual, parte));
  }
  for (const [clave, lista] of Object.entries(p.listas ?? {})) {
    const actual = claves.get(clave);
    if (actual === undefined || esListaConId(actual)) {
      claves.set(clave, enLista(actual ?? [], lista));
    }
  }
  return Object.fromEntries(claves);
}

function enLista(actual: ConId[], p: ParcheLista): ConId[] {
  const quitar = new Set(p.quitar);
  const cambiar = new Map(Object.entries(p.cambiar ?? {}));
  const lista = actual
    .filter((x) => !quitar.has(x.id))
    .map((x) => {
      const parte = cambiar.get(x.id);
      return parte ? ({ ...enObjeto(x, parte), id: x.id } as ConId) : x;
    });
  const poner = p.poner?.length ? conNuevos(lista, p.poner) : lista;
  return p.orden ? reordenar(poner, p.orden) : poner;
}

/** Pone cada elemento detrás de su vecino, sin recorrer la lista otra vez por cada uno. */
function conNuevos(lista: ConId[], nuevos: NonNullable<ParcheLista['poner']>): ConId[] {
  const valores = new Map(lista.map((x) => [x.id, x]));
  // `null` va antes del primero, y el último no tiene siguiente.
  const siguiente = new Map<string | null, string | undefined>();
  let ultimo: string | null = null;
  for (const { id } of lista) {
    siguiente.set(ultimo, id);
    ultimo = id;
  }
  for (const { valor, tras } of nuevos) {
    const { id } = valor;
    if (!valores.has(id)) {
      const vecino: string | null = tras === null || valores.has(tras) ? tras : ultimo;
      siguiente.set(id, siguiente.get(vecino));
      siguiente.set(vecino, id);
      if (vecino === ultimo) ultimo = id;
    }
    valores.set(id, valor);
  }
  const orden: ConId[] = [];
  for (let id = siguiente.get(null); id !== undefined; id = siguiente.get(id)) {
    orden.push(valores.get(id) as ConId);
  }
  return orden;
}

/** Lo que `orden` no conoce lo agregó otra persona: se queda detrás de su vecino. */
function reordenar(lista: ConId[], orden: string[]): ConId[] {
  const porId = new Map(lista.map((x) => [x.id, x]));
  const conocidos = new Set(orden);
  const detras = new Map<string, ConId[]>([['', []]]);
  let vecino = '';
  for (const x of lista) {
    if (conocidos.has(x.id)) {
      vecino = x.id;
      detras.set(vecino, []);
    } else detras.get(vecino)?.push(x);
  }
  return [
    ...(detras.get('') ?? []),
    ...[...conocidos].flatMap((id) => {
      const x = porId.get(id);
      return x ? [x, ...(detras.get(id) ?? [])] : [];
    }),
  ];
}

export const diferencia = (antes: ContenidoDiagrama, despues: ContenidoDiagrama): Parche =>
  antes === despues ? {} : entreObjetos(antes, despues);

/** Aplicar la diferencia entre dos contenidos al primero da exactamente el segundo. */
export const aplicarParche = (c: ContenidoDiagrama, p: Parche): ContenidoDiagrama =>
  enObjeto(c, p) as ContenidoDiagrama;

/** Aplica cambios hechos sobre otro contenido, y repara lo que haya quedado suelto. */
export const mezclar = (c: ContenidoDiagrama, p: Parche): ContenidoDiagrama =>
  estaVacio(p) ? c : normalizar(aplicarParche(c, p));
