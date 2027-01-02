import { z } from 'zod';
import { copiarNombres } from '../cambios/copiar-nombres.ts';
import { type Diferencia, diferencias } from '../cambios/diferencias.ts';
import { type FotoBase, fotoBase, sinDibujar } from '../cambios/foto.ts';
import { generarCambios } from '../cambios/generar.ts';
import { fotoDe } from '../cambios/leer.ts';
import { SIN_VALIDADOR } from '../cambios/leer-mongo.ts';
import { type Advertencia, resumir } from '../cambios/plan.ts';
import type { Lectura } from '../conexion.ts';
import {
  type Campo,
  type ContenidoDiagrama,
  contenidoDiagrama,
  type Objeto,
  type Tabla,
} from '../diagrama.ts';
import { tr } from '../idioma.ts';
import { ErrorLectura } from '../importar/lexico.ts';
import { indicesMongo, validadorMongo } from '../mongo.ts';
import { MOTORES, type Motor } from '../motor.ts';
import { generarScript } from '../motores.ts';
import { paresOrdenados } from '../mysql.ts';
import { cabeceraDe, ordenarObjetos, partesDe, vistaLeida } from '../objetos.ts';
import { nombrePostgres } from '../postgres.ts';
import { NOMBRAR } from '../renombrar.ts';
import type { MotorSql } from '../tipos.ts';
import { heredar, madresDe } from '../tipos-propios.ts';
import { aJson, type OrdenMongo, ordenesMongo } from '../tuberia.ts';
import { FalloSql } from './correr.ts';
import { type Dobles, doblesDe } from './dobles.ts';
import { Documentos } from './documentos.ts';
import { porForaneas } from './ejemplos.ts';
import { llamadaInicial } from './llamada.ts';
import { filasDe, objetosDe, partir, partirLlamada, partirScript, soloCon } from './plan.ts';

/**
 * Ejecuta el script que crea todo en una base vacía. O uno de cambios, en una copia de la estructura, con filas inventadas, y después lo
 * deshace. La copia se hace con la última lectura de la base: a la base real no se llega nunca.
 */

export const pedidoEnsayo = z.object({
  motor: z.enum(MOTORES.map((m) => m.id) as [Motor, ...Motor[]]),
  /** Lo que tenía la base la última vez que se leyó. Sin ella se ensaya el script que crea todo. */
  foto: fotoBase.optional(),
  /** Cómo está el diagrama. */
  despues: contenidoDiagrama,
});
export type PedidoEnsayo = z.infer<typeof pedidoEnsayo>;

/** Una conexión a una base vacía, que se borra al terminar. */
export interface MesaEnsayo {
  /** Falla con `FalloSql` si es culpa de lo que se ejecuta. */
  ejecutar(orden: string | OrdenMongo): Promise<unknown>;
  leer(): Promise<Lectura>;
}

export const PASOS_ENSAYO = ['copiar', 'cambiar', 'comparar', 'deshacer'] as const;
/** Los del script que crea todo. */
export const PASOS_COMPLETO = ['crear', 'comparar', 'usar'] as const;
export type PasoEnsayo = (typeof PASOS_ENSAYO | typeof PASOS_COMPLETO)[number];

/** Una vista, función, procedimiento o trigger que se creó, pero falló al usarlo. */
export interface FalloAlUsar {
  objeto: string;
  nombre: string;
  mensaje: string;
}

export interface ResultadoEnsayo {
  tablas: number;
  filas: number;
  /** Cuántas sentencias tiene el script. */
  sentencias: number;
  /** Dónde se detuvo, si no llegó al final. */
  fallo?: {
    paso: PasoEnsayo;
    mensaje: string;
    /** En qué línea del script, o del que lo deshace. */
    linea?: number;
    sentencia?: string;
    /** El objeto que crea esa sentencia, si crea uno. */
    objeto?: string;
  };
  /** Solo al ensayar el script que crea todo: cuántos objetos se usaron, y cuáles fallaron. */
  completo?: { usados: number; alUsar: FalloAlUsar[] };
  /** Lo que el script no dejó como en el diagrama. */
  distintas: string[];
  /** Lo que ya no está en el diagrama y sigue en la base, porque borrarlo va comentado. */
  quedan: string[];
  /** Lo que no volvió a quedar como estaba. */
  sinVolver: string[];
  /** El script que deshace los cambios. Vacío si no se llegó a él. */
  deshacer: string;
  advertencias: Advertencia[];
  /** Lo que hay que saber antes de deshacerlos. */
  alDeshacer: Advertencia[];
  avisos: string[];
  milisegundos: number;
}

