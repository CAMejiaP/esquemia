import type { Campo, ContenidoDiagrama, Objeto, Tabla } from './diagrama.ts';
import { ErrorLectura, type Pieza, sentencias } from './importar/lexico.ts';
import { LEXICOS } from './importar/lexicos.ts';
import type { Motor } from './motor.ts';
import { NOMBRAR } from './renombrar.ts';
import type { MotorSql } from './tipos.ts';

/**
 * Qué tablas y campos usa cada vista, función, procedimiento y trigger. Se lee el texto, no la base:
 * lo que arma su SQL al ejecutarse no se puede saber, y así se dice.
 */

export interface Uso {
  /** El id de la tabla. */
  tabla: string;
  /** El id del campo, si nombra uno. */
  campo?: string;
  linea: number;
  /** Dónde está escrito el nombre. */
  desde: number;
  hasta: number;
  /** Falso si el nombre también puede ser de otra tabla, de un parámetro o de una variable. */
  seguro: boolean;
}

/** Un nombre que dice de qué tabla es, y que ya no está ahí. */
export interface Roto {
  tabla: string;
  campo: string;
  linea: number;
  desde: number;
  hasta: number;
}

export interface Analisis {
  usos: Uso[];
  rotos: Roto[];
  /** Tablas que no están en el diagrama. */
  ajenas: { nombre: string; linea: number; desde: number; hasta: number }[];
  /** La línea donde arma SQL al ejecutarse. */
  dinamico: number | null;
}

const NADA: Analisis = { usos: [], rotos: [], ajenas: [], dinamico: null };

/** Lo que puede seguir a una tabla sin ser su alias. */
export const NO_ALIAS = new Set(
  'on where set values select inner left right full cross join natural group order having limit union except intersect minus using for when as begin end then if fetch offset with default returning output into from is and or not loop do after before instead referencing old new row each statement execute window qualify straight_join force use ignore partition apply outer pivot tablesample update delete insert merge matched in like between exists case else declare return returns'.split(
    ' ',
  ),
);
/** Después de estas viene una tabla. */
const ANTES_DE_TABLA = new Set([
  'from',
  'join',
  'into',
  'update',
  'table',
  'on',
  'using',
  'references',
  'truncate',
  'of',
]);
const FILAS = new Set(['new', 'old', 'inserted', 'deleted', 'excluded']);

const palabra = (p: Pieza | undefined) => (p?.clase === 'palabra' ? p.valor.toLowerCase() : '');
const signo = (p: Pieza | undefined, x: string) => p?.clase === 'signo' && p.valor === x;
const esNombre = (p: Pieza | undefined) => p?.clase === 'palabra' || p?.clase === 'nombre';

/** Todas las piezas de un texto. El cuerpo de una función de PostgreSQL va dentro de un texto. */
function piezasDe(motor: MotorSql, sql: string, desde = 0): Pieza[] {
  let piezas: Pieza[];
  try {
    piezas = [...sentencias(sql, LEXICOS[motor], () => true)].flat();
  } catch (e) {
    if (e instanceof ErrorLectura) return [];
    throw e;
  }
  return piezas.flatMap((p, i) => {
    const dolares =
      motor === 'postgresql' && p.clase === 'texto' && /^\$\w*\$/.exec(sql.slice(p.desde, p.hasta));
    const suya = { ...p, desde: p.desde + desde, hasta: p.hasta + desde };
    if (motor === 'postgresql' && sql[p.desde] === "'" && palabra(piezas[i - 1]) === 'as') {
      // `AS '…'` también es un cuerpo: cada comilla doblada se lee como una, sin mover lo demás.
      const dentro = sql.slice(p.desde + 1, p.hasta - 1).replaceAll("''", "' ");
      return [suya, ...piezasDe(motor, dentro, p.desde + 1 + desde)];
    }
    if (!dolares) return [suya];
    const inicio = p.desde + dolares[0].length;
    const dentro = sql.slice(inicio, p.hasta - dolares[0].length);
    return [suya, ...piezasDe(motor, dentro, inicio + desde)];
  });
}

const buscarCampo = (t: Tabla | undefined, clave: (x: string) => string, nombre: string) =>
  t?.campos.find((c) => clave(c.nombre) === clave(nombre));

