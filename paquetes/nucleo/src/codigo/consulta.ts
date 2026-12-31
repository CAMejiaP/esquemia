import type { ContenidoDiagrama, Objeto } from '../diagrama.ts';
import type { Pieza } from '../importar/lexico.ts';
import type { MotorSql } from '../tipos.ts';
import { nombreDeTipo } from '../tipos-propios.ts';
import { NO_ALIAS } from '../uso.ts';
import { columnasDe } from '../vistas.ts';
import { cabeceraEn, leerFirma } from './firma.ts';
import { DOLARES, esNombre, palabra, piezasDeCodigo, signo } from './piezas.ts';
import { leerTrigger } from './trigger.ts';

/** De qué tablas habla la consulta en la que está el cursor, y qué nombres se pueden usar ahí. */

export interface ColumnaVisible {
  nombre: string;
  tipo: string;
}

/** Algo de lo que se leen columnas: una tabla, una vista, una subconsulta, `NEW`. */
export interface Fuente {
  /** Cómo se le llama en la consulta: su alias o, si no tiene, su nombre. */
  alias: string;
  nombre: string;
  /** Nulo si no se sabe qué columnas tiene. */
  columnas: ColumnaVisible[] | null;
  /** El id de la tabla del diagrama. */
  tabla?: string;
  /** Es donde se guarda, y no de donde se lee. */
  destino?: boolean;
  /** La pieza donde está el nombre. */
  pieza: number;
}

export interface Variable {
  nombre: string;
  tipo: string;
  columnas?: ColumnaVisible[] | null;
}

export interface Grupo {
  padre: number | null;
  /** Las piezas que están justo a este nivel. */
  piezas: number[];
  /** No ve las tablas de afuera: es una subconsulta de un FROM. */
  aislado: boolean;
  /** Es lo de adentro de un MATCH_RECOGNIZE: `a.x` ahí nombra a un patrón, y no a una tabla. */
  patron?: boolean;
}

/** Una sentencia, partida por sus paréntesis. */
export interface Sentencia {
  desde: number;
  hasta: number;
  primera: string;
  grupos: Grupo[];
  /** En qué grupo queda lo que siga a cada pieza, contando desde `desde`. */
  tras: number[];
  /** Lo que siga ya es de otra: termina en un punto y coma, un BEGIN, un THEN… */
  cerrada: boolean;
}

const SEPARA_CONSULTAS = /^(UNION|EXCEPT|INTERSECT|MINUS)$/;
const VERBO = /^(SELECT|INSERT|UPDATE|DELETE|MERGE|REPLACE|PERFORM|TRUNCATE)$/;
const INICIA =
  /^(SELECT|INSERT|UPDATE|DELETE|MERGE|RETURN|IF|WHILE|DECLARE|SET|CALL|EXEC|PRINT|PERFORM|RAISE|THROW|SIGNAL|OPEN|CLOSE|COMMIT|ROLLBACK)$/;
/** Lo que está antes de estas palabras las necesita para terminar. */
const SIGUE =
  /^(OR|ON|FOR|AFTER|BEFORE|OF|KEY|DO|UNION|ALL|EXCEPT|INTERSECT|MINUS|IS|IN|EXISTS|NOT|QUERY|AND|FROM|RETURN|EXPLAIN|WITH|INTO|SELECT|DISTINCT|BY|WHERE|HAVING|ANY|SOME|LIKE|BETWEEN|SET)$/;

/** Marca al `INSERT ALL … SELECT` de Oracle, que guarda en varias tablas. */
const VARIAS = 'INSERT ALL';

/** La palabra de una pieza, si no es una función que se llama igual que una orden. */
const verboEn = (piezas: readonly Pieza[], i: number | undefined): string => {
  const w = i === undefined ? '' : palabra(piezas[i]);
  const funcion = /^(REPLACE|REPEAT|INSERT|TRUNCATE)$/.test(w) && signo(piezas[(i ?? 0) + 1], '(');
  return funcion && palabra(piezas[(i ?? 0) - 1]) !== 'THEN' ? '' : w;
};

