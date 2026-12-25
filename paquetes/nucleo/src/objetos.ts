import type { ClaseObjeto, ContenidoDiagrama, Objeto } from './diagrama.ts';
import { tr } from './idioma.ts';
import { ErrorLectura, type Pieza, saltarBlancos, sentencias } from './importar/lexico.ts';
import { LEXICOS } from './importar/lexicos.ts';
import { escribirTexto, escribirValor } from './mongo.ts';
import type { Motor } from './motor.ts';
import { crearId } from './operaciones.ts';
import { NOMBRAR } from './renombrar.ts';
import type { MotorSql } from './tipos.ts';
import { leerTuberia } from './tuberia.ts';
import { consultaDe, pasosDe } from './vistas.ts';

/** Vistas, funciones, procedimientos y triggers: cómo se leen y cómo van en el script. */

const OFRECE: Partial<Record<Motor, readonly ClaseObjeto[]>> = {
  sqlite: ['vista', 'trigger'],
  mongodb: ['vista'],
};

/** Los objetos que tiene cada motor. */
export const clasesDe = (motor: Motor): readonly ClaseObjeto[] =>
  OFRECE[motor] ?? ['vista', 'funcion', 'procedimiento', 'trigger'];

const PALABRAS: Record<string, ClaseObjeto> = {
  VIEW: 'vista',
  FUNCTION: 'funcion',
  PROC: 'procedimiento',
  PROCEDURE: 'procedimiento',
  TRIGGER: 'trigger',
};

export interface Cabecera {
  clase: ClaseObjeto;
  nombre: string;
  /** Dónde está escrito el nombre, con sus comillas. */
  desde: number;
  hasta: number;
}

const palabra = (p: Pieza | undefined) => (p?.clase === 'palabra' ? p.valor.toUpperCase() : '');

/** Entre CREATE y lo que crea caben opciones: `OR REPLACE`, `DEFINER = …`, `MATERIALIZED`. */
const OPCIONES = 24;

/** Qué crea una sentencia, si es uno de estos objetos. */
export function cabeceraDe(piezas: Pieza[]): Cabecera | null {
  if (palabra(piezas[0]) !== 'CREATE') return null;
  const i = piezas.slice(0, OPCIONES).findIndex((p) => PALABRAS[palabra(p)]);
  const clase = PALABRAS[palabra(piezas[i])];
  if (!clase) return null;
  let n = i + 1;
  if (palabra(piezas[n]) === 'IF') {
    while (n < piezas.length && palabra(piezas[n]) !== 'EXISTS') n++;
    n++;
  }
  // Puede llevar antes el esquema.
  while (piezas[n + 1]?.valor === '.' && piezas[n + 1]?.clase === 'signo') n += 2;
  const nombre = piezas[n];
  if (!nombre || nombre.clase === 'signo') return null;
  return { clase, nombre: nombre.valor, desde: nombre.desde, hasta: nombre.hasta };
}

/** El cuerpo `BEGIN ATOMIC … END` de PostgreSQL trae sus propios puntos y comas. */
export function juntarAtomicas(partes: Iterable<Pieza[]>): Pieza[][] {
  const juntas: Pieza[][] = [];
  let abierta: Pieza[] | null = null;
  for (const piezas of partes) {
    if (abierta) abierta.push(...piezas);
    else {
      juntas.push(piezas);
      if (piezas.some((p, i) => palabra(p) === 'BEGIN' && palabra(piezas[i + 1]) === 'ATOMIC')) {
        abierta = piezas;
      }
    }
    if (abierta && palabra(abierta.at(-1)) === 'END') abierta = null;
  }
  return juntas;
}

/** Las sentencias que hay en el texto de un objeto. Falla si algo quedó sin cerrar. */
export function partesDe(motor: MotorSql, sql: string): Pieza[][] {
  const partes = [...sentencias(sql, LEXICOS[motor], () => true)];
  if (motor === 'postgresql') return juntarAtomicas(partes);
  const deRutina = partes[0] && cabeceraDe(partes[0]);
  // MySQL no dice dónde termina una rutina: lo dice el DELIMITER, que aquí no se escribe.
  return (motor === 'mysql' || motor === 'mariadb') && deRutina && deRutina.clase !== 'vista'
    ? [partes.flat()]
    : partes;
}

/** Lo que crea el texto de un objeto. Un trigger de PostgreSQL crea antes su función. */
export function leerCabecera(motor: MotorSql, sql: string, clase?: ClaseObjeto): Cabecera | null {
  try {
    const todas = partesDe(motor, sql).flatMap((p) => cabeceraDe(p) ?? []);
    return todas.find((x) => x.clase === clase) ?? todas[0] ?? null;
  } catch (e) {
    if (e instanceof ErrorLectura) return null;
    throw e;
  }
}

