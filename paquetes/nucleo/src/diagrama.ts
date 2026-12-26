import { z } from 'zod';
import { mensaje } from './idioma.ts';
import { MOTORES_GUARDADOS, type Motor } from './motor.ts';

/** Aumenta cuando cambia la estructura de `ContenidoDiagrama`, para poder convertir los antiguos. */
export const VERSION_FORMATO = 1;

export const COLORES = [
  'verde',
  'azul',
  'violeta',
  'rosa',
  'rojo',
  'naranja',
  'amarillo',
  'gris',
] as const;
export type Color = (typeof COLORES)[number];

export const ACCIONES_FK = ['RESTRICT', 'CASCADE', 'SET NULL', 'NO ACTION', 'SET DEFAULT'] as const;
export type AccionFk = (typeof ACCIONES_FK)[number];

const SIN_DEFECTO = ACCIONES_FK.filter((a) => a !== 'SET DEFAULT');
const SIN_RESTRICT: readonly AccionFk[] = ['NO ACTION', 'CASCADE', 'SET NULL'];

/** Lo que cada motor deja hacer al borrar o cambiar la clave a la que se apunta. */
export function accionesDe(motor: Motor = 'mysql'): Record<Lado, readonly AccionFk[]> {
  if (motor === 'sqlserver') return { alBorrar: SIN_RESTRICT, alActualizar: SIN_RESTRICT };
  if (motor === 'oracle') return { alBorrar: SIN_RESTRICT, alActualizar: ['NO ACTION'] };
  // MySQL y MariaDB no admiten SET DEFAULT.
  const todas = motor === 'postgresql' ? ACCIONES_FK : SIN_DEFECTO;
  return { alBorrar: todas, alActualizar: todas };
}
type Lado = 'alBorrar' | 'alActualizar';

const id = z.string().min(1).max(40);
// Más que lo que deja escribir el editor: un nombre generado junta varios.
const nombre = z.string().max(1000);
const comentario = z.string().max(2000);

/** Lo que un campo de MongoDB tiene de más. Los límites se guardan como texto, tal como se escriben. */
const campoMongo = z.object({
  /** Objeto que lo contiene; `null` si está directamente en el documento. */
  padre: id.nullable(),
  /** Guarda una lista de valores de su tipo. */
  lista: z.boolean(),
  /** Además de faltar, puede valer null. */
  aceptaNull: z.boolean(),
  /** Letras de un texto, o valor de un número. */
  minimo: z.string().max(40),
  maximo: z.string().max(40),
  /** Expresión regular que debe cumplir un texto. */
  patron: z.string().max(1000),
  minElementos: z.string().max(10),
  maxElementos: z.string().max(10),
  sinRepetir: z.boolean(),
});

/** En MongoDB, `nulo` quiere decir que el campo puede faltar, y `pk` solo lo lleva `_id`. */
const campo = z.object({
  id,
  nombre,
  tipo: z.string().min(1).max(40),
  /** Longitud (`255`) o precisión y escala (`10,2`), según el tipo. */
  parametros: z.string().max(20),
  /** Opciones de ENUM y SET. */
  valores: z.array(z.string().max(255)).max(20000),
  pk: z.boolean(),
  nulo: z.boolean(),
  unico: z.boolean(),
  sinSigno: z.boolean(),
  autoincremento: z.boolean(),
  /** `null` cuando no tiene valor por defecto. */
  porDefecto: z.string().max(2000).nullable(),
  comentario,
  mongo: campoMongo.optional(),
  /** Se llama así porque PostgreSQL fue el primero: los motores que vinieron después también lo usan. */
  postgres: z
    .object({
      /** Guarda una lista de valores de su tipo: `text[]`. */
      lista: z.boolean(),
      /** Guarda cuándo cambió la fila por última vez, con un disparador. */
      actualizar: z.boolean(),
      /** PostgreSQL: el tipo propio que usa. `tipo` dice entonces con qué se guarda. */
      propio: id.optional(),
      /** PostgreSQL: el campo de la tabla madre del que viene. */
      heredado: id.optional(),
    })
    .optional(),
});

/** Los de un índice de texto. `none` separa las palabras y nada más: MongoDB no sabe chino ni japonés. */
export const IDIOMAS_MONGO = [
  'spanish',
  'english',
  'portuguese',
  'french',
  'german',
  'italian',
  'none',
] as const;
export type IdiomaMongo = (typeof IDIOMAS_MONGO)[number];