function empieza(w: string, primera: string, antes: Pieza | undefined, vistas: Set<string>) {
  if (!INICIA.test(w)) return false;
  if (primera === 'CREATE' || primera === 'MERGE' || primera === 'GRANT') return false;
  // `ON DUPLICATE KEY UPDATE`, `FOR UPDATE`: lo demás no puede ir dentro de otra sentencia.
  if (/^(INSERT|UPDATE|DELETE)$/.test(w)) {
    if (/^(OR|ON|FOR|AFTER|BEFORE|OF|KEY|DO|AS|EXPLAIN)$/.test(palabra(antes)) || signo(antes, ','))
      return false;
  } else {
    if (SIGUE.test(palabra(antes))) return false;
    if (antes?.clase === 'signo' && !signo(antes, ')') && !signo(antes, '*')) return false;
  }
  const sinVerbo = primera === 'WITH' && ![...vistas].some((x) => VERBO.test(x));
  if (w === 'SELECT') {
    const deInsertar =
      /^(INSERT|REPLACE)$/.test(primera) &&
      !vistas.has('SELECT') &&
      (!vistas.has('VALUES') || vistas.has(VARIAS));
    return !deInsertar && !sinVerbo && !/^(FOR|OPEN|CURSOR|DECLARE)$/.test(primera);
  }
  if (w === 'SET') return !/^(UPDATE|ALTER|INSERT)$/.test(primera) || vistas.has('SET');
  return !sinVerbo;
}

/** Parte el texto en sentencias. Entiende las que todavía no tienen su punto y coma. */
export function sentenciasDe(
  motor: MotorSql,
  sql: string,
  piezas = piezasDeCodigo(motor, sql),
): Sentencia[] {
  const todas: Sentencia[] = [];
  let actual: Sentencia | null = null;
  let grupo = 0;
  let abiertos: number[] = [];
  let casos = 0;
  let vistas = new Set<string>();
  piezas.forEach((p, i) => {
    const w = verboEn(piezas, i);
    const antes = piezas[i - 1];
    const finDeCaso = w === 'END' && casos > 0;
    const nuevaLinea = !!antes && sql.slice(antes.hasta, p.desde).includes('\n');
    const corta =
      !actual ||
      signo(p, DOLARES) ||
      (!abiertos.length &&
        ((w === 'END' && !finDeCaso) ||
          /^(ELSEIF|ELSIF)$/.test(w) ||
          (nuevaLinea && empieza(w, actual.primera, antes, vistas))));
    if (corta) {
      actual = {
        desde: i,
        hasta: i,
        primera: w,
        grupos: [{ padre: null, piezas: [], aislado: false }],
        tras: [],
        cerrada: false,
      };
      todas.push(actual);
      grupo = 0;
      abiertos = [];
      casos = 0;
      vistas = new Set();
    }
    const suya = actual as Sentencia;
    const { primera } = suya;
    if (signo(p, ')') && abiertos.length) grupo = abiertos.pop() as number;
    if (SEPARA_CONSULTAS.test(w)) {
      const { padre = null, aislado = false } = suya.grupos[grupo] ?? {};
      grupo = suya.grupos.push({ padre, piezas: [], aislado }) - 1;
    }
    suya.grupos[grupo]?.piezas.push(i);
    if (signo(p, '(')) {
      abiertos.push(grupo);
      grupo = suya.grupos.push({ padre: grupo, piezas: [], aislado: false }) - 1;
    }
    suya.hasta = i;
    suya.tras.push(grupo);
    vistas.add(w);
    if (
      motor === 'oracle' &&
      primera === 'INSERT' &&
      i === suya.desde + 1 &&
      /^(ALL|FIRST)$/.test(w)
    ) {
      vistas.add(VARIAS);
    }
    if (finDeCaso) casos--;
    else if (w === 'CASE' && i > suya.desde && palabra(antes) !== 'END') casos++;
    const deRutina = primera === 'CREATE' && !vistas.has('VIEW');
    const acaba =
      signo(p, ';') ||
      signo(p, DOLARES) ||
      (!abiertos.length &&
        (/^(BEGIN|LOOP|DECLARE|REPEAT)$/.test(w) ||
          (w === 'DO' && primera === 'WHILE') ||
          (/^(THEN|ELSE)$/.test(w) && !casos && primera !== 'MERGE' && !vistas.has(VARIAS)) ||
          (/^(IS|AS)$/.test(w) && (deRutina || primera === 'CURSOR')) ||
          (w === 'ROW' &&
            deRutina &&
            !/^(FOLLOWS|PRECEDES|WHEN|EXECUTE)$/.test(palabra(piezas[i + 1])))));
    // En PostgreSQL y Oracle DECLARE abre una sección; en los otros declara una variable.
    const deUna = w === 'DECLARE' && motor !== 'postgresql' && motor !== 'oracle';
    if (acaba && !deUna) {
      suya.cerrada = true;
      actual = null;
    }
  });
  return todas;
}