/** Cambia por un espacio los puntos y coma que haya después de `desde`, fuera de los comentarios. */
export function sinPuntoYComa(motor: MotorSql, sql: string, desde: number): string {
  const partes: string[] = [];
  let copiado = 0;
  for (let i = desde; ; i++) {
    i = saltarBlancos(sql, i, LEXICOS[motor]);
    if (sql[i] !== ';') return partes.join('') + sql.slice(copiado);
    partes.push(sql.slice(copiado, i), ' ');
    copiado = i + 1;
  }
}

/** SQL*Plus corta una sentencia en la primera línea vacía: se quitan las que no son parte de un texto. */
function sinLineasVacias(texto: string, piezas: Pieza[], hasta: number): string {
  let salida = '';
  let i = 0;
  for (const p of piezas.filter((x) => x.hasta <= hasta)) {
    salida += texto.slice(i, p.desde).replace(/\n\s*\n/g, '\n') + texto.slice(p.desde, p.hasta);
    i = p.hasta;
  }
  const comentario = sinPuntoYComa('oracle', texto, hasta).slice(hasta).trim();
  return salida + (comentario ? `\n${comentario.replace(/\n\s*\n/g, '\n')}\n` : '');
}

/** El texto de un objeto sin blancos ni punto y coma al final, listo para cerrarlo. */
function sinCierre(motor: MotorSql, sql: string, conVacias: boolean): string {
  const texto = sql.replaceAll('\r\n', '\n').trim();
  let hasta = texto.length;
  try {
    // El último punto y coma puede tener detrás un comentario.
    // En Oracle, el de una rutina es una pieza más.
    const piezas = partesDe(motor, texto).flat();
    hasta = piezas.findLast((p) => p.valor !== ';' || p.clase !== 'signo')?.hasta ?? hasta;
    if (motor === 'oracle' && !conVacias) return sinLineasVacias(texto, piezas, hasta);
  } catch {
    return texto;
  }
  const comentario = sinPuntoYComa(motor, texto, hasta).slice(hasta).trim();
  return texto.slice(0, hasta) + (comentario ? `\n${comentario}\n` : '');
}

/** El texto con el que se crea un objeto, tal como lo recibe el motor. Vacío si le falta algo. */
export function sqlDe(motor: MotorSql, c: ContenidoDiagrama, o: Objeto, conVacias = false): string {
  if (!o.armado) return sinCierre(motor, o.sql, conVacias);
  const consulta = consultaDe(motor, c, o.armado);
  // En Oracle el script no se deshace si falla a la mitad: así se puede volver a ejecutar.
  const crear = motor === 'oracle' ? 'CREATE OR REPLACE' : 'CREATE';
  return consulta && `${crear} VIEW ${NOMBRAR[motor](o.nombre)} AS\n${consulta}`;
}

/** Los pasos de una vista de MongoDB como van en el script. */
export const pasosEscritos = (c: ContenidoDiagrama, o: Objeto): string =>
  o.armado ? escribirValor(pasosDe(c, o.armado)) : o.sql;

/** De qué colección lee una vista de MongoDB y con qué pasos, o `null` si no se pueden leer. */
export function vistaLeida(c: ContenidoDiagrama, o: Objeto) {
  const origen = c.tablas.find((t) => t.id === (o.armado?.tabla ?? o.coleccion));
  if (!origen) return null;
  try {
    const pasos = o.armado ? pasosDe(c, o.armado) : leerTuberia(o.sql);
    return { coleccion: origen.nombre, pasos };
  } catch (e) {
    if (e instanceof ErrorLectura) return null;
    throw e;
  }
}

/** La orden de mongosh que crea una vista, o vacía si sus pasos no se pueden leer. */
export function vistaMongo(c: ContenidoDiagrama, o: Objeto): string {
  const leida = vistaLeida(c, o);
  return leida
    ? `db.createView(${escribirTexto(o.nombre)}, ${escribirTexto(leida.coleccion)}, ${escribirValor(leida.pasos)});`
    : '';
}

