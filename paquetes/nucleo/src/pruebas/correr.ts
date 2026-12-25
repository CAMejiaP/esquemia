import { tr } from '../idioma.ts';
import type { PlanPrueba } from './plan.ts';

/** Ejecuta un plan en una base de usar y tirar. Igual en el navegador que en el servidor. */

export type Celda = string | null;

export interface TablaResultado {
  columnas: string[];
  filas: Celda[][];
  /** Cuántas filas dio en total: `filas` lleva solo las primeras. */
  total: number;
}

/** Lo que falló, dicho por el motor. */
export class FalloSql extends Error {
  /** En qué letra de lo que se envió, contando desde 0. */
  readonly posicion: number | undefined;
  /** En qué línea de lo que se envió, o de la rutina `donde`. */
  readonly linea: number | undefined;
  /** La rutina en la que estaba, si no era lo que se envió. */
  readonly donde: string | undefined;

  constructor(
    mensaje: string,
    lugar: {
      posicion?: number | undefined;
      linea?: number | undefined;
      donde?: string | undefined;
    } = {},
  ) {
    super(mensaje);
    this.posicion = lugar.posicion;
    this.linea = lugar.linea;
    this.donde = lugar.donde;
  }
}

/** Una conexión a una base vacía. Falla con `FalloSql` si es culpa de lo que se ejecuta. */
export interface Sesion {
  /** Ejecuta una sentencia, y da las tablas que devuelve. */
  ejecutar(sql: string): Promise<TablaResultado[]>;
  /** Los avisos que llegaron desde la última vez que se pidieron. */
  mensajes(): string[];
}

export interface CambioDeTabla {
  tabla: string;
  columnas: string[];
  nuevas: Celda[][];
  borradas: Celda[][];
  cambiadas: { antes: Celda[]; despues: Celda[] }[];
}

export interface Resultado {
  tablas: TablaResultado[];
  cambios: CambioDeTabla[];
  mensajes: string[];
  avisos: string[];
  fallo?: {
    mensaje: string;
    /** Falta si falló lo que se ejecuta para probarlo, o al crear las tablas. */
    objeto?: string;
    nombre?: string;
    fase: 'tablas' | 'objeto' | 'llamada';
    linea?: number;
  };
  milisegundos: number;
}

export const MAXIMO_FILAS = 200;
const MAXIMO_CELDA = 2000;
const MAXIMO_TABLAS = 20;
const MAXIMO_MENSAJES = 200;

/** Recorta un resultado para que quepa en la pantalla y en la respuesta. */
export function recortar(
  columnas: string[],
  filas: Iterable<unknown[]>,
  total?: number,
): TablaResultado {
  const primeras: Celda[][] = [];
  let cuantas = 0;
  for (const fila of filas) {
    if (cuantas++ < MAXIMO_FILAS) primeras.push(fila.map(celda));
  }
  return { columnas, filas: primeras, total: total ?? cuantas };
}

const dosCifras = (n: number) => String(n).padStart(2, '0');

/** Un valor como lo leería una persona. */
export function celda(x: unknown): Celda {
  if (x === null || x === undefined) return null;
  let texto: string;
  if (typeof x === 'string') texto = x;
  else if (x instanceof Date) {
    if (Number.isNaN(x.getTime())) return '';
    const hora = `${dosCifras(x.getUTCHours())}:${dosCifras(x.getUTCMinutes())}:${dosCifras(x.getUTCSeconds())}`;
    const milis = x.getUTCMilliseconds();
    texto = `${x.toISOString().slice(0, 10)} ${hora}${milis ? `.${String(milis).padStart(3, '0')}` : ''}`;
  } else if (x instanceof Uint8Array) {
    const primeros = Array.from(x.subarray(0, MAXIMO_CELDA / 2), (b) =>
      b.toString(16).padStart(2, '0'),
    );
    texto = `0x${primeros.join('')}`;
  } else if (typeof x === 'object') texto = JSON.stringify(x) ?? '';
  else texto = String(x);
  return texto.length > MAXIMO_CELDA ? `${texto.slice(0, MAXIMO_CELDA)}…` : texto;
}

/** En qué se diferencian dos fotos de una tabla. Sin clave, un cambio son una borrada y una nueva. */
export function comparado(
  tabla: { nombre: string; clave: string[] },
  antes: TablaResultado,
  despues: TablaResultado,
): CambioDeTabla | null {
  const { columnas } = despues;
  const minusculas = columnas.map((x) => x.toLowerCase());
  const claves = tabla.clave.map((x) => minusculas.indexOf(x.toLowerCase()));
  const conClave = claves.length > 0 && !claves.includes(-1);
  const entera = (f: Celda[]) => JSON.stringify(f);
  const clave = (f: Celda[]) => (conClave ? JSON.stringify(claves.map((i) => f[i])) : entera(f));
  const viejas = Map.groupBy(antes.filas, clave);
  const cambio: CambioDeTabla = {
    tabla: tabla.nombre,
    columnas,
    nuevas: [],
    borradas: [],
    cambiadas: [],
  };
  for (const fila of despues.filas) {
    const vieja = viejas.get(clave(fila))?.shift();
    if (!vieja) cambio.nuevas.push(fila);
    else if (entera(vieja) !== entera(fila)) cambio.cambiadas.push({ antes: vieja, despues: fila });
  }
  cambio.borradas = [...viejas.values()].flat();
  return cambio.nuevas.length || cambio.borradas.length || cambio.cambiadas.length ? cambio : null;
}

