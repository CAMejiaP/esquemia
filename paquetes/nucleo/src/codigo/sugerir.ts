import type { ContenidoDiagrama, Objeto } from '../diagrama.ts';
import { enMedio, tr } from '../idioma.ts';
import type { Motor } from '../motor.ts';
import { nombreClase } from '../objetos.ts';
import type { MotorSql } from '../tipos.ts';
import { type Escena, escenaEn, type Fuente } from './consulta.ts';
import { cabeceraEn, leerFirma } from './firma.ts';
import { FUNCIONES, nombreEscrito } from './palabras.ts';
import { esNombre, fueraDelCodigo, palabra, signo } from './piezas.ts';
import { sugerirMongo } from './sugerir-mongo.ts';

/** Qué se puede escribir en un punto del código de un objeto. */

export interface Sugerencia {
  /** Lo que se ve y con lo que se compara lo escrito. */
  texto: string;
  /** Lo que queda en el código, con sus comillas si las necesita. */
  poner: string;
  clase:
    | 'campo'
    | 'tabla'
    | 'vista'
    | 'parametro'
    | 'variable'
    | 'fila'
    | 'rutina'
    | 'funcion'
    | 'operador';
  detalle: string;
  /** De 0 a 9, de lo que menos a lo que más probablemente se busca. */
  orden: number;
}

export interface Sugerencias {
  /** El trozo que se reemplaza. */
  desde: number;
  hasta: number;
  opciones: Sugerencia[];
  /** Qué palabras del motor caben además. */
  palabras: 'todas' | 'tipos' | 'ninguna';
  /** Se ofrecen aunque todavía no se haya escrito nada. */
  solas: boolean;
}

