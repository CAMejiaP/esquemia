import { z } from 'zod';
import { type Diferencia, diferencias, traer } from './cambios/diferencias.ts';
import { type FotoBase, fotoVacia } from './cambios/foto.ts';
import { generarCambios } from './cambios/generar.ts';
import { fotoDe } from './cambios/leer.ts';
import { type ContenidoDiagrama, opcionesBase } from './diagrama.ts';
import { mensaje, tr } from './idioma.ts';
import type { Motor } from './motor.ts';
import { generarScript } from './motores.ts';
import { iguales } from './operaciones.ts';
import { diferencia, mezclar } from './parche.ts';
import type { RolProyecto } from './proyecto.ts';

/** Cambios que se hacen en una copia del diagrama, y que otra persona revisa antes de que lleguen. */

export const ESTADOS_PROPUESTA = [
  'borrador',
  'revision',
  /** Quien la revisó pidió corregir algo. */
  'cambios',
  'aprobada',
  'cerrada',
] as const;
export type EstadoPropuesta = (typeof ESTADOS_PROPUESTA)[number];

export const estaAbierta = (e: EstadoPropuesta) => e !== 'aprobada' && e !== 'cerrada';

const MAXIMO_TEXTO = 4000;
const texto = z
  .string()
  .trim()
  .max(MAXIMO_TEXTO, mensaje('Usa como máximo {maximo} caracteres.', { maximo: MAXIMO_TEXTO }));
const lleno = texto.min(1, mensaje('Escribe un comentario.'));

/**
 * En qué diagramas un cambio se vuelve propuesta en vez de aplicarse. Es el único sitio que lo decide:
 * con `() => true` serían todos.
 */
export const pideAprobacion = (d: {
  /** El dueño pidió aprobación con el escudo. */
  escudo: boolean;
  /** Se leyó de una base real, o se comparó con ella. */
  deBase: boolean;
}) => d.escudo || d.deBase;

/** Con `seguir`, continúa la que ya tenga abierta esa persona en vez de empezar otra. */
export const propuestaNueva = z.object({ seguir: z.boolean().default(false) });

export const pedidoAprobacion = z.object({
  titulo: z
    .string()
    .trim()
    // Va en el asunto de un correo.
    .transform((x) => x.replace(/\s+/g, ' '))
    .pipe(
      z
        .string()
        .min(1, mensaje('Escribe un título.'))
        .max(120, mensaje('Usa como máximo {maximo} caracteres.', { maximo: 120 })),
    ),
  motivo: texto.default(''),
  revisores: z.array(z.number().int()).max(50).default([]),
});

export const comentarioNuevo = z.object({
  texto: lleno,
  /** El cambio del que habla, como `campo:abc`. */
  elemento: z.string().max(60).nullable().default(null),
});
export const pedidoCambios = z.object({ texto: lleno });

/** Lo que tenía a la vista quien decide: si algo cambió mientras tanto, tiene que verlo antes. */
const visto = { revision: z.number().int(), revisionDestino: z.number().int() };
export const aprobacion = z.object({ ...visto, texto: texto.default('') });
export const aplicacion = z.object(visto);
/** Quien ensayó el script dice con qué lo hizo y cómo salió. */
export const ensayoHecho = z.object({
  ...visto,
  /** Cuándo se leyó la base con la que se hizo el script, si se leyó. */
  foto: z.string().max(100).nullable(),
  bien: z.boolean(),
});
/** Con `vacia`, solo si ya no cambia nada. */
export const cierre = z.object({ vacia: z.boolean().default(false) });

const lado = z.enum(['diagrama', 'propuesta']);
export type Lado = z.infer<typeof lado>;
export const eleccionChoques = z.object({
  ...visto,
  /** Por cada choque, con cuál de los dos quedarse. */
  elegidas: z.record(z.string().max(60), lado),
});

export const proteccion = z.object({ protegido: z.boolean() });

export interface PersonaPropuesta {
  id: number;
  nombre: string;
}

/** `pide`, `corregir`, `aprueba` y `cierra` son los pasos que dio la propuesta. */
export const CLASES_COMENTARIO = ['comenta', 'pide', 'corregir', 'aprueba', 'cierra'] as const;
export type ClaseComentario = (typeof CLASES_COMENTARIO)[number];