interface Trozo {
  orden: string | OrdenMongo;
  linea: number;
}

/** Lo que elige en qué base se trabaja: en una de prueba solo hay una. */
const ELIGE_BASE: Partial<Record<Motor, RegExp>> = {
  mysql: /^\s*USE\s/i,
  mariadb: /^\s*USE\s/i,
  sqlserver: /^\s*(USE|CREATE\s+DATABASE)\s/i,
  postgresql: /^\s*(SET\s+search_path|CREATE\s+SCHEMA)\b/i,
  oracle: /^\s*ALTER\s+SESSION\b/i,
};
/** Lo de antes de la primera sentencia: en SQL Server va en el mismo lote. */
const COMENTARIOS = /^(\s+|--.*(\n|$))+/;
const SIN_CONTAR = /^\s*(BEGIN|COMMIT|PRAGMA|SET|DECLARE|USE|END)\b(?!\s+EXECUTE)/i;

function trozosDe(motor: Motor, script: string): Trozo[] {
  if (motor === 'mongodb') return ordenesMongo(script);
  return partirScript(motor, script)
    .filter((x) => !ELIGE_BASE[motor]?.test(x.sql.replace(COMENTARIOS, '')))
    .map((x) => ({ orden: x.sql, linea: x.linea }));
}

const contar = (motor: Motor, trozos: Trozo[]) =>
  motor === 'mongodb'
    ? trozos.length
    : trozos.flatMap(({ orden }) =>
        partir(motor as MotorSql, orden as string).filter((x) => !SIN_CONTAR.test(x.sql)),
      ).length;

/** Lo que hay que ejecutar para tener una base como la de la foto. */
interface Copia {
  estructura: Trozo['orden'][];
  filas: { tabla: string; numero: number; orden: Trozo['orden'] }[];
  objetos: { nombre: string; orden: Trozo['orden'] }[];
  avisos: string[];
}

function copiaSql(motor: MotorSql, foto: FotoBase): Copia {
  const { reales } = foto;
  const tablas = porForaneas(foto.contenido, foto.contenido.tablas);
  let c = foto.contenido;
  const sueltos: string[] = [];
  if (motor === 'sqlite') {
    // Un índice con nombre no se puede quitar igual que lo que va dentro de la tabla.
    const nombrar = NOMBRAR.sqlite;
    const conNombre = (id: string) => reales.nombres[`uq:${id}`];
    for (const t of tablas) {
      for (const x of t.campos) {
        const nombre = x.unico && conNombre(x.id);
        if (!nombre) continue;
        sueltos.push(
          `CREATE UNIQUE INDEX ${nombrar(nombre)} ON ${nombrar(t.nombre)} (${nombrar(x.nombre)})`,
        );
      }
    }
    c = {
      ...c,
      tablas: c.tablas.map((t) => ({
        ...t,
        campos: t.campos.map((x) => (x.unico && conNombre(x.id) ? { ...x, unico: false } : x)),
      })),
    };
  }
  const enCopia = new Map(c.tablas.map((t) => [t.id, t]));
  const suyas = tablas.map((t) => enCopia.get(t.id) ?? t);
  const { filas, avisos } = filasDe(motor, foto.contenido, tablas);
  return {
    estructura: [
      ...partir(motor, generarScript(motor, soloCon(c, suyas))).map((x) => x.sql),
      ...sueltos,
      ...Object.values(reales.otros).flat(),
    ],
    filas: filas.map(comoOrden),
    objetos: objetosDe(motor, foto.contenido, ordenarObjetos(motor, foto.contenido)).map((x) => ({
      nombre: x.nombre,
      orden: x.sql,
    })),
    avisos,
  };
}

const comoOrden = (x: { tabla: string; numero: number; sql: string }) => ({
  tabla: x.tabla,
  numero: x.numero,
  orden: x.sql,
});

function documentosDe(c: ContenidoDiagrama): Copia['filas'] {
  const inventar = new Documentos(c);
  return c.tablas.flatMap((t) =>
    inventar.inventados(t).map((x, i) => ({
      tabla: t.nombre,
      numero: i + 1,
      orden: { coleccion: t.nombre, orden: 'insertOne', datos: [aJson(x)] },
    })),
  );
}