/** Las que terminan el FROM de una consulta. */
export const FIN_FROM =
  /^(WHERE|GROUP|ORDER|HAVING|SET|SELECT|LIMIT|OFFSET|FETCH|WINDOW|RETURNING|VALUES|WHEN|LOOP|INTO|FOR|CONNECT|START)$/;
const NO_ACTUALIZA = /^(FOR|ON|KEY|DO|BEFORE|AFTER|OR|THEN|OF|NO)$/;

/** Lo que hace falta para saber qué columnas tiene cada nombre. */
interface Contexto {
  motor: MotorSql;
  c: ContenidoDiagrama;
  sql: string;
  piezas: readonly Pieza[];
  s: Sentencia;
  variables: Variable[];
  /** Para no dar vueltas entre vistas que se usan entre ellas. */
  hondo: number;
}

const igual = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const deTabla = (c: ContenidoDiagrama, nombre: string) => {
  const t = c.tablas.find((x) => igual(x.nombre, nombre));
  return (
    t && {
      tabla: t.id,
      columnas: t.campos.map((x) => ({
        nombre: x.nombre,
        tipo: nombreDeTipo(c, x) ?? (x.parametros ? `${x.tipo}(${x.parametros})` : x.tipo),
      })),
    }
  );
};

/** Las columnas que da una vista. */
export function columnasDeVista(
  motor: MotorSql,
  c: ContenidoDiagrama,
  o: Objeto,
  hondo = 0,
): ColumnaVisible[] | null {
  if (o.armado) {
    return columnasDe(c, o.armado).map((x) => ({
      nombre: x.nombre,
      tipo: x.resumen ? '' : (nombreDeTipo(c, x.campo) ?? x.campo.tipo),
    }));
  }
  if (hondo > 4) return null;
  const piezas = piezasDeCodigo(motor, o.sql);
  const s = sentenciasDe(motor, o.sql, piezas).find((x) => x.primera === 'CREATE');
  const lugar = cabeceraEn(motor, o.sql, 'vista');
  if (!s || !lugar) return null;
  const x: Contexto = { motor, c, sql: o.sql, piezas, s, variables: [], hondo: hondo + 1 };
  // `CREATE VIEW x (a, b) AS`
  if (signo(piezas[lugar.sigue], '(')) return nombresDeLista(x, lugar.sigue);
  const con = s.grupos.findIndex((g) => g.piezas.some((i) => palabra(piezas[i]) === 'SELECT'));
  return con < 0 ? null : columnasDeSelect(x, con);
}

/** El grupo que abre el paréntesis de la pieza `i`. */
const grupoDe = (s: Sentencia, i: number) => s.tras[i - s.desde] ?? 0;

/** Lo primero de cada parte de una lista: los nombres de `(a, b)` o de `(a int, b text)`. */
function nombresDeLista(x: Contexto, abre: number): ColumnaVisible[] {
  const suyas = x.s.grupos[grupoDe(x.s, abre)]?.piezas ?? [];
  return suyas.flatMap((i, n) => {
    const p = x.piezas[i];
    if (!esNombre(p) || (n && !signo(x.piezas[suyas[n - 1] ?? 0], ','))) return [];
    if (/^(PRIMARY|UNIQUE|CHECK|CONSTRAINT|FOREIGN|INDEX)$/.test(palabra(p))) return [];
    const tipo = x.piezas[suyas[n + 1] ?? -1];
    return [{ nombre: p.valor, tipo: esNombre(tipo) ? tipo.valor : '' }];
  });
}

