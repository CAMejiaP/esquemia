import { resumir } from '../cambios/plan.ts';
import type { ContenidoDiagrama, Objeto, Prueba, Tabla } from '../diagrama.ts';
import { tr } from '../idioma.ts';
import { ErrorLectura, sentencias } from '../importar/lexico.ts';
import { LEXICOS } from '../importar/lexicos.ts';
import type { Motor } from '../motor.ts';
import { generarScript } from '../motores.ts';
import {
  cabeceraDe,
  juntarAtomicas,
  nombresEn,
  ordenarObjetos,
  partesDe,
  sqlDe,
} from '../objetos.ts';
import { NOMBRAR } from '../renombrar.ts';
import type { MotorSql } from '../tipos.ts';
import { extensionesDe } from '../tipos-propios.ts';
import { analizar } from '../uso.ts';
import { doblesDe } from './dobles.ts';
import { Ejemplos, insertar, porForaneas } from './ejemplos.ts';
import { llamadaInicial } from './llamada.ts';

/** Todo lo que hay que hacer para probar un objeto en una base vacía, sin decir en cuál. */

export interface Trozo {
  sql: string;
  /** Dónde empieza en el texto del que salió, contando desde 1. */
  linea: number;
}

export interface PlanPrueba {
  motor: MotorSql;
  objeto: string;
  /** Las tablas que hacen falta. */
  tablas: { nombre: string; sql: string; clave: string[] }[];
  /** Las de PostgreSQL que hay que tener para crear sus tipos. */
  extensiones?: string[];
  estructura: string[];
  filas: { tabla: string; numero: number; sql: string }[];
  /** En el orden en que hay que crearlos. El que se prueba también está. */
  objetos: {
    id: string;
    nombre: string;
    sql: string;
    /** En qué línea del texto que ve la persona empieza `sql`. */
    linea: number;
    /** Lo que crea, y en qué línea de `sql` empieza a contar el motor al decir dónde falló. */
    rutinas: { nombre: string; linea: number }[];
  }[];
  llamada: Trozo[];
  /** Lo que ya se sabe que no va a funcionar. */
  avisos: string[];
}

/** Dónde empieza y termina cada sentencia de un script. */
function cortes(motor: MotorSql, script: string): { desde: number; hasta: number }[] {
  try {
    const leidas = [...sentencias(script, LEXICOS[motor], () => true)];
    const partes = motor === 'postgresql' ? juntarAtomicas(leidas) : leidas;
    return partes.flatMap((p) => {
      const [primera, ultima] = [p[0], p.at(-1)];
      return primera && ultima ? [{ desde: primera.desde, hasta: ultima.hasta }] : [];
    });
  } catch (e) {
    if (!(e instanceof ErrorLectura)) throw e;
    // Que lo diga el motor.
    return [{ desde: 0, hasta: script.length }];
  }
}

const trozoDe =
  (script: string) =>
  ({ desde, hasta }: { desde: number; hasta: number }): Trozo => ({
    sql: script.slice(desde, hasta),
    linea: script.slice(0, desde).split('\n').length,
  });

/** Las sentencias de un script, como las mandaría un programa: una por una. */
export const partir = (motor: MotorSql, script: string): Trozo[] =>
  cortes(motor, script).map(trozoDe(script));

/** Un script de Esquemia entero, como lo mandaría el programa de cada motor. */
export function partirScript(motor: MotorSql, script: string): Trozo[] {
  if (motor === 'sqlserver') {
    return partirLlamada(motor, script).filter((x) => cortes(motor, x.sql).length > 0);
  }
  if (motor !== 'oracle') return partir(motor, script);
  const trozos: { desde: number; hasta: number }[] = [];
  let hechas = 0;
  for (const x of cortes(motor, script)) {
    if (x.desde < hechas) continue;
    // Un bloque de PL/SQL sigue hasta la barra, con sus propios puntos y comas.
    const enBloque = /^(BEGIN|DECLARE)\b/i.test(script.slice(x.desde, x.hasta));
    const barra = enBloque ? /^[ \t]*\/[ \t]*$/m.exec(script.slice(x.desde)) : null;
    const hasta = barra
      ? x.desde + script.slice(x.desde, x.desde + barra.index).trimEnd().length
      : x.hasta;
    trozos.push({ desde: x.desde, hasta });
    hechas = hasta;
  }
  return trozos.map(trozoDe(script));
}

