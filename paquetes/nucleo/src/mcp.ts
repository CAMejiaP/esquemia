import { z } from 'zod';
import {
  ACCIONES_FK,
  type AccionFk,
  accionesDe,
  type Campo,
  CLASES_OBJETO,
  type ContenidoDiagrama,
  type Relacion,
  type Tabla,
} from './diagrama.ts';
import { ALTO_CAMPO, ALTO_TITULO, ANCHO_TABLA, cajasDe, envolver } from './geometria.ts';
import { mensaje, tr } from './idioma.ts';
import type { Motor } from './motor.ts';
import { clasesDe, leerCabecera } from './objetos.ts';
import {
  borrarCampo,
  borrarNodos,
  borrarRelacion,
  cambiarCampo,
  cambiarTabla,
  cambiarTablas,
  crearId,
  crearTabla,
  iniciales,
  normalizar,
  nuevoCampo,
} from './operaciones.ts';
import { cambiosEntre } from './propuesta.ts';
import { tiposDe } from './tipos.ts';
import { rutaCampo, SIN_LIMITES, TIPOS_MONGO } from './tipos-mongo.ts';
import { campoPostgres } from './tipos-postgres.ts';

/**
 * Lo que otros programas ven y proponen por MCP. Ahí todo va por su nombre y no por su id, que es como
 * lo diría una persona.
 */

/** Las claves que puede tener una cuenta. */
export const MAXIMO_CLAVES = 20;
/** Por llamada. Lo que falte va en la siguiente, en la misma propuesta. */
const MAXIMO_OPERACIONES = 200;
export const DIAS_CLAVE = [30, 90, 365] as const;

export const claveNueva = z.object({
  nombre: z
    .string(mensaje('Escribe un nombre para la clave.'))
    .trim()
    .min(1, mensaje('Escribe un nombre para la clave.'))
    .max(60, mensaje('Usa como máximo {maximo} caracteres.', { maximo: 60 })),
  propone: z.boolean().default(false),
  dias: z.literal(DIAS_CLAVE),
  proyectos: z.array(z.number().int()).min(1, mensaje('Elige al menos un proyecto.')).max(1000),
});

export interface ClaveMcp {
  id: number;
  nombre: string;
  propone: boolean;
  proyectos: { id: number; nombre: string }[];
  fechaExpiracion: string;
  /** Nula si no se ha usado. */
  ultimoUso: string | null;
}

/** Lo que hace falta para la pantalla de las claves. */
export interface ClavesMcp {
  claves: ClaveMcp[];
  /** Los que se pueden elegir, y los que su dueño cerró. */
  proyectos: { id: number; nombre: string; abierto: boolean; edita: boolean }[];
}

/** La clave se enseña una sola vez. */
export interface ClaveCreada {
  id: number;
  clave: string;
}

const nombre = z.string().min(1).max(1000);