/** Las columnas que da el SELECT de un grupo. Nulo si no se saben todas. */
function columnasDeSelect(x: Contexto, grupo: number): ColumnaVisible[] | null {
  if (x.hondo > 6) return null;
  const suyas = x.s.grupos[grupo]?.piezas ?? [];
  const inicio = suyas.findIndex((i) => palabra(x.piezas[i]) === 'SELECT');
  if (inicio < 0) return null;
  const partes: number[][] = [[]];
  for (const i of suyas.slice(inicio + 1)) {
    const w = palabra(x.piezas[i]);
    if (w === 'FROM' || w === 'INTO' || signo(x.piezas[i], ';')) break;
    if (signo(x.piezas[i], ',')) partes.push([]);
    else if (!/^(DISTINCT|ALL)$/.test(w)) partes.at(-1)?.push(i);
  }
  const hondo = { ...x, hondo: x.hondo + 1 };
  let fuentes: Fuente[] | null = null;
  const suyasFuentes = () => {
    fuentes ??= fuentesDe(hondo, grupo);
    return fuentes;
  };
  const columnas: ColumnaVisible[] = [];
  for (const parte of partes) {
    const ultima = x.piezas[parte.at(-1) ?? -1];
    if (!ultima) continue;
    if (signo(ultima, '*') && parte.length !== 2) {
      const de = parte.length > 1 ? x.piezas[parte.at(-3) ?? -1]?.valor : null;
      for (const f of suyasFuentes()) {
        if (de && !igual(f.alias, de)) continue;
        if (!f.columnas) return null;
        columnas.push(...f.columnas);
      }
      continue;
    }
    if (!esNombre(ultima) || palabra(ultima) === 'END') continue;
    const sola = parte.length === 1 || (parte.length === 3 && signo(x.piezas[parte[1] ?? 0], '.'));
    const de = parte.length === 3 ? x.piezas[parte[0] ?? 0]?.valor : null;
    const origen = sola
      ? suyasFuentes()
          .filter((f) => !de || igual(f.alias, de))
          .flatMap((f) => f.columnas ?? [])
          .find((y) => igual(y.nombre, ultima.valor))
      : undefined;
    columnas.push({ nombre: ultima.valor, tipo: origen?.tipo ?? '' });
  }
  return columnas;
}

/** Las consultas con nombre de un `WITH`. */
function conNombre(x: Contexto): Map<string, () => ColumnaVisible[] | null> {
  const salida = new Map<string, () => ColumnaVisible[] | null>();
  for (const g of x.s.grupos) {
    if (!g.piezas.some((i) => palabra(x.piezas[i]) === 'WITH')) continue;
    g.piezas.forEach((i, n) => {
      const p = x.piezas[i];
      if (!esNombre(p)) return;
      let m = n + 1;
      const lista = signo(x.piezas[g.piezas[m] ?? -1], '(') ? (g.piezas[m] ?? null) : null;
      if (lista !== null) m += 2;
      if (palabra(x.piezas[g.piezas[m] ?? -1]) !== 'AS') return;
      m++;
      while (/^(NOT|MATERIALIZED)$/.test(palabra(x.piezas[g.piezas[m] ?? -1]))) m++;
      const abre = g.piezas[m];
      if (abre === undefined || !signo(x.piezas[abre], '(')) return;
      const dentro = grupoDe(x.s, abre);
      const suyo = x.s.grupos[dentro];
      if (suyo) suyo.aislado = true;
      salida.set(p.valor.toLowerCase(), () =>
        lista !== null
          ? nombresDeLista(x, lista)
          : columnasDeSelect({ ...x, hondo: x.hondo + 1 }, dentro),
      );
    });
  }
  return salida;
}

/** Las columnas de lo que se llama `nombre`, y su tabla si es del diagrama. */
function buscarNombre(
  x: Contexto,
  nombre: string,
  nombradas: ReturnType<typeof conNombre>,
): Pick<Fuente, 'columnas' | 'tabla'> {
  const nombrada = nombradas.get(nombre.toLowerCase());
  if (nombrada) return { columnas: x.hondo > 6 ? null : nombrada() };
  const tabla = deTabla(x.c, nombre);
  if (tabla) return tabla;
  const vista = x.c.objetos?.find((o) => o.clase === 'vista' && igual(o.nombre, nombre));
  if (vista) return { columnas: columnasDeVista(x.motor, x.c, vista, x.hondo) };
  const variable = x.variables.find((v) => igual(v.nombre, nombre));
  return { columnas: variable?.columnas ?? null };
}