export interface ComentarioPropuesta {
  id: number;
  clase: ClaseComentario;
  /** Nula si ya no tiene cuenta. */
  persona: PersonaPropuesta | null;
  elemento: string | null;
  /** Cómo se llamaba el cambio al comentarlo, por si después ya no está. */
  sobre: string;
  texto: string;
  fecha: string;
}

export interface ResumenPropuesta {
  id: number;
  /** Vacío mientras nadie se lo puso. */
  titulo: string;
  estado: EstadoPropuesta;
  autor: PersonaPropuesta | null;
  diagrama: { id: number; nombre: string; motor: Motor };
  fechaModificacion: string;
  /** Quien pregunta tiene que revisarla o corregirla. */
  teToca: boolean;
  /** Si lo aprobado ya está en la base real. Nulo si no se sabe, o si no hay nada que ejecutar. */
  enBase: boolean | null;
}

export interface Propuesta extends ResumenPropuesta {
  motivo: string;
  proyecto: { id: number; nombre: string };
  rol: RolProyecto;
  esMia: boolean;
  puedeAprobar: boolean;
  puedeCerrar: boolean;
  revisores: PersonaPropuesta[];
  /** A quiénes se les puede pedir que la revisen. */
  posibles: PersonaPropuesta[];
  aprobadaPor: PersonaPropuesta | null;
  /** El diagrama sin la propuesta, y como quedaría con ella. */
  antes: ContenidoDiagrama;
  despues: ContenidoDiagrama;
  choques: Diferencia[];
  /** El diagrama cambió desde que se hizo la copia. */
  atrasada: boolean;
  revision: number;
  revisionDestino: number;
  comentarios: ComentarioPropuesta[];
  ensayo: EnsayoPropuesta | null;
}

/** El último ensayo del script de una propuesta. */
export interface EnsayoPropuesta {
  /** Nulo si ya no tiene cuenta. */
  persona: PersonaPropuesta | null;
  fecha: string;
  bien: boolean;
  /** Nada cambió desde entonces: el script es el que se ensayó. */
  vigente: boolean;
}

/** Lo que solo es presentación: dónde está cada cosa, su color y lo que no llega a la base. */
function sinPresentacion(contenido: ContenidoDiagrama) {
  const { areas: _, notas: __, callados: ___, descripcion: ____, ...c } = contenido;
  return {
    ...c,
    tipos: c.tipos ?? [],
    tablas: c.tablas.map((t) => ({ ...t, x: 0, y: 0, color: '' })),
    objetos: (c.objetos ?? []).map(({ prueba: _, descripcion: __, ...o }) => ({
      ...o,
      x: 0,
      y: 0,
    })),
  };
}

/** Si dos diagramas solo se distinguen en cómo se ven. */
export const mismaEstructura = (a: ContenidoDiagrama, b: ContenidoDiagrama) =>
  a === b ||
  (a.tablas === b.tablas &&
    a.relaciones === b.relaciones &&
    a.objetos === b.objetos &&
    a.tipos === b.tipos &&
    a.base === b.base) ||
  iguales(sinPresentacion(a), sinPresentacion(b));

/** Lo que cambia de un diagrama a otro. `base` es lo que se quita y `diagrama`, lo que se agrega. */
export const cambiosEntre = (
  motor: Motor,
  antes: ContenidoDiagrama,
  despues: ContenidoDiagrama,
): Diferencia[] => (antes === despues ? [] : diferencias(motor, fotoVacia(antes), despues));

/** Las tablas en las que algo cambió, contando los dos lados de cada relación. */
function tocadas(cambios: Diferencia[], ...en: ContenidoDiagrama[]): Set<string> {
  const relaciones = en.flatMap((c) => c.relaciones);
  return new Set(
    cambios.flatMap((d) => [
      ...(d.clase === 'tabla' && d.estado === 'base' ? [] : [d.tabla]),
      ...relaciones
        // Una relación que se quita no es algo que se pierda con la tabla.
        .filter((r) => d.estado !== 'base' && d.id === `relacion:${r.id}`)
        .flatMap((r) => [r.origen, r.destino]),
    ]),
  );
}
const quitadas = (cambios: Diferencia[], cuales: Set<string>) =>
  cambios.filter((d) => d.clase === 'tabla' && d.estado === 'base' && cuales.has(d.tabla));