function copiaMongo(foto: FotoBase): Copia {
  const { contenido: c, reales } = foto;
  return {
    estructura: c.tablas.flatMap((t): OrdenMongo[] => [
      {
        coleccion: '',
        orden: 'createCollection',
        datos: [t.nombre, reales.opciones[t.id] === SIN_VALIDADOR ? {} : aJson(validadorMongo(t))],
      },
      ...indicesMongo(c, t).map((i) => ({
        coleccion: t.nombre,
        orden: 'createIndex',
        datos: [
          aJson(i.claves),
          { ...(aJson(i.opciones) as object), name: reales.nombres[i.llave] ?? i.opciones.name },
        ],
      })),
    ]),
    filas: documentosDe(c),
    objetos: ordenarObjetos('mongodb', c).flatMap((o) => {
      const leida = vistaLeida(c, o);
      if (!leida) return [];
      const datos = [o.nombre, leida.coleccion, leida.pasos.map(aJson)];
      return [{ nombre: o.nombre, orden: { coleccion: '', orden: 'createView', datos } }];
    }),
    avisos: [],
  };
}

/** El diagrama y, además, lo que el script deja en la base hasta que la persona lo borre. */
function conLoQueQueda(
  antes: ContenidoDiagrama,
  despues: ContenidoDiagrama,
  apartados: Map<string, string>,
): ContenidoDiagrama {
  const nombrada = <T extends { id: string; nombre: string }>(x: T): T => ({
    ...x,
    nombre: apartados.get(x.id) ?? x.nombre,
  });
  const viejas = new Map(antes.tablas.map((t) => [t.id, t]));
  const siguen = new Set(despues.tablas.map((t) => t.id));
  const relaciones = new Set(despues.relaciones.map((r) => r.id));
  const objetos = new Set((despues.objetos ?? []).map((o) => o.id));
  const tablas = [
    ...despues.tablas.map((t): Tabla => {
      const propios = new Set(t.campos.map((x) => x.id));
      const sobran = (viejas.get(t.id)?.campos ?? []).filter((x) => !propios.has(x.id));
      const deMadres = new Set(
        madresDe(t).flatMap((id) => viejas.get(id)?.campos.map((x) => x.id) ?? []),
      );
      // Lo que venía de una tabla de la que ya no hereda se queda aquí como propio.
      const sueltos = sobran.map(nombrada).map((x): Campo => {
        if (!x.postgres || deMadres.has(x.postgres.heredado ?? '')) return x;
        const { heredado: _, ...postgres } = x.postgres;
        return { ...x, postgres };
      });
      return { ...t, campos: [...t.campos, ...sueltos] };
    }),
    ...antes.tablas.filter((t) => !siguen.has(t.id)).map(nombrada),
  ];
  const sobran = (antes.objetos ?? []).filter((o) => !objetos.has(o.id));
  const viejos = new Map((antes.tipos ?? []).map((t) => [t.id, t]));
  const tipos = (despues.tipos ?? []).map((t) => {
    const suyas = new Set(t.campos.map((p) => p.id));
    const partes = (viejos.get(t.id)?.campos ?? []).filter((p) => !suyas.has(p.id));
    viejos.delete(t.id);
    return partes.length ? { ...t, campos: [...t.campos, ...partes] } : t;
  });
  tipos.push(...viejos.values());
  return {
    ...despues,
    ...(tipos.length && { tipos }),
    // Lo que una madre todavía tiene, también lo tienen las que heredan de ella.
    tablas: heredar(tablas, true),
    relaciones: [...despues.relaciones, ...antes.relaciones.filter((r) => !relaciones.has(r.id))],
    ...((despues.objetos || sobran.length) && { objetos: [...(despues.objetos ?? []), ...sobran] }),
  };
}

const soloApartados = (t: Tabla, apartados: Map<string, string>): Tabla => ({
  ...t,
  campos: t.campos.filter((x) => apartados.has(x.id)),
});

/** Los nombres al azar que ponen SQL Server y Oracle: en la base real serán otros. */
const AL_AZAR = /^((PK|UQ|CK|DF|FK)__.+__[0-9A-F]{8,16}|SYS_C\d+)$/i;