/** De qué lee un grupo, sin contar lo de afuera. */
function fuentesDe(x: Contexto, grupo: number): Fuente[] {
  const { piezas, s } = x;
  const suyas = s.grupos[grupo]?.piezas ?? [];
  const verbos = suyas.map((i) => verboEn(piezas, i)).filter((w) => VERBO.test(w));
  // En `CREATE TRIGGER … AFTER INSERT, UPDATE` no se lee de nada.
  if (!verbos.length || (s.primera === 'CREATE' && !verbos.includes('SELECT'))) return [];
  const nombradas = conNombre(x);
  const fuentes: Fuente[] = [];
  const [verbo = ''] = verbos;
  let espera = false;
  let destino = false;
  let enFrom = false;
  let leido = false;
  let seleccionado = false;
  for (let n = 0; n < suyas.length; n++) {
    const i = suyas[n] as number;
    const p = piezas[i];
    const w = verboEn(piezas, i);
    const antes = palabra(piezas[suyas[n - 1] ?? -1]);
    const sigue = piezas[suyas[n + 1] ?? -1];
    if (espera) {
      if (/^(ONLY|LATERAL|TABLE|IGNORE|LOW_PRIORITY|INTO|FROM|TOP)$/.test(w)) continue;
      espera = false;
      leido = true;
      const paraGuardar = destino;
      destino = false;
      if (esNombre(p) && !(p.clase === 'palabra' && VERBO.test(w))) {
        let [m, ultima] = [n, i];
        while (signo(piezas[suyas[m + 1] ?? -1], '.') && esNombre(piezas[suyas[m + 2] ?? -1])) {
          m += 2;
          ultima = suyas[m] as number;
        }
        const nombre = piezas[ultima]?.valor ?? '';
        const funcion = signo(piezas[suyas[m + 1] ?? -1], '(') && verbo !== 'INSERT';
        if (funcion) m += 2;
        // `FROM t MATCH_RECOGNIZE (…) m` da las columnas que él mismo define.
        const patron = palabra(piezas[suyas[m + 1] ?? -1]) === 'MATCH_RECOGNIZE';
        if (patron) {
          const abre = suyas[m + 2];
          const dentro = s.grupos[abre === undefined ? -1 : grupoDe(s, abre)];
          if (dentro) dentro.patron = true;
          m += 3;
        }
        const alias = aliasEn(m + 1);
        const suya = patron
          ? { columnas: null }
          : funcion
            ? { columnas: null }
            : buscarNombre(x, nombre, nombradas);
        fuentes.push({
          alias: alias?.valor ?? nombre,
          nombre,
          ...suya,
          pieza: ultima,
          ...(paraGuardar && { destino: true }),
        });
        n = alias ? alias.n : m;
        continue;
      }
      if (signo(p, '(')) {
        const dentro = grupoDe(s, i);
        const suyo = s.grupos[dentro];
        if (suyo && !/^(LATERAL|APPLY)$/.test(antes)) suyo.aislado = true;
        const alias = aliasEn(n + 2);
        if (alias) {
          const abre = suyas[alias.n + 1];
          const lista = abre !== undefined && signo(piezas[abre], '(') ? abre : null;
          fuentes.push({
            alias: alias.valor,
            nombre: alias.valor,
            columnas:
              lista !== null
                ? nombresDeLista(x, lista)
                : columnasDeSelect({ ...x, hondo: x.hondo + 1 }, dentro),
            pieza: suyas[alias.n] as number,
          });
        }
        n = alias ? alias.n : n + 1;
        continue;
      }
    }
    if (w === 'SELECT') seleccionado = true;
    if (w === 'FROM') {
      const distinto =
        antes === 'DISTINCT' && /^(IS|NOT)$/.test(palabra(piezas[suyas[n - 2] ?? -1]));
      espera = !distinto;
      enFrom = !distinto;
    } else if (/^(JOIN|APPLY)$/.test(w)) {
      espera = true;
      enFrom = true;
    } else if (w === 'UPDATE') espera = !NO_ACTUALIZA.test(antes);
    else if (w === 'INTO') {
      espera = /^(INSERT|REPLACE|MERGE)$/.test(verbo) && !seleccionado && !leido;
      destino = espera && verbo !== 'MERGE';
    } else if (w === 'USING') espera = /^(MERGE|DELETE)$/.test(verbo);
    else if (w === 'TRUNCATE') espera = true;
    else if (w === 'DELETE' || w === 'MERGE' || w === 'INSERT') {
      espera =
        x.motor === 'sqlserver' && esNombre(sigue) && !/^(FROM|INTO|TOP)$/.test(palabra(sigue));
      destino = espera && w === 'INSERT';
    } else if (FIN_FROM.test(w)) {
      enFrom = false;
      leido = false;
    } else if (signo(p, ',')) espera = enFrom && leido;
  }
  return fuentes;

  /** El alias que haya en la pieza `n` del grupo, con AS o sin él. */
  function aliasEn(n: number): { valor: string; n: number } | null {
    const conAs = palabra(piezas[suyas[n] ?? -1]) === 'AS';
    const m = conAs ? n + 1 : n;
    const p = piezas[suyas[m] ?? -1];
    if (!esNombre(p)) return null;
    if (p.clase === 'palabra' && (NO_ALIAS.has(p.valor.toLowerCase()) || FIN_FROM.test(palabra(p))))
      return null;
    // En dos líneas y sin AS, casi siempre es otra sentencia a medio escribir.
    return { valor: p.valor, n: m };
  }
}