/** Lo que se ejecuta. En T-SQL y PL/SQL va entero, porque sus variables viven en un solo envío. */
export function partirLlamada(motor: MotorSql, texto: string): Trozo[] {
  if (motor === 'sqlserver') {
    let linea = 1;
    return texto.split(/^[ \t]*GO[ \t]*;?[ \t]*$/im).flatMap((sql) => {
      const suya = linea;
      linea += sql.split('\n').length - 1;
      return sql.trim() ? [{ sql, linea: suya }] : [];
    });
  }
  if (motor === 'oracle') {
    let linea = 1;
    return texto.split(/^[ \t]*\/[ \t]*$/m).flatMap((sql) => {
      const suya = linea;
      linea += sql.split('\n').length - 1;
      if (!sql.trim()) return [];
      const enBloque = /^(\s|--[^\n]*\n|\/\*[\s\S]*?\*\/)*(BEGIN|DECLARE|CREATE)\b/i.test(sql);
      return enBloque
        ? [{ sql, linea: suya }]
        : partir(motor, sql).map((x) => ({ ...x, linea: x.linea + suya - 1 }));
    });
  }
  return partir(motor, texto);
}

function rutinasDe(motor: MotorSql, sql: string): { nombre: string; linea: number }[] {
  try {
    return partesDe(motor, sql).flatMap((piezas) => {
      const cabecera = cabeceraDe(piezas);
      if (!cabecera) return [];
      // PostgreSQL cuenta desde donde se abre el cuerpo de la función.
      const cuerpo =
        motor === 'postgresql' &&
        piezas.find((p, i) => p.clase === 'texto' && piezas[i - 1]?.valor.toLowerCase() === 'as');
      // Y Oracle, en un trigger, desde donde empieza su bloque.
      const bloque =
        motor === 'oracle' &&
        cabecera.clase === 'trigger' &&
        piezas.find((p) => p.clase === 'palabra' && /^(DECLARE|BEGIN)$/i.test(p.valor));
      const desde = cuerpo || bloque;
      const linea = desde ? sql.slice(0, desde.desde).split('\n').length : 1;
      return [{ nombre: cabecera.nombre, linea }];
    });
  } catch (e) {
    if (e instanceof ErrorLectura) return [];
    throw e;
  }
}