/** Si un índice o una relación sigue usando los mismos campos. */
function llegaEntero(de: ContenidoDiagrama, a: ContenidoDiagrama, { clase, id }: Diferencia) {
  const suyos = (c: ContenidoDiagrama) => {
    if (clase === 'indice') {
      const i = c.tablas.flatMap((t) => t.indices).find((x) => `indice:${x.id}` === id);
      return i?.campos.join();
    }
    const r = clase === 'relacion' && c.relaciones.find((x) => `relacion:${x.id}` === id);
    return r ? r.pares.map((p) => `${p.origen}>${p.destino}`).join() : undefined;
  };
  const campos = suyos(de);
  return campos === undefined || campos === suyos(a);
}

/**
 * Lleva al diagrama lo que se cambió en una copia que salió de `partida`. Un choque es algo que
 * los dos lados cambiaron, o que uno cambió y el otro quitó: lo resuelve una persona.
 */
export function juntar(
  motor: Motor,
  partida: ContenidoDiagrama,
  actual: ContenidoDiagrama,
  copia: ContenidoDiagrama,
): { contenido: ContenidoDiagrama; choques: Diferencia[] } {
  const contenido = mezclar(actual, diferencia(partida, copia));
  if (mismaEstructura(partida, actual)) return { contenido, choques: [] };
  const ids = (lista: Diferencia[]) => new Set(lista.map((d) => d.id));
  const suyos = cambiosEntre(motor, partida, actual);
  const enDiagrama = ids(suyos);
  const enCopia = cambiosEntre(motor, partida, copia);
  const deCopia = ids(enCopia);
  const llegan = cambiosEntre(motor, actual, contenido);
  const llegados = ids(llegan);
  const distintos = cambiosEntre(motor, actual, copia);
  const hay = ids(distintos);

  const chocan = new Set<string>();
  // De una tabla que falta en un lado solo se sabe que falta: ella es el choque, y no sus partes.
  const anotar = (d: Diferencia) => {
    if (hay.has(d.id)) chocan.add(d.id);
    else if (hay.has(`tabla:${d.tabla}`)) chocan.add(`tabla:${d.tabla}`);
  };
  for (const d of enCopia) {
    if (enDiagrama.has(d.id) || !llegados.has(d.id)) anotar(d);
  }
  // La mezcla cambiaría algo que la propuesta no tocó, y que el diagrama estrenó mientras tanto.
  for (const d of llegan) {
    if (!deCopia.has(d.id)) anotar(d);
  }
  // Si un lado quitó un campo que el otro acaba de usar, el índice o la relación llegarían cojos.
  for (const [lado, cambios, otros] of [
    [copia, enCopia, enDiagrama],
    [actual, suyos, deCopia],
  ] as const) {
    for (const d of cambios) {
      if (!otros.has(d.id) && !llegaEntero(lado, contenido, d)) anotar(d);
    }
  }
  // Quitar una tabla también quita lo que el otro lado le hizo mientras tanto.
  for (const d of [
    ...quitadas(suyos, tocadas(enCopia, partida, copia)),
    ...quitadas(enCopia, tocadas(suyos, partida, actual)),
  ]) {
    anotar(d);
  }
  return { contenido, choques: distintos.filter((d) => chocan.has(d.id)) };
}

/** Lo mismo que `juntar`, con los choques resueltos: el resultado ya parte del diagrama actual. */
export function resolverChoques(
  motor: Motor,
  partida: ContenidoDiagrama,
  actual: ContenidoDiagrama,
  copia: ContenidoDiagrama,
  elegidas: Record<string, Lado>,
): ContenidoDiagrama {
  const { contenido } = juntar(motor, partida, actual, copia);
  const quedarse = (c: ContenidoDiagrama, cual: Lado, lado: ContenidoDiagrama) => {
    const ids = Object.entries(elegidas).flatMap(([id, x]) => (x === cual ? [id] : []));
    if (!ids.length) return c;
    // Una tabla vuelve con sus relaciones, que se fueron con ella.
    const vuelven = new Set(ids.filter((id) => !c.tablas.some((t) => `tabla:${t.id}` === id)));
    const suyas = lado.relaciones.filter(
      (r) => vuelven.has(`tabla:${r.origen}`) || vuelven.has(`tabla:${r.destino}`),
    );
    const todas = [...ids, ...suyas.map((r) => `relacion:${r.id}`)];
    return traer(motor, fotoVacia(lado), c, todas).contenido;
  };
  return quedarse(quedarse(contenido, 'diagrama', actual), 'propuesta', copia);
}

/**
 * Las tablas y vistas donde cambia algo que `cambiosEntre` no cuenta, como el orden de los campos o un
 * comentario que ese motor no guarda. Quien revisa tiene que saber que también se aprueba.
 */