/** Las variables que declara el código. */
export function variablesDe(
  motor: MotorSql,
  c: ContenidoDiagrama,
  sql: string,
  sentencias = sentenciasDe(motor, sql),
): Variable[] {
  if (motor === 'sqlite') return [];
  const piezas = piezasDeCodigo(motor, sql);
  const variables: Variable[] = [];
  const texto = (a: number, b: number) =>
    sql.slice(piezas[a]?.desde ?? 0, piezas[b]?.hasta ?? 0).replace(/\s+/g, ' ');
  /** Hasta dónde llega el tipo que empieza en `i`. */
  const finTipo = (i: number, hasta: number) => {
    let nivel = 0;
    let j = i;
    for (; j <= hasta; j++) {
      const p = piezas[j];
      if (signo(p, '(')) nivel++;
      if (signo(p, ')')) nivel--;
      if (nivel) continue;
      if (
        /^(DEFAULT|NOT|COLLATE)$/.test(palabra(p)) ||
        [':', '=', ';', ','].some((y) => signo(p, y))
      )
        break;
    }
    return j - 1;
  };
  const filaDe = (a: number, b: number) => {
    if (!/%\s*ROWTYPE$/i.test(texto(a, b))) return undefined;
    return deTabla(c, piezas[b - 2]?.valor ?? '')?.columnas ?? null;
  };
  let seccion = false;
  let deRutina = false;
  sentencias.forEach((s) => {
    const { desde, hasta, primera } = s;
    const x: Contexto = { motor, c, sql, piezas, s, variables, hondo: 0 };
    if (primera === 'CREATE') deRutina = motor === 'oracle';
    if (primera === 'CREATE' && motor === 'sqlserver') {
      // `RETURNS @t TABLE (…)`: la función la llena como si fuera una variable.
      const i = piezas.findIndex((p, n) => n > desde && n < hasta && palabra(p) === 'RETURNS');
      const p = piezas[i + 1];
      if (i > 0 && p?.valor.startsWith('@') && signo(piezas[i + 3], '(')) {
        variables.push({
          nombre: p.valor,
          tipo: 'TABLE',
          columnas: nombresDeLista(x, i + 3),
        });
      }
      return;
    }
    if (primera === 'DECLARE' && desde === hasta) {
      seccion = true;
      return;
    }
    if (primera === 'BEGIN' || (motor === 'postgresql' && signo(piezas[desde], DOLARES))) {
      seccion = false;
      deRutina = false;
      return;
    }
    const enSeccion = seccion || (deRutina && primera !== 'CREATE');
    if (primera === 'DECLARE' && motor !== 'postgresql' && motor !== 'oracle') {
      if (motor === 'sqlserver') {
        const suyas = s.grupos[0]?.piezas ?? [];
        suyas.forEach((i, n) => {
          const p = piezas[i];
          const antes = piezas[suyas[n - 1] ?? -1];
          if (!p?.valor.startsWith('@') || !(signo(antes, ',') || palabra(antes) === 'DECLARE'))
            return;
          const a = palabra(piezas[i + 1]) === 'AS' ? i + 2 : i + 1;
          const tabla = palabra(piezas[a]) === 'TABLE' && signo(piezas[a + 1], '(');
          variables.push({
            nombre: p.valor,
            tipo: tabla ? 'TABLE' : texto(a, finTipo(a, hasta)),
            ...(tabla && { columnas: nombresDeLista(x, a + 1) }),
          });
        });
        return;
      }
      let i = desde + 1;
      const nombres: string[] = [];
      while (esNombre(piezas[i])) {
        nombres.push(piezas[i]?.valor ?? '');
        if (!signo(piezas[i + 1], ',')) break;
        i += 2;
      }
      if (/^(HANDLER|CONDITION)$/.test(palabra(piezas[i + 1]))) return;
      if (/^(CONTINUE|EXIT|UNDO)$/i.test(nombres[0] ?? '')) return;
      const tipo = texto(i + 1, finTipo(i + 1, hasta));
      for (const nombre of nombres) variables.push({ nombre, tipo });
      return;
    }
    if (
      enSeccion &&
      esNombre(piezas[desde]) &&
      !/^(PRAGMA|TYPE|FUNCTION|PROCEDURE|CREATE|SUBTYPE)$/.test(primera)
    ) {
      if (primera === 'CURSOR') {
        variables.push({ nombre: piezas[desde + 1]?.valor ?? '', tipo: 'CURSOR' });
        // `CURSOR c(quien NUMBER) IS`: su consulta usa lo que recibe.
        if (signo(piezas[desde + 2], '(')) variables.push(...nombresDeLista(x, desde + 2));
        return;
      }
      if (hasta <= desde || VERBO.test(primera)) return;
      const a = palabra(piezas[desde + 1]) === 'CONSTANT' ? desde + 2 : desde + 1;
      const b = finTipo(a, hasta);
      const columnas = filaDe(a, b);
      variables.push({
        nombre: piezas[desde]?.valor ?? '',
        tipo: texto(a, b),
        ...(columnas !== undefined && { columnas }),
      });
      return;
    }
    if (/^(FOR|FOREACH)$/.test(primera) && esNombre(piezas[desde + 1])) {
      const nombre = piezas[desde + 1]?.valor ?? '';
      const con = s.grupos.findIndex((g) => g.piezas.some((i) => palabra(piezas[i]) === 'SELECT'));
      if (con < 0 && variables.some((v) => igual(v.nombre, nombre))) return;
      const nueva: Variable = {
        nombre,
        tipo: con < 0 ? '' : 'RECORD',
        ...(con >= 0 && { columnas: columnasDeSelect(x, con) }),
      };
      const ya = variables.findIndex((v) => igual(v.nombre, nombre));
      if (ya >= 0) variables[ya] = nueva;
      else variables.push(nueva);
    }
  });
  return variables.filter((v) => v.nombre);
}