/** Lo leído en la copia, con lo que solo se sabe de la base real. */
function comoEnLaBase(copia: FotoBase, base: FotoBase): FotoBase {
  const { reales } = copia;
  const conocidos = new Set(Object.values(base.reales.nombres));
  const ids = new Set(
    copia.contenido.tablas.flatMap((t) => [
      t.id,
      ...t.campos.map((x) => x.id),
      ...t.indices.map((i) => i.id),
    ]),
  );
  const juntar = (a: Record<string, string>, b: Record<string, string>) => ({
    ...Object.fromEntries(Object.entries(b).filter(([k]) => ids.has(k))),
    ...a,
  });
  const { base: _, ...contenido } = copia.contenido;
  return {
    ...copia,
    // Los cambios no tocan cómo ordena los textos la base, y la copia usa lo de su motor.
    contenido: { ...contenido, ...(base.contenido.base && { base: base.contenido.base }) },
    base: base.base,
    esquema: base.esquema,
    origen: base.origen,
    ...(base.tablasEnMinusculas && { tablasEnMinusculas: true }),
    reales: {
      ...reales,
      nombres: Object.fromEntries(
        Object.entries(reales.nombres).flatMap(([llave, x]) => {
          if (!AL_AZAR.test(x) || conocidos.has(x)) return [[llave, x]];
          // Que hay un valor por defecto sí se sabe, aunque sea NULL y no se vea en el diagrama.
          return llave.startsWith('df:') ? [[llave, '']] : [];
        }),
      ),
      calculados: [
        ...new Set([...reales.calculados, ...base.reales.calculados.filter((x) => ids.has(x))]),
      ],
      colaciones: juntar(reales.colaciones, base.reales.colaciones),
      detalles: juntar(reales.detalles, base.reales.detalles),
      opciones: juntar(reales.opciones, base.reales.opciones),
      ocupados: [...new Set([...reales.ocupados, ...sinDibujar(base)])],
    },
  };
}

/**
 * El índice de una relación o de un campo que no se repite no se dibuja: lo pone Esquemia, con su nombre
 * y solo si hace falta. Para deshacer hay que poner el que tenía la base: aquí va como uno dibujado.
 */
function conSusIndices(
  motor: Motor,
  c: ContenidoDiagrama,
  base: FotoBase,
  ahora: FotoBase,
): ContenidoDiagrama {
  const deMysql = motor === 'mysql' || motor === 'mariadb';
  const falta = (llave: string) => {
    const nombre = base.reales.nombres[llave];
    return nombre && ahora.reales.nombres[llave] !== nombre ? nombre : '';
  };
  const porTabla = new Map(c.tablas.map((t) => [t.id, t]));
  return {
    ...c,
    tablas: c.tablas.map((t) => {
      const nuevos = c.relaciones.flatMap((r) => {
        const nombre = r.origen === t.id && falta(`ix:${r.id}`);
        if (!nombre) return [];
        const destino = porTabla.get(r.destino);
        const pares = deMysql && destino ? paresOrdenados(r, destino) : r.pares;
        const campos = [...new Set(pares.map((p) => p.origen))];
        return [{ id: `ix${r.id}`, nombre, campos, unico: false }];
      });
      const campos = t.campos.map((x) => {
        const llave = `uq:${x.id}`;
        // Una restricción no es lo mismo que un índice, salvo en MySQL y MariaDB.
        const esIndice = deMysql || !base.reales.restricciones.includes(llave);
        const nombre = x.unico && esIndice && falta(llave);
        if (!nombre || /^sqlite_/i.test(nombre)) return x;
        nuevos.push({ id: `uq${x.id}`, nombre, campos: [x.id], unico: true });
        return { ...x, unico: false };
      });
      return nuevos.length ? { ...t, campos, indices: [...t.indices, ...nuevos] } : t;
    }),
  };
}

/** La base de la copia ya existe. Cómo ordena los textos sí importa: el script cambia con eso. */
const sinCrear = (c: ContenidoDiagrama): ContenidoDiagrama =>
  c.base ? { ...c, base: { ...c.base, crear: false } } : c;