const NOMBRES =
  /--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|'(?:[^']|'')*(?:'|$)|["`[]([^"`\]]{1,256})["`\]]|([\p{L}_][\p{L}\p{N}_$#]*)/gu;

/** Los nombres que aparecen en un texto, en minúsculas. No sabe si son de una tabla o de otra cosa. */
export function nombresEn(sql: string): Set<string> {
  const nombres = new Set<string>();
  for (const m of sql.matchAll(NOMBRES)) {
    const nombre = m[1] ?? m[2];
    if (nombre) nombres.add(nombre.toLowerCase());
  }
  return nombres;
}

const TURNO: Record<ClaseObjeto, number> = { funcion: 0, vista: 1, procedimiento: 2, trigger: 3 };

/** Los objetos en un orden en que cada uno va después de los que usa. */
export function ordenarObjetos(motor: Motor, c: ContenidoDiagrama): Objeto[] {
  const objetos = [...(c.objetos ?? [])].sort((a, b) => TURNO[a.clase] - TURNO[b.clase]);
  const porNombre = Map.groupBy(objetos, (o) => o.nombre.toLowerCase());
  const usados = (o: Objeto) => {
    if (o.armado) return [];
    const texto = motor === 'mongodb' ? o.sql.replace(/["']/g, ' ') : o.sql;
    return [...nombresEn(texto)].flatMap((n) => porNombre.get(n) ?? []);
  };
  const listos = new Set<Objeto>();
  const abiertos = new Set<Objeto>();
  const poner = (o: Objeto) => {
    // Si se usan entre ellos no hay un orden bueno: queda el de su clase.
    if (listos.has(o) || abiertos.has(o)) return;
    abiertos.add(o);
    usados(o).forEach(poner);
    listos.add(o);
  };
  objetos.forEach(poner);
  return [...listos];
}

/** Un delimitador que no aparezca en el texto. */
function delimitador(sql: string): string {
  let fin = '$$';
  for (let n = 1; sql.includes(fin); n++) fin = `$fin${n}$`;
  return fin;
}

/** Un objeto como va en el script, con lo que necesita para terminar. */
export function cerrar(motor: MotorSql, o: Objeto, sql: string): string {
  if ((motor === 'mysql' || motor === 'mariadb') && o.clase !== 'vista') {
    const fin = delimitador(sql);
    return `DELIMITER ${fin}\n${sql}${fin}\nDELIMITER ;`;
  }
  if (motor !== 'oracle') return `${sql};`;
  return o.clase === 'vista' ? `${sql};` : `${sql};\n/`;
}

/** Los objetos del diagrama como van en el script, uno por elemento. */
export function objetosSql(motor: Motor, c: ContenidoDiagrama): string[] {
  return ordenarObjetos(motor, c).flatMap((o) => {
    if (motor === 'mongodb') return vistaMongo(c, o) || [];
    const sql = sqlDe(motor, c, o);
    return sql ? cerrar(motor, o, sql) : [];
  });
}

// --- Cambios ---

export const cambiarObjeto = (
  c: ContenidoDiagrama,
  id: string,
  cambio: (o: Objeto) => Objeto,
): ContenidoDiagrama => ({
  ...c,
  objetos: (c.objetos ?? []).map((o) => (o.id === id ? cambio(o) : o)),
});

export const crearObjeto = (
  c: ContenidoDiagrama,
  datos: Omit<Objeto, 'id'>,
  id = crearId(),
): ContenidoDiagrama => ({ ...c, objetos: [...(c.objetos ?? []), { ...datos, id }] });

export const borrarObjeto = (c: ContenidoDiagrama, id: string): ContenidoDiagrama => ({
  ...c,
  objetos: (c.objetos ?? []).filter((o) => o.id !== id),
});

/** Cambia el texto, y el nombre si en el texto es otro. */
export const escribirObjeto = (motor: Motor, c: ContenidoDiagrama, id: string, sql: string) =>
  cambiarObjeto(c, id, (o) => {
    const nombre = motor === 'mongodb' ? null : leerCabecera(motor, sql, o.clase)?.nombre;
    return { ...o, sql, nombre: nombre ?? o.nombre };
  });

/** El texto con otro nombre. SQL Server guarda el de antes cuando algo cambia de nombre. */
export function conNombre(
  motor: MotorSql,
  sql: string,
  clase: ClaseObjeto,
  nombre: string,
): string {
  const cabecera = leerCabecera(motor, sql, clase);
  if (!cabecera || cabecera.nombre === nombre) return sql;
  return sql.slice(0, cabecera.desde) + NOMBRAR[motor](nombre) + sql.slice(cabecera.hasta);
}

/** Cambia el nombre, también donde está escrito en el texto. */
export const renombrarObjeto = (motor: Motor, c: ContenidoDiagrama, id: string, nombre: string) =>
  cambiarObjeto(c, id, (o) => {
    if (motor === 'mongodb' || o.armado) return { ...o, nombre };
    return { ...o, nombre, sql: conNombre(motor, o.sql, o.clase, nombre) };
  });

/** Deja de armar una vista con el ratón, para escribirla a mano desde donde estaba. */
export const soltarArmado = (motor: Motor, c: ContenidoDiagrama, id: string) =>
  cambiarObjeto(c, id, (o) => {
    if (!o.armado) return o;
    const { armado, ...resto } = o;
    if (motor === 'mongodb') {
      const pasos = pasosDe(c, armado);
      return { ...resto, coleccion: armado.tabla, sql: escribirValor(pasos) };
    }
    return {
      ...resto,
      sql: sqlDe(motor, c, o) || `CREATE VIEW ${NOMBRAR[motor](o.nombre)} AS\nSELECT `,
    };
  });

export const nombreClase = (clase: ClaseObjeto): string =>
  tr(
    (
      {
        vista: 'Vista',
        funcion: 'Función',
        procedimiento: 'Procedimiento',
        trigger: 'Trigger',
      } as const
    )[clase],
  );