/** `NEW` y `OLD`, o las tablas `inserted` y `deleted` de SQL Server, con lo que tienen. */
export function filasDeTrigger(motor: MotorSql, c: ContenidoDiagrama, o: Objeto): Fuente[] {
  if (o.clase !== 'trigger') return [];
  const t = leerTrigger(motor, o.sql);
  if (!t) return [];
  const eventos = t.eventos.map((x) => x.evento);
  const nueva = eventos.some((x) => x === 'INSERT' || x === 'UPDATE');
  const vieja = eventos.some((x) => x === 'DELETE' || x === 'UPDATE');
  const vista = c.objetos?.find((x) => x.clase === 'vista' && igual(x.nombre, t.tabla));
  const de = deTabla(c, t.tabla) ?? {
    columnas: vista ? columnasDeVista(motor, c, vista) : null,
  };
  const nombres = motor === 'sqlserver' ? ['inserted', 'deleted'] : ['NEW', 'OLD'];
  return nombres.flatMap((alias, i) =>
    (i ? vieja : nueva) ? [{ alias, nombre: alias, ...de, pieza: -1 }] : [],
  );
}

/** El SELECT de una vista escrita a mano: de qué lee, y qué piezas tiene a su nivel. */
export function consultaDeVista(
  motor: MotorSql,
  c: ContenidoDiagrama,
  sql: string,
): { piezas: readonly Pieza[]; suyas: number[]; fuentes: Fuente[] } | null {
  const piezas = piezasDeCodigo(motor, sql);
  const s = sentenciasDe(motor, sql, piezas).find((x) => x.primera === 'CREATE');
  if (!s) return null;
  // La última consulta de afuera: las de un WITH van en sus paréntesis.
  const con = s.grupos.findIndex((g) => g.piezas.some((i) => palabra(piezas[i]) === 'SELECT'));
  if (con < 0) return null;
  const x: Contexto = { motor, c, sql, piezas, s, variables: [], hondo: 0 };
  return { piezas, suyas: s.grupos[con]?.piezas ?? [], fuentes: fuentesDe(x, con) };
}