/** Cómo se ejecuta en una mesa, y qué se dice de lo que falla. */
function enMesa(mesa: MesaEnsayo, dobles: Dobles) {
  const intentar = async (orden: Trozo['orden']): Promise<FalloSql | null> => {
    try {
      await mesa.ejecutar(orden);
      return null;
    } catch (e) {
      if (e instanceof FalloSql) return e;
      throw e;
    }
  };
  const correrTodo = async (
    trozos: Trozo[],
    paso: PasoEnsayo,
  ): Promise<ResultadoEnsayo['fallo']> => {
    for (const { orden, linea } of trozos) {
      const e = await intentar(orden);
      if (!e) continue;
      const texto = typeof orden === 'string' ? orden : '';
      // Si falla dentro de un objeto que ya estaba, la línea es de ese y no del script.
      const deOtro = !!e.donde && !texto.toLowerCase().includes(e.donde.toLowerCase());
      const dentro = deOtro
        ? (/^\s*/.exec(texto)?.[0].split('\n').length ?? 1)
        : (e.linea ??
          (e.posicion === undefined ? 1 : texto.slice(0, e.posicion).split('\n').length));
      return {
        paso,
        mensaje: dobles.quitar(e.message).slice(0, 5000),
        ...(linea > 0 && { linea: linea + Math.max(dentro, 1) - 1 }),
        ...(texto && { sentencia: dobles.quitar(texto).slice(0, 5000) }),
      };
    }
    return undefined;
  };
  return { intentar, correrTodo };
}

const aTexto = (x: string) => JSON.stringify(x);

const decir = (d: Diferencia) => (d.de ? `${d.de}.${d.nombre}` : d.nombre);

export const ensayar = (
  { motor, foto, despues }: PedidoEnsayo,
  mesa: MesaEnsayo,
): Promise<ResultadoEnsayo> =>
  foto ? ensayarCambios(motor, foto, despues, mesa) : ensayarTodo(motor, despues, mesa);

const resultadoVacio = (tablas: number): ResultadoEnsayo => ({
  tablas,
  filas: 0,
  sentencias: 0,
  distintas: [],
  quedan: [],
  sinVolver: [],
  deshacer: '',
  advertencias: [],
  alDeshacer: [],
  avisos: [],
  milisegundos: 0,
});

const avisoDeDobles = (dobles: Dobles) =>
  dobles.nombres.length
    ? [
        tr('La base de prueba no tiene {tipos}: en su lugar se usó un texto.', {
          tipos: resumir(dobles.nombres),
        }),
      ]
    : [];

const avisoSinFilas = (tablas: Set<string>) =>
  tablas.size
    ? [
        tr('Algunas filas inventadas no cumplen las reglas de {tablas}, y no se pusieron.', {
          tablas: resumir([...tablas]),
        }),
      ]
    : [];

/** De qué objeto del diagrama es una sentencia que lo crea. */
function objetoDe(motor: Motor, c: ContenidoDiagrama, sql: string): Objeto | undefined {
  if (motor === 'mongodb' || !sql) return undefined;
  try {
    for (const piezas of partesDe(motor, sql)) {
      const nombre = cabeceraDe(piezas)?.nombre.toLowerCase();
      const suyo = c.objetos?.find((o) => o.nombre.toLowerCase() === nombre);
      if (suyo) return suyo;
    }
  } catch (e) {
    if (!(e instanceof ErrorLectura)) throw e;
  }
  return undefined;
}

/**
 * Ejecuta el script que crea todo en una base vacía, comprueba que quede como el diagrama, y usa una
 * vez cada objeto: varios motores aceptan un código que falla al usarlo.
 */