/** Lo ya leído de cada objeto: al revisar un diagrama se vuelve a pedir con cada cambio. */
const LEIDOS = new WeakMap<Objeto, { motor: MotorSql; piezas: Pieza[] }>();

function leer(motor: MotorSql, o: Objeto): Pieza[] {
  const leido = LEIDOS.get(o);
  if (leido?.motor === motor) return leido.piezas;
  const piezas = piezasDe(motor, o.sql);
  LEIDOS.set(o, { motor, piezas });
  return piezas;
}

/** Dice en qué línea cae cada posición, sin volver a contar desde el principio cada vez. */
function contarLineas(sql: string): (i: number) => number {
  const saltos: number[] = [];
  for (let i = sql.indexOf('\n'); i >= 0; i = sql.indexOf('\n', i + 1)) saltos.push(i);
  return (i) => {
    let [desde, hasta] = [0, saltos.length];
    while (desde < hasta) {
      const medio = (desde + hasta) >> 1;
      if ((saltos[medio] as number) < i) desde = medio + 1;
      else hasta = medio;
    }
    return desde + 1;
  };
}

function enSql(motor: MotorSql, c: ContenidoDiagrama, o: Objeto): Analisis {
  const { sql } = o;
  const piezas = leer(motor, o);
  // PostgreSQL y Oracle distinguen lo que va entre comillas; para avisar basta con que se parezcan.
  const clave = (x: string) => x.toLowerCase();
  const tablas = new Map(c.tablas.map((t) => [clave(t.nombre), t]));
  const campos = Map.groupBy(
    c.tablas.flatMap((t) => t.campos.map((x) => ({ t, x }))),
    ({ x }) => clave(x.nombre),
  );
  const lineaEn = contarLineas(sql);
  const lineaDe = (p: Pieza) => lineaEn(p.desde);

  const usos: Uso[] = [];
  const rotos: Roto[] = [];
  const usadas = new Set<Tabla>();
  const alias = new Map<string, Set<Tabla | null>>();
  const llamar = (x: string, t: Tabla | null) =>
    alias.set(clave(x), (alias.get(clave(x)) ?? new Set()).add(t));
  const declarados = new Set<string>();
  const deTabla = new Set<Pieza>();
  const sinDibujar: number[] = [];
  const ajenas = () => {
    const suyos = new Set((c.objetos ?? []).map((x) => clave(x.nombre)));
    const creadas = creadasEn(piezas, clave);
    const consulta = deConsulta(piezas);
    return sinDibujar.flatMap((i) => {
      const { valor: nombre, clase, desde, hasta } = piezas[i] as Pieza;
      const conocida =
        suyos.has(clave(nombre)) ||
        declarados.has(clave(nombre)) ||
        FILAS.has(clave(nombre)) ||
        (clase === 'palabra' && NO_ALIAS.has(clave(nombre))) ||
        /^(dual|lateral|only|unnest|rows|json_table|[#@].*|(pg|sqlite)_.*)$/i.test(nombre) ||
        signo(piezas[i + 1], '(') ||
        // `EXTRACT(year FROM fecha)` y `FETCH NEXT FROM cursor` no leen de una tabla.
        !consulta[i] ||
        // Una consulta con nombre, o una tabla que crea él mismo.
        creadas.has(clave(nombre));
      return conocida ? [] : [{ nombre, linea: lineaEn(desde), desde, hasta }];
    });
  };
  let delTrigger: Tabla | undefined;
  let dinamico: number | null = null;

  const anterior = (i: number) => palabra(piezas[i - 1]);
  piezas.forEach((p, i) => {
    const suya = palabra(p);
    const sigue = piezas[i + 1];
    // EXECUTE FUNCTION es de los triggers de PostgreSQL, y EXEC con un nombre llama a un procedimiento.
    if (
      dinamico === null &&
      ((suya === 'execute' &&
        /^(postgresql|oracle)$/.test(motor) &&
        !/^(function|procedure|on)$/.test(palabra(sigue))) ||
        (/^(exec|execute)$/.test(suya) && motor === 'sqlserver' && signo(sigue, '(')) ||
        suya === 'sp_executesql' ||
        suya === 'dbms_sql' ||
        (suya === 'prepare' && /^(mysql|mariadb)$/.test(motor)))
    ) {
      dinamico = lineaDe(p);
    }
    if (suya === 'declare' && esNombre(sigue)) declarados.add(clave(sigue?.valor ?? ''));
    // El nombre de una tabla es el último de `base.esquema.tabla`.
    if (!esNombre(p) || signo(sigue, '.')) return;
    // En una lista de tablas separadas por comas, el alias de la anterior ya se leyó.
    const t = tablas.get(clave(p.valor));
    let j = i;
    while (signo(piezas[j - 1], '.') && esNombre(piezas[j - 2])) j -= 2;
    const antes = anterior(j);
    const enLista = signo(piezas[j - 1], ',') && deLista(piezas, j - 1, deTabla);
    // `INSERT t` y `DELETE t`, sin INTO ni FROM.
    const directa = t && /^(only|insert|delete)$/.test(antes);
    if (!(ANTES_DE_TABLA.has(antes) || enLista || directa)) return;
    // `ON` también une tablas, y ahí no viene una.
    if (antes === 'on' && !t) return;
    if (antes === 'of' && !t) return;
    deTabla.add(p);
    if (!t && j === i && (antes === 'from' || antes === 'join' || enLista)) sinDibujar.push(i);
    if (t) {
      usadas.add(t);
      usos.push({ tabla: t.id, linea: lineaDe(p), desde: p.desde, hasta: p.hasta, seguro: true });
      if (antes === 'on' && !delTrigger && esTrigger(piezas, i)) delTrigger = t;
      llamar(t.nombre, t);
    }
    const posible = palabra(sigue) === 'as' ? piezas[i + 2] : sigue;
    if (esNombre(posible) && !NO_ALIAS.has(palabra(posible))) {
      llamar(posible?.valor ?? '', t ?? null);
      deTabla.add(posible as Pieza);
    }
  });
  if (delTrigger) for (const x of FILAS) llamar(x, delTrigger);
  for (const x of parametros(piezas)) declarados.add(clave(x));

  piezas.forEach((p, i) => {
    if (!esNombre(p) || deTabla.has(p)) return;
    const uso = { linea: lineaDe(p), desde: p.desde, hasta: p.hasta };
    if (signo(piezas[i + 1], '.')) {
      // El nombre de la tabla delante de un campo.
      const t = tablas.get(clave(p.valor));
      const suyas = alias.get(clave(p.valor));
      if (t && suyas?.has(t) && !signo(piezas[i - 1], '.')) {
        usos.push({ tabla: t.id, ...uso, seguro: suyas.size === 1 });
      }
      return;
    }
    if (signo(piezas[i - 1], '.')) {
      const de = alias.get(clave(piezas[i - 2]?.valor ?? ''));
      const [t] = de ?? [];
      if (de?.size !== 1 || !t) return;
      const campo = buscarCampo(t, clave, p.valor);
      if (campo) usos.push({ tabla: t.id, campo: campo.id, ...uso, seguro: true });
      // `t.nextval` y las columnas que pone el motor no son del diagrama.
      else if (
        !signo(piezas[i + 1], '(') &&
        !/^(ctid|xmin|oid|rowid|rowscn|_rowid_|\$\w+)$/i.test(p.valor)
      ) {
        rotos.push({ tabla: t.nombre, campo: p.valor, ...uso });
      }
      return;
    }
    if (signo(piezas[i + 1], '(') && !esLista(piezas, i)) return;
    // Lo que sigue a AS es el nombre que recibe, y no un campo.
    if (anterior(i) === 'as' || signo(piezas[i - 1], '@') || p.valor.startsWith('@')) return;
    const posibles = (campos.get(clave(p.valor)) ?? []).filter(({ t }) => usadas.has(t));
    for (const { t, x } of posibles) {
      usos.push({
        tabla: t.id,
        campo: x.id,
        ...uso,
        seguro: posibles.length === 1 && !declarados.has(clave(p.valor)),
      });
    }
  });
  return { usos, rotos, ajenas: ajenas(), dinamico };
}

/** `INSERT INTO t (campo, …)`: un nombre seguido de paréntesis que no es una función. */
const esLista = (piezas: Pieza[], i: number) => palabra(piezas[i - 1]) === 'into';

/** Si la coma de `i` separa tablas de un FROM. */
function deLista(piezas: Pieza[], i: number, deTabla: Set<Pieza>): boolean {
  const antes = piezas[i - 1];
  return !!antes && deTabla.has(antes) && !signo(piezas[i + 2], '(');
}

/** Si este ON es el de `CREATE TRIGGER … ON tabla`. */
function esTrigger(piezas: Pieza[], i: number): boolean {
  for (let j = i; j >= 0 && i - j < 60; j--) {
    if (palabra(piezas[j]) === 'trigger') return true;
    if (/^(select|join|from)$/.test(palabra(piezas[j]))) return false;
  }
  return false;
}

/** Las piezas a las que les toca el FROM de un SELECT, un DELETE o un UPDATE. */
function deConsulta(piezas: Pieza[]): boolean[] {
  const niveles = [false];
  return piezas.map((p) => {
    const suya = niveles.at(-1) ?? false;
    const poner = (x: boolean) => {
      niveles[niveles.length - 1] = x;
    };
    if (signo(p, '(')) niveles.push(false);
    else if (signo(p, ')')) {
      if (niveles.length > 1) niveles.pop();
    } else if (/^(select|delete|update|insert|merge|perform)$/.test(palabra(p))) poner(true);
    else if (/^(fetch|execute)$/.test(palabra(p)) || signo(p, ';')) poner(false);
    return suya;
  });
}

/** Las consultas con nombre, los cursores y las tablas que crea el mismo texto. */
function creadasEn(piezas: Pieza[], clave: (x: string) => string): Set<string> {
  const cierre: number[] = [];
  let ultimo = piezas.length;
  for (let i = piezas.length - 1; i >= 0; i--) {
    if (signo(piezas[i], ')')) ultimo = i;
    cierre[i] = ultimo;
  }
  const creada = (i: number) => {
    // `WITH x (a, b) AS (…)`
    const j = signo(piezas[i + 1], '(') ? (cierre[i + 1] ?? i) + 1 : i + 1;
    const luego = piezas[j + 1];
    return (
      (palabra(piezas[j]) === 'as' &&
        (signo(luego, '(') || /^(not|materialized)$/.test(palabra(luego)))) ||
      /^(cursor|table)$/.test(palabra(piezas[i - 1])) ||
      (palabra(piezas[i - 1]) === 'exists' && palabra(piezas[i - 3]) === 'if')
    );
  };
  return new Set(piezas.flatMap((p, i) => (esNombre(p) && creada(i) ? [clave(p.valor)] : [])));
}

/** Los nombres de los parámetros: lo primero de cada parte del primer paréntesis. */
function parametros(piezas: Pieza[]): string[] {
  const cual = piezas.findIndex((p) => /^(function|proc|procedure)$/.test(palabra(p)));
  if (cual < 0) return [];
  const abre = piezas.findIndex((p, i) => i > cual && signo(p, '('));
  if (abre < 0 || abre - cual > 6) return [];
  const nombres: string[] = [];
  let nivel = 0;
  for (let i = abre; i < piezas.length; i++) {
    const p = piezas[i];
    if (signo(p, '(')) nivel++;
    if (signo(p, ')') && --nivel === 0) break;
    if (nivel !== 1 || !(signo(p, '(') || signo(p, ','))) continue;
    const primera = /^(in|out|inout|variadic)$/.test(palabra(piezas[i + 1])) ? i + 2 : i + 1;
    if (esNombre(piezas[primera])) nombres.push(piezas[primera]?.valor ?? '');
  }
  return nombres;
}

const DE_COLECCION = /(["']?\$?(?:from|coll|into)["']?\s*:\s*)(["'])([^"'\n]+)\2/g;

/** Los pasos de una vista de MongoDB: de qué colecciones lee, y qué campos nombra de la primera. */
function enMongo(c: ContenidoDiagrama, o: Objeto): Analisis {
  const usos: Uso[] = [];
  const lineaDe = contarLineas(o.sql);
  if (o.coleccion) usos.push({ tabla: o.coleccion, linea: 1, desde: 0, hasta: 0, seguro: true });
  for (const m of o.sql.matchAll(DE_COLECCION)) {
    const t = c.tablas.find((x) => x.nombre === m[3]);
    const desde = m.index + (m[1]?.length ?? 0) + 1;
    if (t) {
      usos.push({
        tabla: t.id,
        linea: lineaDe(desde),
        desde,
        hasta: desde + t.nombre.length,
        seguro: true,
      });
    }
  }
  const origen = c.tablas.find((t) => t.id === o.coleccion);
  const porNombre = new Map(
    (origen?.campos ?? []).filter((x) => !x.mongo?.padre).map((x) => [x.nombre, x]),
  );
  // `"$campo"`, `"$campo.otro"` y `campo: …`. Tras agrupar puede ser otra cosa: por eso no es seguro.
  for (const m of o.sql.matchAll(
    /["']\$([^$"'.\n]+)|[{,]\s*["']?([\p{L}_][\p{L}\p{N}_]*)["']?\s*:/gu,
  )) {
    const nombre = m[1] ?? m[2] ?? '';
    const campo = porNombre.get(nombre);
    if (!origen || !campo) continue;
    const desde = m.index + m[0].indexOf(nombre);
    usos.push({
      tabla: origen.id,
      campo: campo.id,
      linea: lineaDe(desde),
      desde,
      hasta: desde + nombre.length,
      seguro: false,
    });
  }
  return { ...NADA, usos };
}

/** Lo que usa un objeto. Una vista armada sigue sola a sus tablas. */
export function analizar(motor: Motor, c: ContenidoDiagrama, o: Objeto): Analisis {
  if (o.armado) {
    const uso = { linea: 1, desde: 0, hasta: 0, seguro: true };
    const uniones = new Set(o.armado.uniones.map((u) => u.id));
    const tablas = new Set([
      o.armado.tabla,
      ...c.relaciones.filter((r) => uniones.has(r.id)).flatMap((r) => [r.origen, r.destino]),
    ]);
    const suyos = new Set(o.armado.campos.map((x) => x.campo));
    return {
      ...NADA,
      usos: c.tablas
        .filter((t) => tablas.has(t.id))
        .flatMap((t) => [
          { tabla: t.id, ...uso },
          ...t.campos
            .filter((x) => suyos.has(x.id))
            .map((x) => ({ tabla: t.id, campo: x.id, ...uso })),
        ]),
    };
  }
  return motor === 'mongodb' ? enMongo(c, o) : enSql(motor, c, o);
}

export interface QuienLoUsa {
  objeto: Objeto;
  /** La primera línea donde lo nombra. */
  linea: number;
  seguro: boolean;
}

/** Los objetos que usan una tabla, o uno de sus campos. */
export function quienUsa(
  motor: Motor,
  c: ContenidoDiagrama,
  tabla: string,
  campo?: string,
): QuienLoUsa[] {
  return (c.objetos ?? []).flatMap((objeto) => {
    const suyos = analizar(motor, c, objeto).usos.filter(
      (u) => u.tabla === tabla && (!campo || u.campo === campo),
    );
    const uno = suyos.find((u) => u.seguro) ?? suyos[0];
    return uno ? [{ objeto, linea: uno.linea, seguro: uno.seguro }] : [];
  });
}

/** Una tabla o un campo que ya no está, y los objetos que lo usaban. */
export interface Perdido {
  nombre: string;
  objetos: Objeto[];
}

/** Lo que un cambio quitó del diagrama y todavía usa algún objeto. */
export function perdidos(
  motor: Motor,
  antes: ContenidoDiagrama,
  despues: ContenidoDiagrama,
): Perdido[] {
  if (antes.tablas === despues.tablas || !antes.objetos?.length) return [];
  const quedan = new Set(despues.objetos?.map((o) => o.id));
  const porId = new Map(despues.tablas.map((t) => [t.id, t]));
  type Quitado = { tabla: string; campo?: string; nombre: string };
  const quitados = antes.tablas.flatMap((t): Quitado[] => {
    const ahora = porId.get(t.id);
    if (ahora === t) return [];
    if (!ahora) return [{ tabla: t.id, nombre: t.nombre }];
    const campos = new Set(ahora.campos.map((x) => x.id));
    return t.campos
      .filter((x) => !campos.has(x.id))
      .map((x) => ({ tabla: t.id, campo: x.id, nombre: `${t.nombre}.${x.nombre}` }));
  });
  return quitados.flatMap(({ tabla, campo, nombre }) => {
    const objetos = quienUsa(motor, antes, tabla, campo).flatMap((x) =>
      quedan.has(x.objeto.id) ? [x.objeto] : [],
    );
    return objetos.length ? [{ nombre, objetos }] : [];
  });
}

/**
 * Cambia en los objetos el nombre de una tabla o de un campo que ya lo cambió en el diagrama. Solo
 * toca lo que se sabe que es de ahí.
 */
export function renombrarEnObjetos(
  c: ContenidoDiagrama,
  { tabla, campo, viejo }: { tabla: string; campo?: string; viejo: string },
): ContenidoDiagrama {
  if (!c.objetos?.length || !viejo) return c;
  // El diagrama no dice si es de MySQL o de MongoDB, pero solo en MongoDB las vistas tienen colección.
  const deMongo = c.objetos.some((o) => o.coleccion);
  const motor: Motor = c.motor ?? (deMongo ? 'mongodb' : 'mysql');
  const t = c.tablas.find((x) => x.id === tabla);
  const nuevo = campo ? t?.campos.find((x) => x.id === campo)?.nombre : t?.nombre;
  if (!t || !nuevo || nuevo === viejo) return c;
  // Si otra cosa se llama igual, no se sabe a cuál se refiere cada texto.
  const iguales = (a: string) => (x: { id: string; nombre: string }) =>
    x.id !== (campo ?? tabla) && x.nombre.toLowerCase() === a.toLowerCase();
  const vecinos: { id: string; nombre: string }[] = campo
    ? t.campos
    : [...c.tablas, ...c.objetos.filter((o) => o.clase === 'vista')];
  if (vecinos.some(iguales(viejo)) || vecinos.some(iguales(nuevo))) return c;
  const comoAntes = (x: Campo) => (x.id === campo ? { ...x, nombre: viejo } : x);
  const antes: ContenidoDiagrama = {
    ...c,
    tablas: c.tablas.map((x) =>
      x.id !== tabla
        ? x
        : campo
          ? { ...x, campos: x.campos.map(comoAntes) }
          : { ...x, nombre: viejo },
    ),
  };
  const escrito = motor === 'mongodb' ? nuevo : NOMBRAR[motor](nuevo);
  let cambio = false;
  const objetos = c.objetos.map((o) => {
    if (o.armado) return o;
    const suyos = analizar(motor, antes, o)
      .usos.filter((u) => u.seguro && u.hasta > u.desde && u.tabla === tabla && u.campo === campo)
      .sort((a, b) => b.desde - a.desde);
    if (!suyos.length) return o;
    cambio = true;
    let { sql } = o;
    for (const u of suyos) sql = sql.slice(0, u.desde) + escrito + sql.slice(u.hasta);
    return { ...o, sql };
  });
  return cambio ? { ...c, objetos } : c;
}

/**
 * Un objeto como estaba en la base, con los nombres que sus tablas y campos tienen ahora. `nombres`
 * lleva los que cambiaron, por su id.
 */
export function conNombresDeAhora(
  motor: MotorSql,
  antes: ContenidoDiagrama,
  o: Objeto,
  nombres: Map<string, string>,
): Objeto {
  const porLugar = Map.groupBy(
    analizar(motor, antes, o).usos.filter((u) => u.hasta > u.desde),
    (u) => u.desde,
  );
  let { sql } = o;
  for (const usos of [...porLugar.values()].sort(
    (a, b) => (b[0]?.desde ?? 0) - (a[0]?.desde ?? 0),
  )) {
    const [uno] = usos;
    const [nuevo, ...otros] = new Set(usos.map((u) => nombres.get(u.campo ?? u.tabla)));
    // Si puede ser de varias tablas, solo cuando en todas se llama ahora igual.
    if (!uno || !nuevo || otros.length || (usos.length === 1 && !uno.seguro)) continue;
    sql = sql.slice(0, uno.desde) + NOMBRAR[motor](nuevo) + sql.slice(uno.hasta);
  }
  return sql === o.sql ? o : { ...o, sql };
}
