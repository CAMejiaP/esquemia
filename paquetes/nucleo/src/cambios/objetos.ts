import type { ContenidoDiagrama, Objeto } from '../diagrama.ts';
import { tr } from '../idioma.ts';
import { ErrorLectura, type Pieza } from '../importar/lexico.ts';
import { escribirTexto } from '../mongo.ts';
import type { Motor } from '../motor.ts';
import {
  cabeceraDe,
  cerrar,
  nombresEn,
  ordenarObjetos,
  partesDe,
  sqlDe,
  vistaMongo,
} from '../objetos.ts';
import { NOMBRAR } from '../renombrar.ts';
import type { MotorSql } from '../tipos.ts';
import { conNombresDeAhora } from '../uso.ts';
import type { Comparacion } from './comparar.ts';

/**
 * Las vistas, funciones, procedimientos y triggers en un script de cambios. Se crean al final,
 * cuando las tablas ya están como dice el diagrama. Los que no dejarían cambiar una tabla se quitan
 * al principio y vuelven al final.
 */

export interface CambiosObjetos {
  quitar: string[];
  poner: string[];
  /** Los que solo están en la base: los borra la persona. */
  borrar: string[];
  avisos: string[];
}

const PALABRAS = {
  vista: 'VIEW',
  funcion: 'FUNCTION',
  procedimiento: 'PROCEDURE',
  trigger: 'TRIGGER',
} as const;

const palabra = (p: Pieza | undefined) => (p?.clase === 'palabra' ? p.valor.toUpperCase() : '');

function piezasDe(motor: MotorSql, sql: string): Pieza[][] {
  try {
    return partesDe(motor, sql);
  } catch (e) {
    if (e instanceof ErrorLectura) return [];
    throw e;
  }
}

/** La tabla de un trigger, y cómo está escrita. */
function tablaDe(
  motor: MotorSql,
  sql: string,
): { nombre: string; escrita: string; desde: number; hasta: number } | null {
  const piezas = piezasDe(motor, sql).find((p) => cabeceraDe(p)?.clase === 'trigger');
  const on = piezas?.findIndex((p) => palabra(p) === 'ON') ?? -1;
  if (!piezas || on < 0) return null;
  let i = on + 1;
  while (piezas[i + 1]?.valor === '.') i += 2;
  const [desde, hasta] = [piezas[on + 1], piezas[i]];
  return desde && hasta
    ? {
        nombre: hasta.valor,
        escrita: sql.slice(desde.desde, hasta.hasta),
        desde: desde.desde,
        hasta: hasta.hasta,
      }
    : null;
}

/** Los parámetros de una función de PostgreSQL como los pide DROP: sin sus valores por defecto. */
export function parametrosPostgres(sql: string): string {
  const piezas = piezasDe('postgresql', sql).find((p) => {
    const clase = cabeceraDe(p)?.clase;
    return clase === 'funcion' || clase === 'procedimiento';
  });
  const abre = piezas?.findIndex((p) => p.valor === '(') ?? -1;
  if (!piezas || abre < 0) return '()';
  const partes: Pieza[][] = [[]];
  let nivel = 0;
  for (const p of piezas.slice(abre)) {
    if (p.clase === 'signo' && /^[([]$/.test(p.valor)) nivel++;
    if (p.clase === 'signo' && /^[)\]]$/.test(p.valor)) nivel--;
    if (!nivel) break;
    if (p.valor === ',' && nivel === 1) partes.push([]);
    else partes.at(-1)?.push(p);
  }
  const lista = partes.map((suyas, i) => {
    const propias = i ? suyas : suyas.slice(1);
    const fin = propias.findIndex((p) => palabra(p) === 'DEFAULT' || p.valor === '=');
    const quedan = fin < 0 ? propias : propias.slice(0, fin);
    const [primera] = quedan;
    return primera ? sql.slice(primera.desde, quedan.at(-1)?.hasta) : '';
  });
  return `(${lista.filter(Boolean).join(', ')})`;
}