const indice = z.object({
  id,
  nombre,
  // Lo que cada motor admite lo dice el revisor: guardar a medias siempre tiene que poderse.
  campos: z.array(id).max(1000),
  unico: z.boolean(),
  mongo: z
    .object({
      /** Campos que se ordenan de mayor a menor. */
      descendentes: z.array(id).max(1000),
      /** Para buscar palabras dentro de los textos. */
      texto: z.boolean(),
      /** En qué idioma están esos textos, para que «canción» encuentre «canciones». */
      idioma: z.enum(IDIOMAS_MONGO).optional(),
      /** Segundos que vive un documento desde la fecha del campo. Vacío si no caduca. */
      caduca: z.string().max(10),
    })
    .optional(),
  /** Igual que en un campo: SQLite y SQL Server también tienen índices parciales. */
  postgres: z
    .object({
      metodo: z.enum(['btree', 'gin', 'gist']),
      /** Condición de un índice parcial. Vacía si incluye todas las filas. */
      donde: z.string().max(2000),
    })
    .optional(),
});

const restriccion = z.object({ id, nombre, expresion: z.string().max(2000) });

export const CLASES_TIPO = ['lista', 'grupo', 'regla', 'otro'] as const;
export type ClaseTipo = (typeof CLASES_TIPO)[number];

/** Un campo de los que lleva dentro un grupo. */
const parte = z.object({
  id,
  nombre,
  tipo: z.string().min(1).max(40),
  parametros: z.string().max(20),
  lista: z.boolean(),
  /** El tipo propio que usa, si no es uno de PostgreSQL. */
  propio: id.optional(),
});

/** Un tipo de PostgreSQL que usan varios campos. Cada clase lee solo lo suyo. */
const tipoPropio = z.object({
  id,
  /** Lista de valores (ENUM), grupo de campos, tipo con regla (DOMAIN) u otro que ya está en la base. */
  clase: z.enum(CLASES_TIPO),
  nombre,
  comentario,
  valores: z.array(z.string().max(255)).max(20000),
  campos: z.array(parte).max(1000),
  /** De una regla: el tipo del que parte. */
  tipo: z.string().min(1).max(40),
  parametros: z.string().max(20),
  /** Lo que debe cumplir `VALUE`. Vacía si no comprueba nada. */
  regla: z.string().max(2000),
});

const tabla = z.object({
  id,
  nombre,
  x: z.number(),
  y: z.number(),
  color: z.enum(COLORES),
  comentario,
  campos: z.array(campo).max(1000),
  indices: z.array(indice).max(64),
  restricciones: z.array(restriccion).max(100),
  mongo: z
    .object({
      /** Rechaza los campos que no estén en el diagrama. */
      cerrada: z.boolean(),
      /** Con `warn`, un documento inválido se guarda y queda en el registro del servidor. */
      accion: z.enum(['error', 'warn']),
    })
    .optional(),
  /** Las tablas de las que hereda, en orden. */
  postgres: z.object({ hereda: z.array(id).max(50) }).optional(),
});

/** Rectángulo de color que agrupa a la vista las tablas que tiene encima. */
const area = z.object({
  id,
  nombre,
  x: z.number(),
  y: z.number(),
  ancho: z.number().positive(),
  alto: z.number().positive(),
  color: z.enum(COLORES),
});

const nota = area.omit({ nombre: true }).extend({ texto: z.string().max(5000) });

/** La tabla de origen es la que lleva la clave foránea. */
const relacion = z.object({
  id,
  origen: id,
  destino: id,
  pares: z
    .array(z.object({ origen: id, destino: id }))
    .min(1)
    .max(1000),
  alBorrar: z.enum(ACCIONES_FK),
  alActualizar: z.enum(ACCIONES_FK),
});

/** Las formas de comparar textos que ofrece cada motor. La primera es la de un diagrama nuevo. */
const INTERCALACIONES = {
  // La primera es la que usa MySQL desde la 8.0 si no se le pide otra.
  mysql: ['utf8mb4_0900_ai_ci', 'utf8mb4_es_0900_ai_ci', 'utf8mb4_0900_as_cs', 'utf8mb4_bin'],
  mariadb: [
    'utf8mb4_unicode_ci',
    'utf8mb4_spanish_ci',
    'utf8mb4_general_ci',
    'utf8mb4_uca1400_ai_ci',
    'utf8mb4_bin',
  ],
} as const;
export type Intercalacion = (typeof INTERCALACIONES)['mysql' | 'mariadb'][number];
export const INTERCALACION_INICIAL = INTERCALACIONES.mysql[0];