/** Los textos se piden al armarlo y no al cargar: van en el idioma de cada clave. */
export function esquemaOperaciones() {
  const campo = z.object({
    nombre,
    tipo: z.string().min(1).max(200).describe(tr('El tipo en ese motor, como VARCHAR(100).')),
    pk: z.boolean().optional().describe(tr('Es la clave primaria, o parte de ella.')),
    nulo: z.boolean().optional().describe(tr('Puede quedar vacío. En MongoDB, puede faltar.')),
    unico: z.boolean().optional(),
    autoincremento: z.boolean().optional(),
    sinSigno: z.boolean().optional(),
    valores: z.array(z.string().max(255)).max(1000).optional().describe('ENUM, SET'),
    porDefecto: z.string().max(2000).nullable().optional(),
    lista: z.boolean().optional().describe(tr('Guarda una lista de valores de su tipo.')),
    dentroDe: z
      .string()
      .max(1000)
      .optional()
      .describe(tr('MongoDB: el objeto que lo contiene, como direccion.pais.')),
    comentario: z.string().max(2000).optional(),
  });
  const accion = z.enum(ACCIONES_FK).optional();
  const operacion = z.discriminatedUnion('hacer', [
    z.object({
      hacer: z.literal('crear_tabla'),
      tabla: nombre,
      comentario: z.string().max(2000).optional(),
      campos: z.array(campo).min(1).max(1000),
    }),
    z.object({
      hacer: z.literal('cambiar_tabla'),
      tabla: nombre,
      nombre: nombre.optional(),
      comentario: z.string().max(2000).optional(),
    }),
    z.object({ hacer: z.literal('quitar_tabla'), tabla: nombre }),
    z.object({ hacer: z.literal('agregar_campo'), tabla: nombre, campo }),
    z.object({
      hacer: z.literal('cambiar_campo'),
      tabla: nombre,
      campo: nombre,
      cambios: campo.omit({ dentroDe: true }).partial(),
    }),
    z.object({ hacer: z.literal('quitar_campo'), tabla: nombre, campo: nombre }),
    z.object({
      hacer: z.literal('relacionar'),
      tabla: nombre.describe(tr('La que guarda la clave foránea.')),
      campos: z.array(nombre).min(1).max(30),
      con: nombre.describe(tr('La tabla a la que apunta.')),
      conCampos: z.array(nombre).min(1).max(30),
      alBorrar: accion,
      alActualizar: accion,
    }),
    z.object({
      hacer: z.literal('quitar_relacion'),
      tabla: nombre,
      campos: z.array(nombre).min(1).max(30),
    }),
    z.object({
      hacer: z.literal('crear_indice'),
      tabla: nombre,
      nombre,
      campos: z.array(nombre).min(1).max(100),
      unico: z.boolean().optional(),
    }),
    z.object({ hacer: z.literal('quitar_indice'), tabla: nombre, nombre }),
    z.object({
      hacer: z.literal('poner_objeto'),
      clase: z.enum(CLASES_OBJETO),
      nombre,
      codigo: z
        .string()
        .min(1)
        .max(200_000)
        .describe(tr('La sentencia CREATE completa. En MongoDB, los pasos de la vista.')),
      coleccion: nombre.optional().describe(tr('MongoDB: de dónde lee la vista.')),
    }),
    z.object({ hacer: z.literal('quitar_objeto'), nombre }),
  ]);
  return z.array(operacion).min(1).max(MAXIMO_OPERACIONES);
}

export type OperacionMcp = z.infer<ReturnType<typeof esquemaOperaciones>>[number];
type CampoPedido = Extract<OperacionMcp, { hacer: 'agregar_campo' }>['campo'];

/** Por qué no se pudo hacer una operación, dicho para corregirla. */
export class ErrorOperacion extends Error {}

/** Primero igual, y si no hay, sin distinguir mayúsculas. */
function porNombre<T>(lista: T[], nombre: string, de: (x: T) => string): T | undefined {
  const bajo = nombre.toLowerCase();
  return (
    lista.find((x) => de(x) === nombre) ??
    (lista.filter((x) => de(x).toLowerCase() === bajo).length === 1
      ? lista.find((x) => de(x).toLowerCase() === bajo)
      : undefined)
  );
}

