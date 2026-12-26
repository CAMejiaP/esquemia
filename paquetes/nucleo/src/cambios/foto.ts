import { z } from 'zod';
import { type ContenidoDiagrama, contenidoDiagrama } from '../diagrama.ts';

/**
 * Lo que una base tenía la última vez que se leyó. El diagrama no guarda cómo se llaman sus claves
 * ni sus relaciones, y para cambiarlas hace falta el nombre: aquí está, junto con lo demás que el
 * diagrama no puede decir.
 */

const textos = z.record(z.string().max(60), z.string().max(4000));
const ids = z.array(z.string().max(60)).max(100_000);

const reales = z.object({
  /**
   * Cómo se llama cada cosa en la base. La llave junta qué es y su id: `pk:` y una tabla; `uq:`,
   * `tipo:`, `df:` o `tr:` y un campo; `dom:` y la regla de un tipo propio; `in:` y un índice; `ck:` y una condición; `fk:` o `ix:` (su
   * índice) y una relación; `nn:`, la condición de Oracle que solo hace obligatorio un campo. Si hay varias iguales, las otras terminan en `#2`, `#3`…
   */
  nombres: textos,
  /** Llaves de los únicos que son una restricción de la tabla y no solo un índice. */
  restricciones: ids,
  /** El tipo de cada campo como lo escribe la base. */
  tipos: textos,
  /** El COLLATE o el juego de caracteres propio de un campo. */
  colaciones: textos,
  /** Lo que un campo o un índice tiene de más, y el diagrama no guarda. */
  detalles: textos,
  /** Campos que calcula la base. */
  calculados: ids,
  /** Campos de PostgreSQL que se numeran con una secuencia aparte. */
  seriales: ids,
  /** Nombres de lo que no se dibuja, como vistas y funciones, para no repetirlos. */
  ocupados: z.array(z.string().max(1000)).max(100_000),
  /** En SQLite, los índices y disparadores de cada tabla que no están en el diagrama. */
  otros: z.record(z.string().max(60), z.array(z.string().max(100_000)).max(1000)),
  /** En SQLite, lo que va después de los campos, como STRICT. En MongoDB, si no hay validador. */
  opciones: textos,
});
export type Reales = z.infer<typeof reales>;

export const sinReales = (): Reales => ({
  nombres: {},
  restricciones: [],
  tipos: {},
  colaciones: {},
  detalles: {},
  calculados: [],
  seriales: [],
  ocupados: [],
  otros: {},
  opciones: {},
});

export const avisoImportacion = z.object({
  mensaje: z.string().max(5000),
  linea: z.number().int().optional(),
});
export type AvisoImportacion = z.infer<typeof avisoImportacion>;

export const fotoBase = z.object({
  /** Con los mismos ids que el diagrama en todo lo que está en los dos. */
  contenido: contenidoDiagrama,
  reales,
  avisos: z.array(avisoImportacion).max(10_000),
  /** De dónde salió: el nombre de la conexión o del archivo. */
  origen: z.string().max(300),
  /** La base donde están las tablas, y su esquema en los motores que los tienen. */
  base: z.string().max(300),
  esquema: z.string().max(300),
  /** El servidor guarda los nombres de tablas en minúsculas (MySQL en Windows, por ejemplo). */
  tablasEnMinusculas: z.boolean().optional(),
  /** Es un MySQL viejo, que acepta las condiciones (CHECK) y no las guarda. */
  sinCondiciones: z.boolean().optional(),
  /** Le pone la fecha actual al primer TIMESTAMP obligatorio de cada tabla, aunque no se pida. */
  fechasSolas: z.boolean().optional(),
  /** La cuenta no puede ver si hay funciones, procedimientos o triggers. */
  sinRutinas: z.boolean().optional(),
  /** No es una base: es otro diagrama, y lo que le falta se quitó a propósito. */
  deDiagrama: z.boolean().optional(),
  fecha: z.iso.datetime(),
});
export type FotoBase = z.infer<typeof fotoBase>;

/** La foto de una base sin tablas. */
export const fotoVacia = (contenido: ContenidoDiagrama): FotoBase => ({
  contenido,
  reales: sinReales(),
  avisos: [],
  origen: '',
  base: '',
  esquema: '',
  deDiagrama: true,
  fecha: new Date().toISOString(),
});

/** Lo que hay en la base y no se pudo llevar al diagrama. */
export function sinDibujar({ contenido, reales }: FotoBase): string[] {
  const dibujados = new Set((contenido.objetos ?? []).map((o) => o.nombre.toLowerCase()));
  return reales.ocupados.filter((x) => !dibujados.has(x.toLowerCase()));
}

/** Todos los nombres que tiene en la base algo que en el diagrama es una sola cosa. */
export function nombresReales({ nombres }: Reales, llave: string): string[] {
  const lista: string[] = [];
  for (let n = 1, cual: string | undefined = nombres[llave]; cual !== undefined; ) {
    lista.push(cual);
    cual = nombres[`${llave}#${++n}`];
  }
  return lista;
}