export const intercalacionesDe = (motor?: Motor): readonly [Intercalacion, ...Intercalacion[]] =>
  motor === 'mariadb' ? INTERCALACIONES.mariadb : INTERCALACIONES.mysql;

export const CLASES_OBJETO = ['vista', 'funcion', 'procedimiento', 'trigger'] as const;
export type ClaseObjeto = (typeof CLASES_OBJETO)[number];

export const RESUMENES = ['contar', 'sumar', 'promedio', 'minimo', 'maximo'] as const;
export type Resumen = (typeof RESUMENES)[number];

/** Una vista hecha con el ratón: su consulta se escribe sola y sigue a las tablas si cambian. */
const armado = z.object({
  /** De la que sale cada fila. */
  tabla: id,
  /** Las demás tablas, cada una por una relación con otra que ya está. */
  uniones: z
    .array(
      z.object({
        /** El de la relación. */
        id,
        /** Conserva las filas que no tienen pareja en la tabla que se suma. */
        todas: z.boolean(),
      }),
    )
    .max(50),
  campos: z
    .array(
      z.object({
        id,
        campo: id,
        /** Cómo se llama en la vista. Vacío si conserva su nombre. */
        alias: nombre,
        resumen: z.enum(RESUMENES).nullable(),
      }),
    )
    .max(1000),
  donde: z.string().max(2000),
});

/** Cómo se prueba un objeto en una base de usar y tirar. */
const prueba = z.object({
  /** Las filas de ejemplo que la persona cambió. Las demás tablas llevan las que inventa Esquemia. */
  datos: z
    .array(
      z.object({
        tabla: id,
        /** Por el id de cada campo. Lo que falta lo pone la base, y `null` es NULL. */
        filas: z.array(z.record(id, z.string().max(10_000).nullable())).max(50),
        /** MongoDB: los documentos, escritos como en mongosh. */
        documentos: z.string().max(100_000).optional(),
      }),
    )
    .max(100),
  /** Lo que se ejecuta para probarlo. */
  llamada: z.string().max(20_000),
});

/** Lo que la base sabe hacer además de guardar: vistas, funciones, procedimientos y triggers. */
const objeto = z.object({
  id,
  clase: z.enum(CLASES_OBJETO),
  /** En los motores SQL también está en `sql`, y se cambian a la vez. */
  nombre,
  /** Para qué sirve. Va en el documento de la base, y no en el script. */
  descripcion: comentario.optional(),
  /** La sentencia que lo crea. En MongoDB, los pasos de la vista. Vacía si está armada. */
  sql: z.string().max(200_000),
  /** MongoDB: la colección de la que lee la vista. */
  coleccion: id.nullable().optional(),
  armado: armado.optional(),
  prueba: prueba.optional(),
  /** Dónde se dibuja. Solo las vistas están en el lienzo. */
  x: z.number(),
  y: z.number(),
});

/** Opciones de la base que no se dibujan. */
const base = z.object({
  /** Empieza el script con CREATE DATABASE, o con CREATE SCHEMA en PostgreSQL. */
  crear: z.boolean(),
  nombre,
  intercalacion: z.enum([...INTERCALACIONES.mysql, ...INTERCALACIONES.mariadb]),
});

/** La forma y los límites de un diagrama, sin comprobar que sus partes se correspondan. */
export const formaDiagrama = z.object({
  /** Dice qué tipos llevan los campos nuevos. En MySQL y MongoDB falta. */
  motor: z.enum(MOTORES_GUARDADOS).optional(),
  tablas: z.array(tabla).max(1000),
  relaciones: z.array(relacion).max(5000),
  /** Para qué es la base. Va en su documento, y no en el script. */
  descripcion: z.string().max(5000).optional(),
  base: base.optional(),
  areas: z.array(area).max(500).optional(),
  notas: z.array(nota).max(1000).optional(),
  objetos: z.array(objeto).max(1000).optional(),
  /** PostgreSQL: los tipos propios. No se dibujan en el lienzo. */
  tipos: z.array(tipoPropio).max(1000).optional(),
  /** Los consejos de diseño que ya no se quieren ver. */
  callados: z.array(z.string().max(100)).max(20_000).optional(),
});