const buscarTabla = (c: ContenidoDiagrama, nombre: string): Tabla => {
  const t = porNombre(c.tablas, nombre, (x) => x.nombre);
  if (!t) throw new ErrorOperacion(tr('No hay una tabla {nombre}.', { nombre }));
  return t;
};
const buscarCampo = (t: Tabla, nombre: string): Campo => {
  const campo = porNombre(t.campos, nombre, (x) => rutaCampo(t.campos, x));
  if (!campo) {
    throw new ErrorOperacion(
      tr('{tabla} no tiene un campo {nombre}.', { tabla: t.nombre, nombre }),
    );
  }
  return campo;
};
const exigirLibre = (ocupado: boolean, nombre: string) => {
  if (ocupado) throw new ErrorOperacion(tr('Ya hay algo que se llama {nombre}.', { nombre }));
};
const mismo = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Un tipo como se escribe: `VARCHAR(100)`, `numeric(10, 2)`, `text[]`. */
function leerTipo(
  motor: Motor,
  escrito: string,
): { tipo: string; parametros?: string; valores?: string[]; lista?: boolean } {
  const lista = /\[\]\s*$/.test(escrito);
  const limpio = escrito.replace(/\[\]\s*$/, '').trim();
  const [, inicio = limpio, dentro, fin = ''] = /^([^(]+)\(([^)]*)\)(.*)$/.exec(limpio) ?? [];
  const buscado = `${inicio.trim()}${fin.trimEnd()}`.replace(/\s+/g, ' ');
  const nombres =
    motor === 'mongodb' ? TIPOS_MONGO.map((t) => t.nombre) : tiposDe(motor).map((t) => t.nombre);
  const tipo = nombres.find((n) => mismo(n, buscado));
  if (!tipo) {
    throw new ErrorOperacion(
      tr('{tipo} no es un tipo de este diagrama. Los que hay: {tipos}.', {
        tipo: escrito,
        tipos: nombres.join(', '),
      }),
    );
  }
  const valores = dentro && /^\s*'/.test(dentro) ? [...dentro.matchAll(/'((?:[^']|'')*)'/g)] : null;
  return {
    tipo,
    ...(valores
      ? { valores: valores.map((v) => (v[1] ?? '').replaceAll("''", "'")) }
      : dentro !== undefined && { parametros: dentro.replace(/\s+/g, '') }),
    ...(lista && { lista }),
  };
}

/** Lo que cambia en un campo que ya existe, o en uno que empieza. */
function datosDeCampo(motor: Motor, pedido: Partial<CampoPedido>, antes: Campo): Partial<Campo> {
  const { tipo, lista: pedida, dentroDe: _, ...directos } = pedido;
  const { lista: escrita, ...leido }: Partial<ReturnType<typeof leerTipo>> =
    tipo === undefined ? {} : leerTipo(motor, tipo);
  const lista = pedida ?? escrita ?? (tipo === undefined ? undefined : false);
  if (leido.parametros && leido.parametros.length > 20) {
    throw new ErrorOperacion(tr('{tipo} no se entiende.', { tipo: tipo ?? '' }));
  }
  const sinIndefinidos = Object.fromEntries(
    Object.entries({ ...leido, ...directos }).filter(([, v]) => v !== undefined),
  ) as Partial<Campo>;
  return {
    ...sinIndefinidos,
    ...(directos.pk && directos.nulo === undefined && motor !== 'mongodb' && { nulo: false }),
    ...(lista !== undefined &&
      (antes.mongo
        ? { mongo: { ...antes.mongo, lista } }
        : motor === 'postgresql' && { postgres: { ...campoPostgres(antes), lista } })),
  };
}

function crearCampo(motor: Motor, c: ContenidoDiagrama, t: Tabla, pedido: CampoPedido): Campo {
  const esMongo = motor === 'mongodb';
  const padre = esMongo && pedido.dentroDe ? buscarCampo(t, pedido.dentroDe) : null;
  if (padre && padre.tipo !== 'object') {
    throw new ErrorOperacion(
      tr('{nombre} no es un objeto, así que no contiene campos.', { nombre: padre.nombre }),
    );
  }
  const hermanos = t.campos.filter((x) => (x.mongo?.padre ?? null) === (padre?.id ?? null));
  exigirLibre(
    hermanos.some((x) => (esMongo ? x.nombre === pedido.nombre : mismo(x.nombre, pedido.nombre))),
    `${t.nombre}.${pedido.nombre}`,
  );
  const vacio = nuevoCampo(
    esMongo
      ? { tipo: 'string', mongo: { ...SIN_LIMITES, padre: padre?.id ?? null } }
      : { ...iniciales(c).campo, parametros: '' },
  );
  return { ...vacio, ...datosDeCampo(motor, pedido, vacio) };
}

function conCampos(motor: Motor, c: ContenidoDiagrama, tabla: Tabla, pedidos: CampoPedido[]) {
  const t = { ...tabla, campos: [...tabla.campos] };
  for (const pedido of pedidos) t.campos.push(crearCampo(motor, c, t, pedido));
  return t;
}

const COLUMNAS = 4;
const SEPARACION = { x: ANCHO_TABLA + 100, y: 70 };

/** Las tablas nuevas van debajo de lo que ya hay, en filas: así no tapan nada. */
function acomodarNuevas(antes: ContenidoDiagrama, c: ContenidoDiagrama): ContenidoDiagrama {
  const estaban = new Set(antes.tablas.map((t) => t.id));
  const nuevas = c.tablas.filter((t) => !estaban.has(t.id));
  if (!nuevas.length) return c;
  const cajas = cajasDe(antes);
  const hay = cajas.length ? envolver(cajas) : null;
  const columnas = hay ? COLUMNAS : Math.max(COLUMNAS, Math.ceil(Math.sqrt(nuevas.length)));
  const sitios = new Map<string, { x: number; y: number }>();
  let y = hay ? hay.y + hay.alto + SEPARACION.y : 0;
  for (let i = 0; i < nuevas.length; i += columnas) {
    const fila = nuevas.slice(i, i + columnas);
    for (const [n, t] of fila.entries()) {
      sitios.set(t.id, { x: (hay?.x ?? 0) + n * SEPARACION.x, y });
    }
    y += ALTO_TITULO + Math.max(...fila.map((t) => t.campos.length)) * ALTO_CAMPO + SEPARACION.y;
  }
  return { ...c, tablas: c.tablas.map((t) => ({ ...t, ...sitios.get(t.id) })) };
}

const mismosNombres = (a: string[], b: string[]) =>
  a.length === b.length && a.every((x) => b.some((y) => mismo(x, y)));

function relacionar(
  motor: Motor,
  c: ContenidoDiagrama,
  o: Extract<OperacionMcp, { hacer: 'relacionar' }>,
): ContenidoDiagrama {
  const [origen, destino] = [buscarTabla(c, o.tabla), buscarTabla(c, o.con)];
  if (o.campos.length !== o.conCampos.length) {
    throw new ErrorOperacion(tr('Los dos lados de una relación llevan los mismos campos.'));
  }
  const pares = o.campos.map((nombre, i) => ({
    origen: buscarCampo(origen, nombre).id,
    destino: buscarCampo(destino, o.conCampos[i] ?? '').id,
  }));
  if (pares.some((p) => p.origen === p.destino)) {
    throw new ErrorOperacion(tr('Un campo no puede apuntar a sí mismo.'));
  }
  const ids = pares.map((p) => p.origen);
  if (
    c.relaciones.some(
      (r) =>
        r.origen === origen.id &&
        r.pares.length === ids.length &&
        r.pares.every((p) => ids.includes(p.origen)),
    )
  ) {
    throw new ErrorOperacion(
      tr('{campos} ya tiene una relación en {tabla}.', {
        campos: o.campos.join(', '),
        tabla: origen.nombre,
      }),
    );
  }
  const admite = accionesDe(motor);
  const elegir = (lado: 'alBorrar' | 'alActualizar', usual: AccionFk): AccionFk => {
    if (motor === 'mongodb') return 'NO ACTION';
    const pedida = o[lado];
    if (pedida && !admite[lado].includes(pedida)) {
      throw new ErrorOperacion(
        tr('Aquí {lado} solo puede ser {acciones}.', { lado, acciones: admite[lado].join(', ') }),
      );
    }
    return pedida ?? (admite[lado].includes(usual) ? usual : 'NO ACTION');
  };
  const relacion: Relacion = {
    id: crearId(),
    origen: origen.id,
    destino: destino.id,
    pares,
    alBorrar: elegir('alBorrar', 'RESTRICT'),
    alActualizar: elegir('alActualizar', motor === 'sqlserver' ? 'NO ACTION' : 'CASCADE'),
  };
  return { ...c, relaciones: [...c.relaciones, relacion] };
}

function ponerObjeto(
  motor: Motor,
  c: ContenidoDiagrama,
  o: Extract<OperacionMcp, { hacer: 'poner_objeto' }>,
): ContenidoDiagrama {
  if (!clasesDe(motor).includes(o.clase)) {
    throw new ErrorOperacion(
      tr('Este motor no tiene {clase}. Sí tiene: {clases}.', {
        clase: o.clase,
        clases: clasesDe(motor).join(', '),
      }),
    );
  }
  if (motor !== 'mongodb') {
    const escrita = leerCabecera(motor, o.codigo, o.clase);
    if (escrita?.clase !== o.clase || !mismo(escrita.nombre, o.nombre)) {
      throw new ErrorOperacion(
        tr('El código tiene que crear {nombre}, empezando por CREATE.', { nombre: o.nombre }),
      );
    }
  }
  const objetos = c.objetos ?? [];
  const actual = objetos.find((x) => mismo(x.nombre, o.nombre));
  if (actual && actual.clase !== o.clase) exigirLibre(true, o.nombre);
  const suyo = {
    clase: o.clase,
    nombre: o.nombre,
    sql: o.codigo,
    ...(motor === 'mongodb' && {
      coleccion: o.coleccion ? buscarTabla(c, o.coleccion).id : (actual?.coleccion ?? null),
    }),
  };
  if (!actual) {
    return { ...c, objetos: [...objetos, { id: crearId(), x: 0, y: 0, ...suyo }] };
  }
  // Con código propio deja de estar armada con el ratón.
  const { armado: _, ...resto } = actual;
  return { ...c, objetos: objetos.map((x) => (x === actual ? { ...resto, ...suyo } : x)) };
}

function hacer(motor: Motor, c: ContenidoDiagrama, o: OperacionMcp): ContenidoDiagrama {
  const tablaLibre = (nombre: string, menos?: string) =>
    exigirLibre(
      c.tablas.some((t) => t.id !== menos && mismo(t.nombre, nombre)),
      nombre,
    );
  switch (o.hacer) {
    case 'crear_tabla': {
      tablaLibre(o.tabla);
      const id = crearId();
      // Una colección siempre empieza por su _id.
      const deMongo = [
        nuevoCampo({
          nombre: '_id',
          tipo: 'objectId',
          pk: true,
          nulo: false,
          mongo: SIN_LIMITES,
        }),
      ];
      const campos = motor === 'mongodb' ? deMongo : [];
      const pedidos = motor === 'mongodb' ? o.campos.filter((x) => x.nombre !== '_id') : o.campos;
      const datos = { nombre: o.tabla, comentario: o.comentario ?? '', campos };
      const con = crearTabla(c, 0, 0, id);
      return {
        ...con,
        tablas: con.tablas.map((t) =>
          t.id === id ? conCampos(motor, c, { ...t, ...datos }, pedidos) : t,
        ),
      };
    }
    case 'cambiar_tabla': {
      const t = buscarTabla(c, o.tabla);
      if (o.nombre !== undefined) tablaLibre(o.nombre, t.id);
      return cambiarTabla(c, t.id, {
        ...(o.nombre !== undefined && { nombre: o.nombre }),
        ...(o.comentario !== undefined && { comentario: o.comentario }),
      });
    }
    case 'quitar_tabla':
      return borrarNodos(c, [buscarTabla(c, o.tabla).id]);
    case 'agregar_campo':
      return cambiarTablas(c, buscarTabla(c, o.tabla).id, (t) => conCampos(motor, c, t, [o.campo]));
    case 'cambiar_campo': {
      const t = buscarTabla(c, o.tabla);
      const campo = buscarCampo(t, o.campo);
      const { nombre } = o.cambios;
      if (nombre !== undefined) {
        exigirLibre(
          t.campos.some(
            (x) =>
              x.id !== campo.id &&
              (x.mongo?.padre ?? null) === (campo.mongo?.padre ?? null) &&
              mismo(x.nombre, nombre),
          ),
          `${t.nombre}.${nombre}`,
        );
      }
      return cambiarCampo(c, t.id, campo.id, datosDeCampo(motor, o.cambios, campo));
    }
    case 'quitar_campo': {
      const t = buscarTabla(c, o.tabla);
      return borrarCampo(c, t.id, buscarCampo(t, o.campo).id);
    }
    case 'relacionar':
      return relacionar(motor, c, o);
    case 'quitar_relacion': {
      const t = buscarTabla(c, o.tabla);
      const nombres = new Map(t.campos.map((x) => [x.id, rutaCampo(t.campos, x)]));
      const r = c.relaciones.find(
        (x) =>
          x.origen === t.id &&
          mismosNombres(
            x.pares.map((p) => nombres.get(p.origen) ?? ''),
            o.campos,
          ),
      );
      if (!r) {
        throw new ErrorOperacion(
          tr('{tabla} no tiene una relación con {campos}.', {
            tabla: t.nombre,
            campos: o.campos.join(', '),
          }),
        );
      }
      return borrarRelacion(c, r.id);
    }
    case 'crear_indice': {
      const t = buscarTabla(c, o.tabla);
      exigirLibre(
        t.indices.some((i) => mismo(i.nombre, o.nombre)),
        o.nombre,
      );
      const indice = {
        id: crearId(),
        nombre: o.nombre,
        campos: [...new Set(o.campos.map((x) => buscarCampo(t, x).id))],
        unico: o.unico ?? false,
        ...(motor === 'mongodb' && { mongo: { descendentes: [], texto: false, caduca: '' } }),
      };
      return cambiarTablas(c, t.id, (x) => ({ ...x, indices: [...x.indices, indice] }));
    }
    case 'quitar_indice': {
      const t = buscarTabla(c, o.tabla);
      const indice = porNombre(t.indices, o.nombre, (i) => i.nombre);
      if (!indice) {
        throw new ErrorOperacion(
          tr('{tabla} no tiene un índice {nombre}.', { tabla: t.nombre, nombre: o.nombre }),
        );
      }
      return cambiarTablas(c, t.id, (x) => ({
        ...x,
        indices: x.indices.filter((i) => i !== indice && i.id !== indice.id),
      }));
    }
    case 'poner_objeto':
      return ponerObjeto(motor, c, o);
    case 'quitar_objeto': {
      const objeto = porNombre(c.objetos ?? [], o.nombre, (x) => x.nombre);
      if (!objeto) {
        throw new ErrorOperacion(
          tr('No hay una vista, función, procedimiento ni trigger {nombre}.', { nombre: o.nombre }),
        );
      }
      return { ...c, objetos: (c.objetos ?? []).filter((x) => x.id !== objeto.id) };
    }
  }
}

/** Las hace en orden, y todas o ninguna: si una no se puede, dice cuál y por qué. */
export function operar(
  motor: Motor,
  c: ContenidoDiagrama,
  operaciones: OperacionMcp[],
): ContenidoDiagrama {
  let d = c;
  for (const [i, o] of operaciones.entries()) {
    try {
      d = hacer(motor, d, o);
    } catch (e) {
      if (!(e instanceof ErrorOperacion)) throw e;
      throw new ErrorOperacion(
        tr('No se hizo ningún cambio. Operación {n}, {hacer}: {motivo}', {
          n: i + 1,
          hacer: o.hacer,
          motivo: e.message,
        }),
      );
    }
  }
  // Una sola vez: con cientos de tablas, repetirlo en cada operación tarda.
  return acomodarNuevas(c, normalizar(d));
}

/** Pone en su sitio las tablas de un diagrama que empieza. */
export const acomodarTodas = (c: ContenidoDiagrama) =>
  acomodarNuevas({ ...c, tablas: [], relaciones: [], objetos: [] }, c);

/** Solo lo que se sale de lo normal: así se lee antes y ocupa menos. */
const conAlgo = <T extends object>(datos: T): Partial<T> =>
  Object.fromEntries(
    Object.entries(datos).filter(
      ([, v]) =>
        v !== undefined && v !== '' && v !== false && !(Array.isArray(v) && v.length === 0),
    ),
  ) as Partial<T>;

/** Una tabla como la leen y la escriben esos programas. */
export function describirTabla(c: ContenidoDiagrama, t: Tabla) {
  const tablas = new Map(c.tablas.map((x) => [x.id, x]));
  const nombres = (tabla: Tabla | undefined, ids: string[]) =>
    ids.flatMap((id) => {
      const campo = tabla?.campos.find((x) => x.id === id);
      return tabla && campo ? [rutaCampo(tabla.campos, campo)] : [];
    });
  const salen = c.relaciones.filter((r) => r.origen === t.id);
  const llegan = c.relaciones.filter((r) => r.destino === t.id && r.origen !== t.id);
  return conAlgo({
    tabla: t.nombre,
    comentario: t.comentario,
    campos: t.campos.map((x) =>
      conAlgo({
        nombre: rutaCampo(t.campos, x),
        tipo: x.parametros ? `${x.tipo}(${x.parametros})` : x.tipo,
        valores: x.valores,
        pk: x.pk,
        nulo: x.nulo,
        unico: x.unico,
        sinSigno: x.sinSigno,
        autoincremento: x.autoincremento,
        porDefecto: x.porDefecto ?? undefined,
        lista: x.mongo?.lista ?? campoPostgres(x).lista,
        comentario: x.comentario,
      }),
    ),
    relaciones: salen.map((r) => ({
      campos: nombres(
        t,
        r.pares.map((p) => p.origen),
      ),
      con: tablas.get(r.destino)?.nombre ?? '',
      conCampos: nombres(
        tablas.get(r.destino),
        r.pares.map((p) => p.destino),
      ),
      ...(!t.campos.some((x) => x.mongo) && {
        alBorrar: r.alBorrar,
        alActualizar: r.alActualizar,
      }),
    })),
    laUsan: [...new Set(llegan.map((r) => tablas.get(r.origen)?.nombre ?? ''))],
    indices: t.indices.map((i) =>
      conAlgo({ nombre: i.nombre, campos: nombres(t, i.campos), unico: i.unico }),
    ),
    condiciones: t.restricciones.map((r) => conAlgo({ nombre: r.nombre, expresion: r.expresion })),
  });
}

/** Qué cambia de un diagrama a otro, dicho con sus nombres. */
export const resumirCambios = (
  motor: Motor,
  antes: ContenidoDiagrama,
  despues: ContenidoDiagrama,
) => {
  const hecho = { diagrama: tr('nuevo'), distinta: tr('cambia'), base: tr('se quita') };
  return cambiosEntre(motor, antes, despues).map((d) =>
    conAlgo({
      que: d.clase === 'objeto' ? (d.objeto ?? d.clase) : d.clase,
      nombre: [d.de, d.nombre].filter(Boolean).join('.'),
      hecho: hecho[d.estado],
      detalle: d.detalle,
      cambios: d.cambios.map((x) => ({ que: x.que, antes: x.base, despues: x.diagrama })),
    }),
  );
};