/** Lo que devuelve una función: si cambia, CREATE OR REPLACE falla. */
function devuelve(sql: string): string {
  const [, x = ''] =
    /\bRETURNS\s+([\s\S]*?)(?:\bLANGUAGE\b|\bAS\b|\$|\bIMMUTABLE\b|\bSTABLE\b)/i.exec(sql) ?? [];
  return x.toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Si una función de PostgreSQL se puede reemplazar por otra sin quitarla. */
function mismaFirma(viejo: string, nuevo: string): boolean {
  const firma = (x: string) => parametrosPostgres(x).toLowerCase().replace(/\s+/g, ' ');
  return firma(viejo) === firma(nuevo) && devuelve(viejo) === devuelve(nuevo);
}

/** `CREATE FUNCTION` pasa a `CREATE OR REPLACE FUNCTION`, si no lo decía. */
function conReemplazo(motor: MotorSql, sql: string, como: string, soloRutinas = false): string {
  let texto = sql;
  for (const piezas of piezasDe(motor, sql).toReversed()) {
    const clase = cabeceraDe(piezas)?.clase;
    if (!clase || (soloRutinas && (clase === 'vista' || clase === 'trigger'))) continue;
    const [crear, sigue] = piezas;
    if (!crear || palabra(sigue) === 'OR') continue;
    texto = `${texto.slice(0, crear.hasta)} ${como}${texto.slice(crear.hasta)}`;
  }
  return texto;
}

const esMaterializada = (sql: string) => /^\s*CREATE\s+(OR\s+REPLACE\s+)?MATERIALIZED\b/i.test(sql);
const atadaAlEsquema = (sql: string) => /\bWITH\b[^;]*\bSCHEMABINDING\b/i.test(sql);

/** Cómo se quita de la base un objeto. */
function soltar(motor: MotorSql, sql: string, o: Objeto): string[] {
  const nombre = NOMBRAR[motor](o.nombre);
  const clase = `${esMaterializada(sql) ? 'MATERIALIZED ' : ''}${PALABRAS[o.clase]}`;
  if (motor === 'postgresql') {
    if (o.clase === 'funcion' || o.clase === 'procedimiento') {
      return [`DROP ${clase} ${nombre}${parametrosPostgres(sql)};`];
    }
    if (o.clase === 'trigger') {
      const suya = piezasDe(motor, sql)
        .map(cabeceraDe)
        .find((x) => x?.clase === 'funcion');
      return [
        `DROP TRIGGER ${nombre} ON ${tablaDe(motor, sql)?.escrita ?? '?'};`,
        // La función que venía con él.
        ...(suya ? [`DROP FUNCTION ${NOMBRAR[motor](suya.nombre)}();`] : []),
      ];
    }
  }
  return [`DROP ${clase} ${nombre};`];
}

const listar = (objetos: Objeto[]) => [...new Set(objetos.map((o) => o.nombre))].join(', ');

/** Si los dos no caben a la vez en la base, porque se llaman igual. */
function ocupa(
  motor: Motor,
  [enBase, o]: [ContenidoDiagrama, Objeto],
  [enDiagrama, x]: [ContenidoDiagrama, Objeto],
): boolean {
  if (o.clase !== x.clase || o.nombre.toLowerCase() !== x.nombre.toLowerCase()) return false;
  if (motor !== 'postgresql' || o.clase === 'vista') return true;
  // En PostgreSQL, dos tablas pueden tener cada una un trigger con el mismo nombre, y dos
  // funciones, si reciben cosas distintas.
  const cual = (c: ContenidoDiagrama, y: Objeto) => {
    const sql = sqlDe(motor, c, y);
    const suyo = o.clase === 'trigger' ? tablaDe(motor, sql)?.nombre : parametrosPostgres(sql);
    return (suyo ?? '').toLowerCase();
  };
  return cual(enBase, o) === cual(enDiagrama, x);
}

/** Uno que se borró del diagrama y se volvió a dibujar con el mismo nombre es uno que cambió. */
function emparejados(cmp: Comparacion): Comparacion {
  const { motor, foto, despues, objetos } = cmp;
  if (!objetos.sobran.length || !objetos.nuevos.length) return cmp;
  const sobran = new Set(objetos.sobran);
  const nuevos: Objeto[] = [];
  const cambian = [...objetos.cambian];
  for (const o of objetos.nuevos) {
    const antes = [...sobran].find((x) => ocupa(motor, [foto.contenido, x], [despues, o]));
    if (antes) {
      sobran.delete(antes);
      cambian.push({ antes, despues: o });
    } else nuevos.push(o);
  }
  return { ...cmp, objetos: { ...objetos, nuevos, cambian, sobran: [...sobran] } };
}

export function cambiosObjetos(leida: Comparacion): CambiosObjetos {
  const cmp = emparejados(leida);
  const { motor, foto, despues, objetos } = cmp;
  const { nuevos, sobran, cambian, iguales, ilegibles } = objetos;
  const avisos: string[] = [];
  if (ilegibles.length) {
    avisos.push(
      tr(
        'Ya están en la base, pero la lectura no pudo ver cómo están hechos, y el script no los toca: {nombres}.',
        { nombres: listar(ilegibles) },
      ),
    );
  }
  const antes = foto.contenido;
  if (motor === 'mongodb') {
    const quitarVista = (o: Objeto) => `db.getCollection(${escribirTexto(o.nombre)}).drop();`;
    const van = [...nuevos, ...cambian.map((x) => x.despues)];
    return {
      quitar: cambian.map((x) => quitarVista(x.antes)),
      poner: enOrden(motor, despues, van).flatMap((o) => vistaMongo(despues, o) || []),
      borrar: sobran.map(quitarVista),
      avisos,
    };
  }

  const textoAntes = new Map((antes.objetos ?? []).map((o) => [o.id, sqlDe(motor, antes, o)]));
  const sqlAntes = (o: Objeto) => textoAntes.get(o.id) ?? '';
  const vuelven = conLosQueCaen(motor, cmp, sqlAntes, estorban(motor, cmp, sqlAntes));
  const cambiados = new Set(cambian.map((x) => x.antes.id));
  const alFinal = new Map<string, Objeto>(
    [...cambian, ...iguales].map((x) => [x.antes.id, x.despues]),
  );

  const conSuNombre = [...nuevos, ...alFinal.values()];
  const sobrantes = new Set(sobran.map((o) => o.id));
  /** Ya no está en el diagrama, y otro se queda con su nombre: hay que quitarlo antes. */
  const reemplazado = (o: Objeto) =>
    sobrantes.has(o.id) && conSuNombre.some((x) => ocupa(motor, [antes, o], [despues, x]));

  // Los que se quitan primero: los que usan a otros.
  const seQuita = (o: Objeto): boolean => {
    if (vuelven.has(o.id) || reemplazado(o)) return true;
    if (!cambiados.has(o.id)) return false;
    const nuevo = alFinal.get(o.id);
    const [viejo, sql] = [sqlAntes(o), nuevo ? sqlDe(motor, despues, nuevo) : ''];
    if (nuevo && nuevo.nombre.toLowerCase() !== o.nombre.toLowerCase()) return true;
    if (motor === 'sqlserver') return false;
    if (motor === 'oracle') return esMaterializada(viejo) || esMaterializada(sql);
    if (motor === 'postgresql' && (o.clase === 'funcion' || o.clase === 'procedimiento')) {
      return !mismaFirma(viejo, sql);
    }
    return true;
  };
  const quitados = enOrden(motor, antes, (antes.objetos ?? []).filter(seQuita)).reverse();
  // La función que venía con un trigger se queda: al volver se reemplaza.
  const quitar = quitados.flatMap((o) => soltar(motor, sqlAntes(o), o).slice(0, 1));

  const vistas = new Map(
    cambian
      .filter((x) => x.antes.clase === 'vista' && x.antes.nombre !== x.despues.nombre)
      .map((x) => [x.antes.nombre.toLowerCase(), x.despues.nombre]),
  );
  /** Un trigger de una vista que cambia de nombre va en la nueva. */
  const conSuVista = (o: Objeto): Objeto => {
    const de = o.clase === 'trigger' && !o.armado ? tablaDe(motor, o.sql) : null;
    const nueva = de && vistas.get(de.nombre.toLowerCase());
    if (!de || !nueva) return o;
    const sql = `${o.sql.slice(0, de.desde)}${NOMBRAR[motor](nueva)}${o.sql.slice(de.hasta)}`;
    return { ...o, sql };
  };

  // Los que no cambian vuelven como estaban, con los nombres nuevos de sus tablas y campos.
  const comoEstaban = [
    ...iguales.filter((x) => vuelven.has(x.antes.id)).map((x) => x.despues),
    // Si otro se queda con su nombre, no puede volver.
    ...sobran.filter((o) => vuelven.has(o.id) && !reemplazado(o)).map(conSuVista),
  ];
  const nombres = new Map(
    cmp.comunes.flatMap((t) =>
      [t, ...t.campos].filter((x) => x.nombre).map((x) => [x.antes.id, x.despues.nombre] as const),
    ),
  );
  const nuevosIds = new Set(nuevos.map((o) => o.id));
  const mezcla: ContenidoDiagrama = {
    ...despues,
    objetos: [
      ...nuevos,
      ...cambian.map((x) => x.despues),
      ...comoEstaban.map((o) =>
        nombres.size && !o.armado ? conNombresDeAhora(motor, antes, o, nombres) : o,
      ),
    ],
  };
  const poner = ordenarObjetos(motor, mezcla).flatMap((o) => {
    const sql = sqlDe(motor, despues, o);
    if (!sql) return [];
    if (motor === 'postgresql') {
      return cerrar(
        motor,
        o,
        nuevosIds.has(o.id) ? sql : conReemplazo(motor, sql, 'OR REPLACE', true),
      );
    }
    if (motor === 'sqlserver') {
      return cerrar(motor, o, nuevosIds.has(o.id) ? sql : conReemplazo(motor, sql, 'OR ALTER'));
    }
    if (motor === 'oracle' && !esMaterializada(sql)) {
      return cerrar(motor, o, conReemplazo(motor, sql, 'OR REPLACE'));
    }
    return cerrar(motor, o, sql);
  });

  const pierden = quitados.filter(
    (o) =>
      o.clase !== 'trigger' && !(motor === 'mysql' || motor === 'mariadb' || motor === 'sqlite'),
  );
  if (pierden.length) {
    avisos.push(
      tr(
        'El script quita y vuelve a crear {nombres}: después hay que darles otra vez sus permisos, y sus índices si tenían.',
        { nombres: listar(pierden) },
      ),
    );
  }
  return {
    quitar,
    poner,
    borrar: enOrden(
      motor,
      antes,
      sobran.filter((o) => !reemplazado(o)),
    )
      .reverse()
      // Para entonces su tabla ya se llama de otra forma.
      .flatMap((o) =>
        soltar(motor, sqlDe(motor, antes, conNombresDeAhora(motor, antes, o, nombres)), o),
      ),
    avisos,
  };
}

/** Solo estos objetos, cada uno después de los que usa. */
function enOrden(motor: Motor, c: ContenidoDiagrama, cuales: Objeto[]): Objeto[] {
  const ids = new Set(cuales.map((o) => o.id));
  return ordenarObjetos(motor, c).filter((o) => ids.has(o.id));
}

/** Los objetos de la base que no dejan cambiar una tabla, o que se van con ella. */
function estorban(
  motor: MotorSql,
  cmp: Comparacion,
  sqlDeBase: (o: Objeto) => string,
): Set<string> {
  const objetos = cmp.foto.contenido.objetos ?? [];
  const vuelven = new Set<string>();
  const nombre = (x: string) => x.toLowerCase();
  const tablas = (con: (t: (typeof cmp.cambiadas)[number]) => boolean) =>
    new Set(cmp.cambiadas.filter(con).map((t) => nombre(t.antes.nombre)));
  if (motor === 'sqlite') {
    // Para casi cualquier cambio hay que crear la tabla otra vez, y sus triggers se irían con ella.
    const suyas = tablas(() => true);
    for (const o of objetos) {
      if (o.clase === 'trigger' && suyas.has(nombre(tablaDe(motor, sqlDeBase(o))?.nombre ?? ''))) {
        vuelven.add(o.id);
      }
    }
    return vuelven;
  }
  if (motor !== 'postgresql' && motor !== 'sqlserver') return vuelven;
  const dePostgres = motor === 'postgresql';
  const tocadas = dePostgres
    ? // PostgreSQL no cambia el tipo de un campo que usa una vista o un trigger.
      tablas((t) => t.campos.some((c) => c.tipo))
    : tablas(() => true);
  const estorba = (o: Objeto) =>
    dePostgres
      ? o.clase === 'vista' || o.clase === 'trigger' || /\bBEGIN\s+ATOMIC\b/i.test(sqlDeBase(o))
      : atadaAlEsquema(sqlDeBase(o));
  const candidatos = objetos.filter(estorba).map((o) => ({ o, usa: nombresEn(sqlDeBase(o)) }));
  // Una vista que usa la tabla, pero no el campo que cambia, no estorba.
  const campos = new Set(
    cmp.cambiadas.flatMap((t) => t.campos.filter((c) => c.tipo).map((c) => nombre(c.antes.nombre))),
  );
  const caidos = new Set(dePostgres ? [] : tocadas);
  if (dePostgres) {
    for (const { o, usa } of candidatos) {
      const deTabla = [...tocadas].some((x) => usa.has(x));
      const deCampo = [...campos].some((x) => usa.has(x)) || /\*/.test(sqlDeBase(o));
      if (!deTabla || !deCampo) continue;
      vuelven.add(o.id);
      if (o.clase !== 'trigger') caidos.add(nombre(o.nombre));
    }
  }
  // Lo que cambia se lleva a las que lo usan: en PostgreSQL si hay que quitarlo antes, y en SQL
  // Server siempre, porque están atadas.
  for (const { antes, despues } of cmp.objetos.cambian) {
    if (antes.clase === 'trigger') continue;
    const sigue =
      dePostgres &&
      antes.clase !== 'vista' &&
      nombre(antes.nombre) === nombre(despues.nombre) &&
      mismaFirma(sqlDeBase(antes), sqlDe(motor, cmp.despues, despues));
    if (!sigue) caidos.add(nombre(antes.nombre));
  }
  for (let sigue = true; sigue; ) {
    sigue = false;
    for (const { o, usa } of candidatos) {
      if (vuelven.has(o.id) || ![...usa].some((x) => caidos.has(x) && x !== nombre(o.nombre)))
        continue;
      vuelven.add(o.id);
      if (o.clase !== 'trigger') caidos.add(nombre(o.nombre));
      sigue = true;
    }
  }
  return vuelven;
}

/**
 * Una vista que se quita se lleva sus triggers, y en Oracle también al reemplazarla. SQLite, además,
 * no cambia ninguna tabla mientras algo use una vista que no está.
 */
function conLosQueCaen(
  motor: MotorSql,
  cmp: Comparacion,
  sqlDeBase: (o: Objeto) => string,
  vuelven: Set<string>,
): Set<string> {
  if (motor !== 'sqlite' && motor !== 'oracle' && motor !== 'sqlserver') return vuelven;
  const nombre = (x: string) => x.toLowerCase();
  const objetos = cmp.foto.contenido.objetos ?? [];
  const caidas = new Set([
    ...objetos.filter((o) => o.clase === 'vista' && vuelven.has(o.id)).map((o) => nombre(o.nombre)),
    ...cmp.objetos.cambian
      .filter(
        ({ antes, despues }) =>
          antes.clase === 'vista' &&
          // SQL Server la cambia en su sitio si se llama igual.
          (motor !== 'sqlserver' || nombre(antes.nombre) !== nombre(despues.nombre)),
      )
      .map((x) => nombre(x.antes.nombre)),
  ]);
  if (!caidas.size) return vuelven;
  const todos = new Set(vuelven);
  const estricto = motor === 'sqlite' && cmp.cambiadas.length > 0;
  const suyos = objetos.map((o) => {
    const sql = sqlDeBase(o);
    const de = o.clase === 'trigger' ? nombre(tablaDe(motor, sql)?.nombre ?? '') : '';
    return { o, usa: estricto ? nombresEn(sql) : new Set([de]) };
  });
  // La lista de vistas crece mientras se recorre: así entran las que usan a otra que también cae.
  for (const caida of caidas) {
    for (const { o, usa } of suyos) {
      if (!usa.has(caida) || nombre(o.nombre) === caida) continue;
      todos.add(o.id);
      if (o.clase === 'vista') caidas.add(nombre(o.nombre));
    }
  }
  return todos;
}