async function ensayarTodo(
  motor: Motor,
  final: ContenidoDiagrama,
  mesa: MesaEnsayo,
): Promise<ResultadoEnsayo> {
  const inicio = performance.now();
  const dobles = doblesDe(final);
  const c = dobles.poner(final);
  const { intentar, correrTodo } = enMesa(mesa, dobles);
  const resultado = resultadoVacio(c.tablas.length);
  const completo = { usados: 0, alUsar: [] as FalloAlUsar[] };
  resultado.completo = completo;
  const terminar = (fallo?: ResultadoEnsayo['fallo']): ResultadoEnsayo => ({
    ...resultado,
    avisos: resultado.avisos.slice(0, 200),
    ...(fallo && { fallo }),
    milisegundos: Math.round(performance.now() - inicio),
  });
  resultado.avisos.push(...avisoDeDobles(dobles));

  let trozos: Trozo[];
  try {
    const script = generarScript(motor, c);
    // Los dobles se crean al principio, y en el script que ve la persona no están.
    const deMas = script.split('\n').length - generarScript(motor, final).split('\n').length;
    trozos = trozosDe(motor, script).map((x) => ({ ...x, linea: Math.max(x.linea - deMas, 0) }));
  } catch (e) {
    if (!(e instanceof ErrorLectura)) throw e;
    return terminar({ paso: 'crear', mensaje: e.message });
  }
  resultado.sentencias = contar(motor, trozos);
  if (motor === 'mysql' || motor === 'mariadb') {
    // La base de prueba ya existe: se le pone cómo comparar los textos, que es lo que hace falta.
    for (const x of trozos) {
      if (typeof x.orden !== 'string') continue;
      x.orden = x.orden.replace(
        /^CREATE DATABASE IF NOT EXISTS\s+`(?:[^`]|``)*`/,
        'ALTER DATABASE',
      );
    }
  }
  const fallo = await correrTodo(trozos, 'crear');
  if (fallo) {
    const suyo = objetoDe(motor, c, fallo.sentencia ?? '');
    return terminar({ ...fallo, ...(suyo && { objeto: suyo.id }) });
  }
  const queda = fotoDe(motor, await mesa.leer(), '', sinCrear(c));
  resultado.distintas = diferencias(motor, queda, sinCrear(c)).map(decir);

  const tablas = porForaneas(c, c.tablas);
  const filas =
    motor === 'mongodb' ? documentosDe(c) : filasDe(motor, c, tablas).filas.map(comoOrden);
  const sinFilas = new Set<string>();
  for (const { tabla, orden } of filas) {
    if (await intentar(orden)) sinFilas.add(tabla);
    else resultado.filas++;
  }
  resultado.avisos.push(...avisoSinFilas(sinFilas));
  for (const o of ordenarObjetos(motor, c)) {
    completo.usados++;
    for (const orden of comoSeUsa(motor, c, o)) {
      const e = await intentar(orden);
      if (!e) continue;
      completo.alUsar.push({
        objeto: o.id,
        nombre: o.nombre,
        mensaje: dobles.quitar(e.message).slice(0, 5000),
      });
      if (motor !== 'mongodb') await intentar('ROLLBACK');
      break;
    }
  }
  return terminar();
}

/** Lo que se ejecuta para usar un objeto una vez. */
function comoSeUsa(motor: Motor, c: ContenidoDiagrama, o: Objeto): Trozo['orden'][] {
  if (motor === 'mongodb') return [{ coleccion: o.nombre, orden: 'find', datos: [{}] }];
  // Lo que escribió la persona puede contar con sus propias filas, que aquí no están.
  const suya = o.prueba?.datos.length ? '' : o.prueba?.llamada;
  return partirLlamada(motor, suya || llamadaInicial(motor, c, o)).map((x) => x.sql);
}

async function ensayarCambios(
  motor: Motor,
  leida: FotoBase,
  final: ContenidoDiagrama,
  mesa: MesaEnsayo,
): Promise<ResultadoEnsayo> {
  const inicio = performance.now();
  const dobles = doblesDe(leida.contenido, final);
  const deVerdad = leida.contenido;
  const antes = sinCrear(dobles.poner(deVerdad));
  const despues = sinCrear(dobles.poner(final));
  // En SQL Server el esquema va delante de cada nombre, y la copia está en el de siempre.
  const foto = { ...leida, contenido: antes };
  const alEjecutar = (f: FotoBase) => (motor === 'sqlserver' ? { ...f, esquema: '' } : f);
  const resultado = resultadoVacio(antes.tablas.length);
  const terminar = (fallo?: ResultadoEnsayo['fallo']): ResultadoEnsayo => ({
    ...resultado,
    avisos: resultado.avisos.slice(0, 200),
    ...(fallo && { fallo }),
    milisegundos: Math.round(performance.now() - inicio),
  });
  const { intentar, correrTodo } = enMesa(mesa, dobles);
  const leer = async (diagrama: ContenidoDiagrama) =>
    fotoDe(motor, await mesa.leer(), foto.origen, diagrama);

  const copia = motor === 'mongodb' ? copiaMongo(foto) : copiaSql(motor, foto);
  resultado.avisos.push(...copia.avisos, ...avisoDeDobles(dobles));
  for (const orden of copia.estructura) {
    const e = await intentar(orden);
    if (e) return terminar({ paso: 'copiar', mensaje: e.message.slice(0, 5000) });
  }
  if (motor !== 'mongodb' && Object.keys(foto.reales.nombres).length) {
    for (const sql of copiarNombres(motor, await leer(antes), foto)) {
      const e = await intentar(sql);
      if (e) {
        resultado.avisos.push(
          tr('No se pudo copiar un nombre de tu base: {mensaje}', { mensaje: e.message }),
        );
      }
    }
  }
  const sinFilas = new Set<string>();
  for (const { tabla, orden } of copia.filas) {
    if (await intentar(orden)) sinFilas.add(tabla);
    else resultado.filas++;
  }
  resultado.avisos.push(...avisoSinFilas(sinFilas));
  for (const { nombre, orden } of copia.objetos) {
    const e = await intentar(orden);
    if (!e) continue;
    resultado.avisos.push(
      tr('{nombre} no se pudo crear: {mensaje}', { nombre, mensaje: e.message }),
    );
  }
  const ocultos = sinDibujar(foto);
  if (ocultos.length) {
    resultado.avisos.push(
      tr('Se ensayó sin lo que tu base tiene y Esquemia no dibuja: {nombres}.', {
        nombres: resumir(ocultos),
      }),
    );
  }

  const ida = generarCambios(motor, alEjecutar(foto), despues);
  resultado.advertencias = ida.advertencias;
  let trozos: Trozo[];
  try {
    trozos = trozosDe(motor, ida.script);
  } catch (e) {
    if (!(e instanceof ErrorLectura)) throw e;
    return terminar({ paso: 'cambiar', mensaje: e.message });
  }
  resultado.sentencias = contar(motor, trozos);
  const alCambiar = await correrTodo(trozos, 'cambiar');
  if (alCambiar) return terminar(alCambiar);

  const nueva = await leer(conLoQueQueda(antes, despues, ida.apartados));
  if (motor === 'mongodb') {
    // Un campo que dejó su nombre a otro sigue en los documentos, aunque ya no esté en las reglas.
    nueva.contenido = conLoQueQueda(
      { ...antes, tablas: antes.tablas.map((t) => soloApartados(t, ida.apartados)) },
      nueva.contenido,
      ida.apartados,
    );
  }
  const nombrado = (x: string) => ida.borrar.some((s) => s.includes(aTexto(x)));
  const enDiagrama = new Set(despues.tablas.map((t) => t.id));
  const deAntes = new Set([
    ...antes.tablas.flatMap((t) => t.campos.map((x) => `campo:${x.id}`)),
    ...(antes.objetos ?? []).map((o) => `objeto:${o.id}`),
  ]);
  for (const d of diferencias(motor, nueva, despues)) {
    // En MongoDB, un índice que hace caducar documentos los borra: también va comentado.
    const comentado = motor === 'mongodb' && d.clase === 'indice' && nombrado(d.nombre);
    const queda =
      comentado ||
      (d.clase === 'tipo' &&
        ida.borrar.some((s) => s.includes(` ${nombrePostgres(d.nombre)} DROP `))) ||
      (d.estado === 'base' &&
        ((d.clase !== 'objeto' && !enDiagrama.has(d.tabla)) ||
          deAntes.has(d.id) ||
          // Un campo que se copió a otro nuevo.
          (d.clase === 'campo' && /_antes(_?\d+)?$/i.test(d.nombre))));
    if (!queda) resultado.distintas.push(decir(d));
    else if (comentado || /^(tabla|campo|objeto|tipo)$/.test(d.clase))
      resultado.quedan.push(decir(d));
  }

  const conocida = comoEnLaBase(nueva, foto);
  const meta = motor === 'mongodb' ? antes : conSusIndices(motor, antes, foto, conocida);
  const vuelta = generarCambios(motor, alEjecutar(conocida), meta);
  const conBase = deVerdad.base ? { ...meta, base: deVerdad.base } : meta;
  const escrito = generarCambios(motor, conocida, conBase);
  resultado.deshacer = dobles.quitar(escrito.script);
  resultado.alDeshacer = escrito.advertencias;
  const alDeshacer = await correrTodo(
    [
      ...trozosDe(motor, vuelta.script),
      ...trozosDe(motor, vuelta.borrar.join('\n')).map((x) => ({
        ...x,
        // En el script van comentadas: no hay una línea que enseñar.
        linea: 0,
      })),
    ],
    'deshacer',
  );
  if (alDeshacer) return terminar(alDeshacer);
  resultado.sinVolver = diferencias(motor, await leer(antes), antes).map(decir);
  return terminar();
}