/** Todo lo que se puede nombrar en un punto del texto. */
export interface Escena {
  piezas: readonly Pieza[];
  sentencias: Sentencia[];
  /** La sentencia del cursor. Nula si ahí empieza una nueva. */
  s: Sentencia | null;
  grupo: number;
  /** Las piezas del mismo nivel que van antes del cursor. */
  antes: number[];
  /** De las que lee la consulta, de la más cercana a la de más afuera. */
  fuentes: Fuente[];
  filas: Fuente[];
  parametros: Variable[];
  variables: Variable[];
  /** Las consultas con nombre que hay en la sentencia. */
  nombradas: string[];
  /** Está dentro de un MATCH_RECOGNIZE. */
  patron?: boolean;
}

export const escenaEn = (motor: MotorSql, c: ContenidoDiagrama, o: Objeto, pos: number): Escena =>
  escenasDe(motor, c, o)(pos);

/** Lee el objeto una vez, y dice lo que se puede nombrar en cada punto que se pida. */
export function escenasDe(
  motor: MotorSql,
  c: ContenidoDiagrama,
  o: Objeto,
): (pos: number) => Escena {
  const { sql } = o;
  const piezas = piezasDeCodigo(motor, sql);
  const sentencias = sentenciasDe(motor, sql, piezas);
  const variables = variablesDe(motor, c, sql, sentencias);
  const parametros = (leerFirma(motor, sql, o.clase)?.parametros ?? [])
    .filter((p) => p.nombre)
    .map((p) => ({ nombre: p.escrito, tipo: p.tipo }));
  const suyas = filasDeTrigger(motor, c, o);
  const leidas = new Map<Sentencia, { nombradas: string[]; deCada: Fuente[][] }>();
  return (pos) => {
    const filas = [...suyas];
    // La última pieza que ya terminó antes del cursor, y la que lo sigue.
    let ultima = -1;
    for (let tope = piezas.length; ultima + 1 < tope; ) {
      const medio = (ultima + 1 + tope) >> 1;
      if ((piezas[medio]?.hasta ?? 0) <= pos) ultima = medio;
      else tope = medio;
    }
    const siguiente =
      (piezas[ultima + 1]?.desde ?? Number.POSITIVE_INFINITY) < pos ? ultima + 1 : -1;
    const deCual = (i: number) => sentencias.find((x) => i >= x.desde && i <= x.hasta) ?? null;
    const base = {
      piezas,
      sentencias,
      s: null,
      grupo: 0,
      antes: [],
      fuentes: [],
      filas,
      parametros,
      variables,
      nombradas: [],
    };
    const s = deCual(siguiente >= 0 ? siguiente : ultima);
    if (!s || (siguiente < 0 && s.cerrada && s.hasta === ultima)) return base;
    const grupo = ultima < s.desde ? 0 : (s.tras[ultima - s.desde] ?? 0);
    const x: Contexto = {
      motor,
      c,
      sql,
      piezas,
      s,
      variables: [
        ...variables,
        ...filas.map((f) => ({ nombre: f.nombre, tipo: '', columnas: f.columnas })),
      ],
      hondo: 0,
    };
    // Al buscar las de afuera se marca cuáles no las ven.
    const leida = leidas.get(s) ?? {
      nombradas: [...conNombre(x).keys()],
      deCada: s.grupos.map((_, i) => fuentesDe(x, i)),
    };
    leidas.set(s, leida);
    const { nombradas, deCada } = leida;
    const fuentes: Fuente[] = [];
    let patron = false;
    for (let g: number | null = grupo; g !== null; ) {
      fuentes.push(...(deCada[g] ?? []));
      const suyo: Grupo | undefined = s.grupos[g];
      if (suyo?.patron) patron = true;
      g = !suyo || suyo.aislado ? null : suyo.padre;
    }
    const insertada = deCada[0]?.find((f) => f.destino);
    if (insertada && (motor === 'postgresql' || motor === 'sqlite')) {
      filas.push({ ...insertada, alias: 'excluded', nombre: 'excluded' });
    }
    return {
      ...base,
      s,
      grupo,
      antes: (s.grupos[grupo]?.piezas ?? []).filter((i) => i <= ultima),
      fuentes,
      nombradas,
      patron,
    };
  };
}