export function cambiosMenores(
  motor: Motor,
  antes: ContenidoDiagrama,
  despues: ContenidoDiagrama,
): { en: string[]; opciones: boolean } {
  if (mismaEstructura(antes, despues)) return { en: [], opciones: false };
  const ids = cambiosEntre(motor, antes, despues).map((d) => d.id);
  const { contenido } = traer(motor, fotoVacia(despues), antes, ids);
  const contado = sinPresentacion(contenido);
  const final = sinPresentacion(despues);
  const distintos = <T extends { id: string; nombre: string }>(a: T[], b: T[]) => {
    const suyos = new Map(a.map((x) => [x.id, x]));
    return b.flatMap((x) => (iguales(suyos.get(x.id), x) ? [] : [x.nombre]));
  };
  return {
    en: [
      ...distintos(contado.tipos, final.tipos),
      ...distintos(contado.tablas, final.tablas),
      ...distintos(contado.objetos, final.objetos),
    ],
    opciones: !iguales(opcionesBase(antes), opcionesBase(despues)),
  };
}

export type Marca = 'nueva' | 'cambia' | 'quita';

/**
 * El diagrama con la propuesta y, además, con lo que ella quita, para ver las dos cosas a la vez.
 * Las marcas van por clase e id, como `campo:abc`.
 */
export function conMarcas(
  motor: Motor,
  antes: ContenidoDiagrama,
  despues: ContenidoDiagrama,
): { contenido: ContenidoDiagrama; cambios: Diferencia[]; marcas: Map<string, Marca> } {
  const cambios = cambiosEntre(motor, antes, despues);
  const quitados = cambios.filter((d) => d.estado === 'base').map((d) => d.id);
  const marcas = { diagrama: 'nueva', distinta: 'cambia', base: 'quita' } as const;
  return {
    contenido: quitados.length
      ? traer(motor, fotoVacia(antes), despues, quitados).contenido
      : despues,
    cambios,
    marcas: new Map(cambios.map((d) => [d.id, marcas[d.estado]])),
  };
}

/**
 * Cómo quedaría una base hecha con el diagrama. Leer su propio script da lo que el diagrama no sabe:
 * los nombres que pone cada motor y qué depende de qué, sin lo cual un cambio de clave o de relación
 * no se puede ejecutar.
 */
function fotoDelDiagrama(motor: Motor, origen: string, c: ContenidoDiagrama): FotoBase {
  const vacia = { ...fotoVacia(c), origen };
  if (motor === 'mongodb') return vacia;
  try {
    const script = generarScript(motor, c.base ? { ...c, base: { ...c.base, crear: false } } : c);
    const foto = fotoDe(motor, { script, base: '', esquema: '' }, origen, c);
    return diferencias(motor, foto, c).length ? vacia : foto;
  } catch {
    // Un diagrama con errores puede dar un script que no se entiende.
    return vacia;
  }
}

/** Desde qué base se hacen los cambios de una propuesta. */
export function fotoDePropuesta(
  { motor, nombre }: { motor: Motor; nombre: string },
  foto: FotoBase | null,
  antes: ContenidoDiagrama,
): FotoBase {
  // Con la base leída, el script usa los nombres que las cosas tienen ahí. Si no estaba igual que el
  // diagrama, llevaría también cambios que no son de esta propuesta.
  const sirve = foto && !diferencias(motor, foto, antes).length;
  return sirve ? foto : fotoDelDiagrama(motor, nombre, antes);
}

/** El script de una propuesta. Mientras no se apruebe, lo dice en su primera línea. */
export function scriptPropuesta(
  diagrama: { motor: Motor; nombre: string },
  foto: FotoBase | null,
  antes: ContenidoDiagrama,
  despues: ContenidoDiagrama,
  aprobada: boolean,
) {
  const { motor } = diagrama;
  const desde = fotoDePropuesta(diagrama, foto, antes);
  const { script, advertencias } = generarCambios(motor, desde, despues);
  return { script: aprobada ? script : conAviso(motor, script), advertencias };
}

/** Marca un script que todavía no se debe ejecutar. */
export const conAviso = (motor: Motor, script: string) =>
  script &&
  `${motor === 'mongodb' ? '//' : '--'} ${tr('SIN APROBAR: nadie ha aprobado esta propuesta. No ejecutes esto en tu base.')}\n${script}`;