/** Cuántos campos puede sumar la herencia. Cada tabla repite los de todas sus madres, y crece rápido. */
const MAXIMO_HEREDADOS = 30_000;

/** Si caben los campos que cada tabla recibe de sus madres. Se sabe sin copiarlos. */
export function cabeLoHeredado(tablas: z.infer<typeof tabla>[]): boolean {
  if (!tablas.some((t) => t.postgres?.hereda.length)) return true;
  const porId = new Map(tablas.map((t) => [t.id, t]));
  const cuantos = new Map<string, number>();
  let total = 0;
  const contar = (t: z.infer<typeof tabla>): number => {
    const hechos = cuantos.get(t.id);
    if (hechos !== undefined) return hechos;
    // Mientras se cuenta vale cero: así un círculo termina.
    cuantos.set(t.id, 0);
    let recibe = 0;
    for (const id of new Set(t.postgres?.hereda)) {
      const madre = porId.get(id);
      if (madre) recibe += contar(madre);
    }
    total += recibe;
    const suyos = t.campos.filter((c) => c.postgres?.heredado === undefined).length;
    cuantos.set(t.id, recibe + suyos);
    return recibe + suyos;
  };
  for (const t of tablas) contar(t);
  return total <= MAXIMO_HEREDADOS;
}

export const contenidoDiagrama = formaDiagrama
  .refine(({ tablas, relaciones, areas = [], notas = [], objetos = [], tipos = [] }) => {
    const ids = [
      ...tablas.flatMap((t) => [t.id, ...t.campos.map((c) => c.id)]),
      ...[...areas, ...notas, ...objetos, ...tipos].map((x) => x.id),
      ...tipos.flatMap((t) => t.campos.map((c) => c.id)),
    ];
    if (new Set(ids).size !== ids.length) return false;
    // Un campo anidado va después del objeto que lo contiene: así tampoco puede haber ciclos.
    const anidados = tablas.every((t) => {
      const objetos = new Set<string>();
      return t.campos.every((c) => {
        if (c.mongo?.padre && !objetos.has(c.mongo.padre)) return false;
        if (c.mongo && c.tipo === 'object') objetos.add(c.id);
        return true;
      });
    });
    if (!anidados) return false;
    const campos = new Map(tablas.map((t) => [t.id, new Set(t.campos.map((c) => c.id))]));
    return (
      new Set(relaciones.map((r) => r.id)).size === relaciones.length &&
      relaciones.every((r) =>
        r.pares.every(
          (p) => campos.get(r.origen)?.has(p.origen) && campos.get(r.destino)?.has(p.destino),
        ),
      ) &&
      tablas.every((t) => t.indices.every((i) => i.campos.every((c) => campos.get(t.id)?.has(c))))
    );
  }, mensaje('El diagrama tiene referencias que no existen.'))
  .refine(
    (c) => cabeLoHeredado(c.tablas),
    mensaje('Las tablas heredan demasiados campos en total. Quita alguna herencia.'),
  );

export type ContenidoDiagrama = z.infer<typeof contenidoDiagrama>;
export type CampoMongo = z.infer<typeof campoMongo>;
export type OpcionesBase = z.infer<typeof base>;
export type Tabla = z.infer<typeof tabla>;
export type Campo = z.infer<typeof campo>;
export type Indice = z.infer<typeof indice>;
export type Restriccion = z.infer<typeof restriccion>;
export type Area = z.infer<typeof area>;
export type Nota = z.infer<typeof nota>;
export type Relacion = z.infer<typeof relacion>;
export type TipoPropio = z.infer<typeof tipoPropio>;
export type ParteTipo = z.infer<typeof parte>;
export type Objeto = z.infer<typeof objeto>;
export type Armado = z.infer<typeof armado>;
export type Prueba = z.infer<typeof prueba>;

export const diagramaVacio = (motor?: Motor): ContenidoDiagrama => ({
  ...(MOTORES_GUARDADOS.some((m) => m === motor) && {
    motor: motor as ContenidoDiagrama['motor'],
  }),
  tablas: [],
  relaciones: [],
});

export const opcionesBase = (c: ContenidoDiagrama): OpcionesBase =>
  c.base ?? { crear: false, nombre: '', intercalacion: intercalacionesDe(c.motor)[0] };