export async function correr(plan: PlanPrueba, sesion: Sesion): Promise<Resultado> {
  const inicio = performance.now();
  const resultado: Resultado = {
    tablas: [],
    cambios: [],
    mensajes: [],
    avisos: [...plan.avisos],
    milisegundos: 0,
  };
  const fallar = (fallo: Resultado['fallo']) => {
    resultado.milisegundos = Math.round(performance.now() - inicio);
    return { ...resultado, ...(fallo && { fallo }) };
  };
  const intentar = async (sql: string): Promise<TablaResultado[] | FalloSql> => {
    try {
      return await sesion.ejecutar(sql);
    } catch (e) {
      if (e instanceof FalloSql) return e;
      throw e;
    }
  };
  /** De qué objeto es un fallo, y en qué línea del texto que ve la persona. */
  const lugarDe = (f: FalloSql, sql: string, primera: number, objeto?: { id: string }) => {
    for (const o of f.donde ? plan.objetos : []) {
      const suya = o.rutinas.find((x) => x.nombre.toLowerCase() === f.donde?.toLowerCase());
      if (!suya) continue;
      const linea = f.linea === undefined ? undefined : f.linea + suya.linea + o.linea - 2;
      return { objeto: o.id, nombre: o.nombre, ...(linea !== undefined && { linea }) };
    }
    const enTexto = f.donde
      ? undefined
      : (f.linea ??
        (f.posicion === undefined ? undefined : sql.slice(0, f.posicion).split('\n').length));
    return {
      ...(objeto && { objeto: objeto.id }),
      ...(enTexto !== undefined && { linea: enTexto + primera - 1 }),
    };
  };

  for (const sql of plan.estructura) {
    const fallo = await intentar(sql);
    if (fallo instanceof FalloSql) return fallar({ fase: 'tablas', mensaje: fallo.message });
  }
  for (const { tabla, numero, sql } of plan.filas) {
    const fallo = await intentar(sql);
    if (!(fallo instanceof FalloSql)) continue;
    resultado.avisos.push(
      tr('La fila {n} de {tabla} no se puso: {mensaje}', {
        n: numero,
        tabla,
        mensaje: fallo.message,
      }),
    );
  }
  for (const o of plan.objetos) {
    const fallo = await intentar(o.sql);
    if (!(fallo instanceof FalloSql)) continue;
    if (o.id === plan.objeto) {
      return fallar({
        fase: 'objeto',
        nombre: o.nombre,
        mensaje: fallo.message,
        ...lugarDe(fallo, o.sql, o.linea, o),
      });
    }
    // El que se prueba quizá no lo necesita: si sí, lo dirá su propio error.
    resultado.avisos.push(
      tr('{nombre} no se pudo crear: {mensaje}', { nombre: o.nombre, mensaje: fallo.message }),
    );
  }

  const mirar = async () => {
    const fotos = new Map<string, TablaResultado>();
    for (const t of plan.tablas) {
      const leida = await intentar(t.sql);
      const [una] = leida instanceof FalloSql ? [] : leida;
      if (una) fotos.set(t.nombre, una);
    }
    return fotos;
  };
  const antes = await mirar();
  sesion.mensajes();
  let fallo: Resultado['fallo'];
  for (const { sql, linea } of plan.llamada) {
    const dado = await intentar(sql);
    resultado.mensajes.push(...sesion.mensajes());
    if (dado instanceof FalloSql) {
      fallo = { fase: 'llamada', mensaje: dado.message, ...lugarDe(dado, sql, linea) };
      // Lo que quedó a medias dentro de una transacción no cuenta.
      await intentar('ROLLBACK');
      break;
    }
    resultado.tablas.push(...dado.slice(0, MAXIMO_TABLAS - resultado.tablas.length));
  }
  resultado.mensajes = resultado.mensajes.slice(0, MAXIMO_MENSAJES).map((x) => celda(x) ?? '');
  const despues = await mirar();
  for (const t of plan.tablas) {
    const [vieja, nueva] = [antes.get(t.nombre), despues.get(t.nombre)];
    const cambio = vieja && nueva && comparado(t, vieja, nueva);
    if (cambio) resultado.cambios.push(cambio);
  }
  return fallar(fallo);
}