/** Los objetos y las tablas que necesita uno, y los triggers que saltarán con él. */
export function necesarios(
  motor: Motor,
  c: ContenidoDiagrama,
  o: Objeto,
  /** Lo que se ejecuta para probarlo, que puede nombrar otras tablas y otros objetos. */
  llamada = o.prueba?.llamada ?? '',
): { tablas: Tabla[]; objetos: Objeto[]; dinamico: boolean } {
  const objetos = c.objetos ?? [];
  const porNombre = Map.groupBy(objetos, (x) => x.nombre.toLowerCase());
  const analisis = new Map(objetos.map((x) => [x, analizar(motor, c, x)]));
  const deTabla = Map.groupBy(
    objetos.filter((x) => x.clase === 'trigger'),
    // El primero que nombra un trigger es la tabla que vigila.
    (x) => analisis.get(x)?.usos.find((u) => u.seguro && !u.campo)?.tabla,
  );
  const tablas = new Set<string>();
  const elegidos = new Set<Objeto>();
  let dinamico = false;
  const agregarTabla = (id: string) => {
    if (tablas.has(id)) return;
    tablas.add(id);
    // MongoDB no comprueba que exista el documento al que apunta una referencia.
    if (motor !== 'mongodb') {
      for (const r of c.relaciones) if (r.origen === id) agregarTabla(r.destino);
    }
    for (const x of deTabla.get(id) ?? []) agregar(x);
  };
  const agregar = (x: Objeto) => {
    if (elegidos.has(x)) return;
    elegidos.add(x);
    const suyo = analisis.get(x);
    if (suyo?.dinamico) dinamico = true;
    for (const u of suyo?.usos ?? []) agregarTabla(u.tabla);
    if (x.armado) return;
    const texto = motor === 'mongodb' ? x.sql.replace(/["']/g, ' ') : x.sql;
    for (const n of nombresEn(texto)) porNombre.get(n)?.forEach(agregar);
    // El cuerpo de una función de PostgreSQL puede ir entre comillas simples.
    if (motor === 'postgresql') {
      for (const n of nombresEn(texto.replaceAll("'", ' '))) porNombre.get(n)?.forEach(agregar);
    }
  };
  agregar(o);
  if (llamada && motor !== 'mongodb') {
    const nombrados = nombresEn(llamada);
    for (const t of c.tablas) if (nombrados.has(t.nombre.toLowerCase())) agregarTabla(t.id);
    for (const n of nombrados) porNombre.get(n)?.forEach(agregar);
  }
  // Si arma consultas al ejecutarse, puede usar cualquiera.
  if (dinamico) for (const t of c.tablas) agregarTabla(t.id);
  return {
    tablas: porForaneas(
      c,
      c.tablas.filter((t) => tablas.has(t.id)),
    ),
    objetos: ordenarObjetos(motor, c).filter((x) => elegidos.has(x)),
    dinamico,
  };
}

/** Solo con esas tablas, y sin lo que no se prueba. */
export function soloCon(c: ContenidoDiagrama, tablas: Tabla[]): ContenidoDiagrama {
  const ids = new Set(tablas.map((t) => t.id));
  const { base: _, objetos: __, ...resto } = c;
  return {
    ...resto,
    tablas,
    relaciones: c.relaciones.filter((r) => ids.has(r.origen) && ids.has(r.destino)),
  };
}

export function planear(
  motor: MotorSql,
  diagrama: ContenidoDiagrama,
  o: Objeto,
  prueba: Prueba | undefined = o.prueba,
): PlanPrueba {
  const dobles = doblesDe(diagrama);
  const c = dobles.poner(diagrama);
  const { tablas, objetos } = necesarios(motor, c, o, prueba?.llamada);
  const nombrar = NOMBRAR[motor];
  const solo = soloCon(c, tablas);
  const extensiones = motor === 'postgresql' ? extensionesDe(solo) : [];
  const { filas, avisos } = filasDe(motor, c, tablas, prueba);
  if (dobles.nombres.length) {
    avisos.push(
      tr('La base de prueba no tiene {tipos}: en su lugar se usó un texto.', {
        tipos: resumir(dobles.nombres),
      }),
    );
  }
  return {
    motor,
    ...(extensiones.length && { extensiones }),
    objeto: o.id,
    tablas: tablas.map((t) => {
      const clave = t.campos.filter((x) => x.pk).map((x) => x.nombre);
      const orden = clave.length ? ` ORDER BY ${clave.map(nombrar).join(', ')}` : '';
      return { nombre: t.nombre, sql: `SELECT * FROM ${nombrar(t.nombre)}${orden}`, clave };
    }),
    estructura: partir(motor, generarScript(motor, solo)).map((x) => x.sql),
    filas,
    avisos,
    objetos: objetosDe(motor, c, objetos),
    llamada: partirLlamada(motor, prueba?.llamada || llamadaInicial(motor, c, o)),
  };
}

/** Los INSERT de las filas de ejemplo, y las que ya se sabe que no se pueden escribir. */
export function filasDe(
  motor: MotorSql,
  c: ContenidoDiagrama,
  tablas: Tabla[],
  prueba?: Prueba,
): Pick<PlanPrueba, 'filas' | 'avisos'> {
  const ejemplos = new Ejemplos(motor, c, prueba);
  const avisos: string[] = [];
  const filas = tablas.flatMap((t) =>
    ejemplos.filas(t).flatMap((fila, i) => {
      const leida = insertar(motor, t, fila);
      if ('sql' in leida) return [{ tabla: t.nombre, numero: i + 1, sql: leida.sql }];
      for (const { campo, mensaje } of leida.errores) {
        avisos.push(
          tr('La fila {n} de {tabla} no se puso: {campo} {mensaje}.', {
            n: i + 1,
            tabla: t.nombre,
            campo,
            mensaje,
          }),
        );
      }
      return [];
    }),
  );
  return { filas, avisos };
}

/** Lo que crea cada vista, función, procedimiento o trigger, en el orden en que hay que crearlos. */
export const objetosDe = (
  motor: MotorSql,
  c: ContenidoDiagrama,
  objetos: Objeto[],
): PlanPrueba['objetos'] =>
  objetos.flatMap((x) => {
    const escrito = sqlDe(motor, c, x, true);
    if (!escrito) return [];
    // En Oracle, el punto y coma final de una rutina es parte de ella.
    const sql = motor === 'oracle' && x.clase !== 'vista' ? `${escrito};` : escrito;
    const antes = x.armado ? '' : (/^\s*/.exec(x.sql)?.[0] ?? '');
    return [
      {
        id: x.id,
        nombre: x.nombre,
        sql,
        linea: antes.split('\n').length,
        rutinas: rutinasDe(motor, sql),
      },
    ];
  });