const PALABRA_ANTES = /[@#]{0,2}[\p{L}\p{N}_$#]*$/u;
const PALABRA_DESPUES = /^[\p{L}\p{N}_$#]*/u;

/** La palabra que se está escribiendo, con la comilla con la que empiece. */
function palabraEn(motor: MotorSql, sql: string, pos: number) {
  let desde = pos - (PALABRA_ANTES.exec(sql.slice(0, pos))?.[0].length ?? 0);
  const abre = sql[desde - 1] ?? '';
  const nombra =
    motor === 'mysql' || motor === 'mariadb'
      ? '`'
      : motor === 'sqlite'
        ? '"`['
        : motor === 'sqlserver'
          ? '"['
          : '"';
  let hasta = pos;
  let citada = false;
  if (abre && nombra.includes(abre)) {
    // Solo si esa comilla abre un nombre: hay una cantidad impar en la línea.
    const linea = sql.slice(sql.lastIndexOf('\n', desde - 1) + 1, desde);
    if (abre === '[' || linea.split(abre).length % 2 === 0) {
      citada = true;
      desde--;
      hasta += PALABRA_DESPUES.exec(sql.slice(pos))?.[0].length ?? 0;
      if (sql[hasta] === (abre === '[' ? ']' : abre)) hasta++;
    }
  }
  return { desde, hasta, citada, escrito: sql.slice(citada ? desde + 1 : desde, pos) };
}

const DETRAS_DE_TABLA = /^(FROM|JOIN|UPDATE|INTO|TRUNCATE|USING|APPLY|ONLY|REFERENCES)$/;
const ESQUEMAS = /^(dbo|public|main)$/i;
/** Después de estas casi siempre se busca un campo o un parámetro. */
const PIDE_VALOR =
  /^(SELECT|DISTINCT|WHERE|AND|OR|NOT|ON|BY|HAVING|SET|WHEN|THEN|ELSE|IF|ELSEIF|ELSIF|WHILE|RETURN|RETURNING|IN|BETWEEN|LIKE|CASE|UNTIL)$/;

function deSql(motor: MotorSql, c: ContenidoDiagrama, o: Objeto, pos: number): Sugerencias | null {
  const { sql } = o;
  const { desde, hasta, citada, escrito } = palabraEn(motor, sql, pos);
  if (!citada && fueraDelCodigo(motor, sql, pos)) return null;
  if (/^\d/.test(escrito)) return null;
  const nombrar = (x: string) => nombreEscrito(motor, x);
  const e = escenaEn(motor, c, o, desde);
  const { piezas } = e;
  let ultima = -1;
  while ((piezas[ultima + 1]?.hasta ?? Number.POSITIVE_INFINITY) <= desde) ultima++;
  const antes = piezas[ultima];
  const w = palabra(antes);
  const opciones: Sugerencia[] = [];
  const base = { desde, hasta, opciones };

  const campos = (fuentes: Fuente[], orden: number, conPrefijo = false) => {
    const veces = new Map<string, number>();
    const claves = (f: Fuente) => (f.columnas ?? []).map((x) => x.nombre.toLowerCase());
    for (const f of fuentes) for (const x of claves(f)) veces.set(x, (veces.get(x) ?? 0) + 1);
    for (const f of fuentes) {
      for (const x of f.columnas ?? []) {
        if (!x.nombre) continue;
        // Si dos tablas lo tienen, el motor pide decir de cuál.
        const repetido = conPrefijo && (veces.get(x.nombre.toLowerCase()) ?? 0) > 1;
        const texto = repetido ? `${f.alias}.${x.nombre}` : x.nombre;
        opciones.push({
          texto,
          poner: repetido ? `${nombrar(f.alias)}.${nombrar(x.nombre)}` : nombrar(x.nombre),
          clase: 'campo',
          detalle: [x.tipo, f.nombre].filter(Boolean).join(' · '),
          orden,
        });
      }
    }
  };
  const tablas = (orden: number) => {
    for (const t of c.tablas) {
      if (!t.nombre) continue;
      opciones.push({
        texto: t.nombre,
        poner: nombrar(t.nombre),
        clase: 'tabla',
        detalle: tr('tabla'),
        orden,
      });
    }
    for (const v of c.objetos ?? []) {
      if (v.clase !== 'vista' || v.id === o.id || !v.nombre) continue;
      opciones.push({
        texto: v.nombre,
        poner: nombrar(v.nombre),
        clase: 'vista',
        detalle: tr('vista'),
        orden: orden - 1,
      });
    }
    for (const x of e.nombradas) {
      opciones.push({ texto: x, poner: x, clase: 'tabla', detalle: tr('de esta consulta'), orden });
    }
    if (motor !== 'sqlserver') return;
    for (const f of e.filas) {
      opciones.push({
        texto: f.alias,
        poner: f.alias,
        clase: 'fila',
        detalle: tr('las filas del trigger'),
        orden,
      });
    }
    for (const v of e.variables) {
      if (v.columnas)
        opciones.push({
          texto: v.nombre,
          poner: v.nombre,
          clase: 'variable',
          detalle: v.tipo,
          orden,
        });
    }
  };
  const rutinas = (clases: readonly string[], orden: number) => {
    for (const x of c.objetos ?? []) {
      if (!clases.includes(x.clase) || !x.nombre || x.id === o.id) continue;
      const nombre = `${motor === 'sqlserver' ? 'dbo.' : ''}${nombrar(x.nombre)}`;
      const conArroba = motor === 'sqlserver' && x.clase === 'procedimiento';
      opciones.push({
        texto: x.nombre,
        poner: conArroba ? nombre : `${nombre}(`,
        clase: 'rutina',
        detalle: enMedio(nombreClase(x.clase)),
        orden,
      });
    }
  };
  const propias = (orden: number) => {
    for (const p of e.parametros) {
      const poner = motor === 'sqlserver' ? p.nombre : comoEsta(motor, p.nombre);
      opciones.push({
        texto: p.nombre,
        poner,
        clase: 'parametro',
        detalle: `${tr('parámetro')} · ${p.tipo}`,
        orden,
      });
    }
    for (const v of e.variables) {
      opciones.push({
        texto: v.nombre,
        poner: comoEsta(motor, v.nombre),
        clase: 'variable',
        detalle: [tr('variable'), v.tipo].filter(Boolean).join(' · '),
        orden,
      });
    }
  };
  const buscarFuente = (alias: string): Fuente | undefined =>
    [...e.fuentes, ...e.filas].find((f) => f.alias.toLowerCase() === alias.toLowerCase());

  // --- Después de un punto: lo que hay dentro de ese nombre ---
  if (signo(antes, '.')) {
    const de = piezas[ultima - 1];
    if (!esNombre(de)) return null;
    const fuente = buscarFuente(de.valor);
    if (fuente) campos([fuente], 9);
    else {
      const variable = e.variables.find((v) => v.nombre.toLowerCase() === de.valor.toLowerCase());
      if (variable?.columnas) {
        campos([{ alias: '', nombre: variable.nombre, columnas: variable.columnas, pieza: -1 }], 9);
      } else if (ESQUEMAS.test(de.valor)) {
        tablas(9);
        rutinas(['funcion', 'procedimiento'], 6);
        for (const x of opciones) x.poner = x.poner.replace(/^dbo\./, '');
      }
    }
    return opciones.length ? { ...base, palabras: 'ninguna', solas: true } : null;
  }

  // --- En la cabecera ---
  const firma = leerFirma(motor, sql, o.clase);
  if (firma && desde > firma.cabecera.hasta) {
    const enLista =
      firma.abre !== null && firma.cierra !== null && desde > firma.abre && desde <= firma.cierra;
    const suelta = firma.abre === null && desde <= firma.fin + 1;
    const enTipo = firma.parametros.some(
      (p) => p.enNombre && desde > p.enNombre.hasta && desde <= p.hasta,
    );
    const devuelve =
      firma.devuelve && desde >= firma.devuelve.desde && desde <= firma.devuelve.hasta;
    if (enTipo || devuelve || /^(RETURNS)$/.test(w)) {
      return { ...base, palabras: 'tipos', solas: false };
    }
    if (enLista || (suelta && firma.parametros.length > 0)) {
      return esNombre(antes) && !/^(IN|OUT|INOUT)$/.test(w)
        ? { ...base, palabras: 'tipos', solas: false }
        : null;
    }
  }
  const cabecera = cabeceraEn(motor, sql, o.clase)?.cabecera;
  if (cabecera && desde <= cabecera.hasta && desde >= cabecera.desde) return null;
  if (w === 'CREATE') return { ...base, palabras: 'todas', solas: false };
  if (o.clase === 'trigger' && e.s?.primera === 'CREATE') {
    const vigilada = piezas[ultima];
    if (palabra(vigilada) === 'ON') {
      tablas(9);
      return { ...base, palabras: 'ninguna', solas: true };
    }
    if (w === 'OF' && palabra(piezas[ultima - 1]) === 'UPDATE') {
      campos(e.filas.slice(0, 1), 9);
      return { ...base, palabras: 'ninguna', solas: true };
    }
  }

  // --- Donde va una tabla ---
  const suyas = e.antes;
  const enGrupo = (x: string) => suyas.some((i) => palabra(piezas[i]) === x);
  const fuenteAntes = e.fuentes.some((f) => f.pieza === ultima - (signo(antes, ',') ? 1 : 0));
  const clausula = ultimaClausula(e);
  const enListaDeTablas = signo(antes, ',') && clausula === 'FROM' && fuenteAntes;
  const guarda = /^(INSERT|REPLACE|MERGE)$/.test(e.s?.primera ?? '') || enGrupo('INSERT');
  if (
    (DETRAS_DE_TABLA.test(w) && !(w === 'INTO' && !guarda) && !noEsTabla(e, ultima)) ||
    enListaDeTablas
  ) {
    tablas(9);
    return { ...base, palabras: 'ninguna', solas: true };
  }
  // --- Una rutina ---
  if (/^(CALL|EXEC|EXECUTE)$/.test(w)) {
    rutinas(['procedimiento'], 9);
    if (w !== 'CALL') propias(5);
    return { ...base, palabras: w === 'EXECUTE' ? 'todas' : 'ninguna', solas: opciones.length > 0 };
  }
  // El nombre que recibe algo: ahí no se sugiere.
  if (w === 'AS' && clausula !== '') return null;
  if (w === 'DECLARE' && motor !== 'postgresql' && motor !== 'oracle') return null;
  if (
    e.s?.primera === 'DECLARE' &&
    !signo(antes, '=') &&
    !enGrupo('DEFAULT') &&
    !enGrupo('SELECT')
  ) {
    return { ...base, palabras: 'tipos', solas: false };
  }

  // --- La lista de campos de un INSERT, y lo que cambia un UPDATE ---
  const padre = e.s?.grupos[e.grupo]?.padre ?? null;
  const abre = suyas.length ? null : ultima;
  const destino = e.fuentes.find((f) => f.destino) ?? (guarda ? e.fuentes[0] : undefined);
  const primeraDelGrupo = abre ?? primeraAntes(e);
  const deInsertar =
    padre !== null &&
    destino &&
    signo(piezas[primeraDelGrupo], '(') &&
    (destino.pieza === primeraDelGrupo - 1 ||
      /^(CONFLICT|INSERT)$/.test(palabra(piezas[primeraDelGrupo - 1])));
  if (deInsertar && destino) {
    if (!signo(antes, '(') && !signo(antes, ',')) return null;
    const puestos = new Set(suyas.map((i) => piezas[i]?.valor.toLowerCase()));
    campos(
      [
        {
          ...destino,
          columnas: (destino.columnas ?? []).filter((x) => !puestos.has(x.nombre.toLowerCase())),
        },
      ],
      9,
    );
    return opciones.length ? { ...base, palabras: 'ninguna', solas: true } : null;
  }
  const cambia = clausula === 'SET' && (w === 'SET' || signo(antes, ','));
  if (cambia && e.fuentes.length && (enGrupo('UPDATE') || guarda)) {
    const [primera] = guarda && destino ? [destino] : e.fuentes;
    if (primera) campos([primera], 9);
    // `SET NEW.campo = …` no lleva una tabla antes.
    return { ...base, palabras: 'ninguna', solas: opciones.length > 0 };
  }

  // --- Un valor cualquiera ---
  const enValores = padre !== null && palabra(piezas[primeraDelGrupo - 1]) === 'VALUES';
  const leidas = enValores
    ? []
    : e.fuentes.filter((f) => !f.destino || clausula === 'SET' || clausula === 'RETURNING');
  campos(leidas, 8, true);
  propias(7);
  for (const f of leidas) {
    if (f.alias.toLowerCase() === f.nombre.toLowerCase() && leidas.length < 2) continue;
    opciones.push({
      texto: f.alias,
      poner: comoEsta(motor, f.alias),
      clase: 'tabla',
      detalle: f.alias === f.nombre ? tr('tabla') : tr('alias de {nombre}', { nombre: f.nombre }),
      orden: 5,
    });
  }
  if (motor !== 'sqlserver') {
    for (const f of e.filas) {
      const poner = `${motor === 'oracle' && !signo(antes, ':') ? ':' : ''}${f.alias}`;
      const detalle =
        f.alias === 'OLD'
          ? tr('la fila de antes')
          : f.alias === 'NEW'
            ? tr('la fila nueva')
            : tr('la fila que se quiso guardar');
      opciones.push({ texto: f.alias, poner, clase: 'fila', detalle, orden: 6 });
    }
  }
  if (motor === 'postgresql' && w === 'PERFORM') rutinas(['funcion'], 9);
  else if (!signo(antes, '@')) rutinas(['funcion'], 3);
  if (!escrito.startsWith('@')) {
    for (const x of FUNCIONES[motor]) {
      opciones.push({
        texto: x.toUpperCase(),
        poner: `${x.toUpperCase()}(`,
        clase: 'funcion',
        detalle: tr('función'),
        orden: 1,
      });
    }
  }
  const hayPropias =
    leidas.some((f) => f.columnas?.length) || e.parametros.length + e.variables.length > 0;
  const pide =
    PIDE_VALOR.test(w) ||
    (antes?.clase === 'signo' && /^[(,=<>+*/|-]$/.test(antes.valor) && e.s?.primera !== 'CREATE');
  return {
    ...base,
    palabras: 'todas',
    solas: !!antes && hayPropias && pide && (!!leidas.length || !/^(SELECT|THEN|ELSE)$/.test(w)),
  };
}

/** Un nombre que ya está en el código: con comillas solo si no se puede escribir sin ellas. */
function comoEsta(motor: MotorSql, nombre: string): string {
  return /^@/.test(nombre) ? nombre : nombreEscrito(motor, nombre, false);
}

/** El paréntesis que abre el grupo del cursor. */
function primeraAntes(e: Escena): number {
  const primera = e.antes[0] ?? 0;
  return primera - 1;
}

/** `EXTRACT(year FROM …)` y `FOR UPDATE` no nombran una tabla. */
function noEsTabla(e: Escena, i: number): boolean {
  const w = palabra(e.piezas[i]);
  const antes = palabra(e.piezas[i - 1]);
  if (w === 'UPDATE') return /^(FOR|ON|KEY|DO|BEFORE|AFTER|OR|THEN)$/.test(antes);
  if (w === 'USING') return !/^(MERGE|DELETE)$/.test(e.s?.primera ?? '');
  if (w === 'FROM' && antes === 'DISTINCT') return true;
  if (w !== 'FROM') return false;
  return !e.antes.some((j) => /^(SELECT|DELETE|UPDATE|PERFORM)$/.test(palabra(e.piezas[j])));
}

/** En qué parte de la consulta está el cursor. */
function ultimaClausula(e: Escena): string {
  for (const i of [...e.antes].reverse()) {
    const w = palabra(e.piezas[i]);
    if (
      /^(SELECT|FROM|WHERE|SET|ON|GROUP|ORDER|HAVING|VALUES|RETURNING|INTO|UPDATE|INSERT|DELETE)$/.test(
        w,
      )
    )
      return w;
  }
  return '';
}

/** Lo que se puede escribir en `pos`. Nulo si ahí no hay nada que sugerir. */
export function sugerir(
  motor: Motor,
  c: ContenidoDiagrama,
  o: Objeto,
  pos: number,
): Sugerencias | null {
  if (motor === 'mongodb') return sugerirMongo(c, o, pos);
  const salida = deSql(motor, c, o, pos);
  if (!salida) return null;
  const vistos = new Set<string>();
  const opciones = salida.opciones.filter((x) => {
    const clave = `${x.clase === 'funcion' ? 'f' : ''}${x.texto.toLowerCase()}`;
    if (vistos.has(clave)) return false;
    vistos.add(clave);
    return true;
  });
  return { ...salida, opciones };
}
