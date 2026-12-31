import { columnasDeVista } from '../codigo/consulta.ts';
import { leerFirma } from '../codigo/firma.ts';
import { FUNCIONES, parecido } from '../codigo/palabras.ts';
import { leerTrigger } from '../codigo/trigger.ts';
import type { Campo as CampoTabla, ContenidoDiagrama, Objeto } from '../diagrama.ts';
import { guardadoOracle } from '../oracle.ts';
import {
  ARGUMENTOS,
  EXCEPCIONES_ORACLE,
  FUNCIONES_CONOCIDAS,
  GLOBALES_SQLSERVER,
  SIN_PARENTESIS_ORACLE,
  TIPOS_CONOCIDOS,
} from './conocidas.ts';
import type {
  Asignacion,
  Consulta,
  Declarada,
  Expr,
  Fuente,
  Modelo,
  Nombre,
  Seleccion,
  Sentencia,
  Tipo,
  Tramo,
} from './modelo.ts';

/**
 * Los errores de nombres y de reglas que el motor diría al crear o al ejecutar el objeto, dichos
 * como los dice él: así se explican igual que los de verdad. Ante la duda, no dice nada.
 */

export type MotorRevisado = 'sqlserver' | 'oracle';

export interface Hallazgo extends Tramo {
  mensaje: string;
}

/** Algo que el código usa y no está en el diagrama: puede estar en la base, y aquí no se sabe. */
export interface DeFuera extends Nombre {
  que: 'tabla' | 'rutina' | 'tipo';
}

/** Las columnas de algo. Nulo si no se saben. */
type Columnas = Map<string, CampoTabla | null> | null;

interface Visible {
  /** Cómo se le llama. Vacío si no se le puede nombrar. */
  alias: string;
  columnas: Columnas;
  /** Es una tabla del diagrama. */
  tabla?: string;
}

interface Ambito {
  fuentes: Visible[];
  arriba?: Ambito | undefined;
}

interface Variable {
  d: Declarada;
  /** Nulo si es algo con campos y no se sabe cuáles. Sin nada, si es un valor solo. */
  columnas?: Columnas;
  repetida?: Nombre;
}

type Variables = { suyas: Map<string, Variable>; arriba?: Variables | undefined };

const AGREGA =
  /^(COUNT|COUNT_BIG|SUM|AVG|MIN|MAX|STDEV|STDEVP|STDDEV|STDDEV_POP|STDDEV_SAMP|VAR|VARP|VARIANCE|VAR_POP|VAR_SAMP|STRING_AGG|LISTAGG|CHECKSUM_AGG|GROUPING|GROUPING_ID|APPROX_COUNT_DISTINCT|MEDIAN|COLLECT|XMLAGG|JSON_ARRAYAGG|JSON_OBJECTAGG|CORR|COVAR_POP|COVAR_SAMP)$/i;

const MAXIMO = 60;

export function revisarModelo(
  motor: MotorRevisado,
  c: ContenidoDiagrama,
  o: Objeto,
  modelo: Modelo,
): { hallazgos: Hallazgo[]; fuera: DeFuera[] } {
  const ms = motor === 'sqlserver';
  const { sql } = o;
  const hallazgos: Hallazgo[] = [];
  const fuera: DeFuera[] = [];
  const decir = (en: Tramo, deMs: string, deOr = '') => {
    const mensaje = ms ? deMs : deOr;
    if (!mensaje || en.desde < 0 || hallazgos.length >= MAXIMO) return;
    if (hallazgos.some((x) => x.desde === en.desde && x.mensaje === mensaje)) return;
    hallazgos.push({ desde: en.desde, hasta: en.hasta, mensaje });
  };
  const deFuera = (n: Nombre, que: DeFuera['que']) => {
    if (!fuera.some((x) => clave(x) === clave(n) && x.que === que)) fuera.push({ ...n, que });
  };

  /** Cómo compara los nombres el motor. */
  const clave = (n: Pick<Nombre, 'valor' | 'citado'>) =>
    ms ? n.valor.toLowerCase() : n.citado ? n.valor : n.valor.toUpperCase();
  const guardada = (nombre: string) => (ms ? nombre.toLowerCase() : guardadoOracle(nombre));

  const tablas = new Map(
    c.tablas.map((t) => [
      guardada(t.nombre),
      { t, columnas: new Map(t.campos.map((x) => [guardada(x.nombre), x])) as Columnas },
    ]),
  );
  const objetos = new Map((c.objetos ?? []).map((x) => [guardada(x.nombre), x]));
  const vistas = new Map<string, Columnas>();
  const deVista = (x: Objeto): Columnas => {
    const suya = guardada(x.nombre);
    if (!vistas.has(suya)) {
      const dadas = x.id === o.id ? null : columnasDeVista(motor, c, x);
      vistas.set(suya, dadas && new Map(dadas.map((y) => [guardada(y.nombre), null])));
    }
    return vistas.get(suya) ?? null;
  };
  /** Las tablas que crea el mismo código: `#t`. */
  const creadas = new Map<string, Columnas>();

  const lista = (n: readonly Nombre[]): Columnas => new Map(n.map((x) => [clave(x), null]));

  // ---------- las variables

  let variables: Variables = { suyas: new Map() };
  const buscarVariable = (suya: string): Variable | undefined => {
    for (let v: Variables | undefined = variables; v; v = v.arriba) {
      const x = v.suyas.get(suya);
      if (x) return x;
    }
    return undefined;
  };
  // Ya se revisó donde se declaró, con lo que recibe.
  const deCursor = ({ q }: Declarada): Columnas =>
    q ? callado(() => columnasDe(q, undefined)) : null;
  const declarar = (d: Declarada) => {
    // Su valor todavía no la puede usar.
    if (d.valor) mirar(d.valor, undefined);
    const suya = clave(d.nombre);
    const ya = variables.suyas.get(suya);
    if (ya && ms && d.clase !== 'cursor') {
      decir(
        d.nombre,
        `The variable name '${d.nombre.valor}' has already been declared. Variable names must be unique within a query batch or stored procedure.`,
      );
    }
    let columnas: Columnas | undefined;
    if (d.como) {
      const [primera, segunda] = d.como;
      const llamada = segunda ?? primera;
      const cursor = llamada && buscarVariable(clave(llamada));
      const tabla = llamada && tablas.get(clave(llamada));
      const vista = llamada && objetos.get(clave(llamada));
      columnas =
        cursor?.d.clase === 'cursor'
          ? deCursor(cursor.d)
          : (tabla?.columnas ?? (vista?.clase === 'vista' ? deVista(vista) : null));
    } else if (d.clase === 'variable' && d.q) columnas = columnasDe(d.q, undefined);
    else if (d.columnas !== undefined) columnas = d.columnas && lista(d.columnas);
    variables.suyas.set(suya, {
      d,
      ...(columnas !== undefined && { columnas }),
      ...(ya && !ms && { repetida: d.nombre }),
    });
  };
  /** Nadie la declaró, o se declaró dos veces. */
  const usarVariable = (n: Nombre, v: Variable) => {
    if (v.repetida) {
      decir(v.repetida, '', `PLS-00371: at most one declaration for '${clave(n)}' is permitted`);
    }
  };

  // ---------- los nombres de una consulta

  /** Lo que se puede leer de una fuente. */
  function visible(f: Fuente, con: Map<string, Columnas>, ambito: Ambito | undefined): Visible {
    const ultima = f.partes.at(-1);
    const alias = f.alias ? clave(f.alias) : ultima ? clave(ultima) : '';
    if (f.args) for (const x of f.args) mirar(x, ambito);
    if (f.columnas) {
      if (f.q) columnasDe(f.q, ambito);
      return { alias, columnas: lista(f.columnas) };
    }
    if (f.q) return { alias, columnas: columnasDe(f.q, ambito) };
    if (f.opaca || !ultima) {
      if (ultima && f.partes.length <= 2 && !objetos.has(clave(ultima)) && f.args) {
        deFuera(ultima, 'rutina');
      }
      return { alias, columnas: null };
    }
    const suya = clave(ultima);
    if (ms && ultima.valor.startsWith('@')) {
      const v = buscarVariable(suya);
      if (!v) decir(ultima, `Must declare the table variable "${ultima.valor}".`);
      return { alias, columnas: v?.columnas ?? null };
    }
    if (f.partes.length === 1) {
      const nombrada = con.get(suya);
      if (nombrada !== undefined) return { alias, columnas: nombrada };
      const deTrigger = filas.get(suya);
      if (ms && deTrigger !== undefined) return { alias, columnas: deTrigger };
      const temporal = creadas.get(suya);
      if (temporal !== undefined) return { alias, columnas: temporal };
    }
    if (f.partes.length > 2) return { alias, columnas: null };
    const [esquema] = f.partes;
    if (/^(sys|information_schema)$/i.test(f.partes.length > 1 ? (esquema?.valor ?? '') : '')) {
      return { alias, columnas: null };
    }
    const tabla = tablas.get(suya);
    if (tabla) return { alias, columnas: tabla.columnas, tabla: suya };
    const vista = objetos.get(suya);
    if (vista?.clase === 'vista') return { alias, columnas: deVista(vista) };
    if (!ms && suya === 'DUAL') return { alias, columnas: new Map([['DUMMY', null]]) };
    if (!/^#/.test(ultima.valor)) deFuera(ultima, 'tabla');
    return { alias, columnas: null };
  }

  type Encontrado =
    | { es: 'campo'; fuente: Visible; clave: string; de: Ambito; campo: CampoTabla | null }
    | { es: 'variable' }
    /** Ya se dijo, o no se sabe. */
    | { es: 'nada' };

  const NADA: Encontrado = { es: 'nada' };
  const invalido = (n: Nombre) => {
    decir(n, `Invalid column name '${n.valor}'.`, `ORA-00904: "${clave(n)}": invalid identifier`);
    return NADA;
  };

  /** De quién es un nombre. Si no es de nadie, lo dice. */
  function buscar(
    e: Extract<Expr, { t: 'campo' }>,
    ambito: Ambito | undefined,
    extra?: ReadonlySet<string>,
  ): Encontrado {
    const { partes } = e;
    const campo = partes.at(-1);
    const [primera] = partes;
    if (!campo || !primera) return NADA;
    const suya = clave(campo);
    if (partes.length === 1) {
      if (extra?.has(suya)) return NADA;
      let seSabe = true;
      for (let a = ambito; a; a = a.arriba) {
        const con = a.fuentes.filter((f) => f.columnas?.has(suya));
        if (con.length > 1 && a.fuentes.every((f) => f.columnas)) {
          decir(
            campo,
            `Ambiguous column name '${campo.valor}'.`,
            `ORA-00918: ${suya}: column ambiguously specified`,
          );
          return NADA;
        }
        const [fuente] = con;
        if (fuente && a.fuentes.every((f) => f === fuente || f.columnas)) {
          return {
            es: 'campo',
            fuente,
            clave: suya,
            de: a,
            campo: fuente.columnas?.get(suya) ?? null,
          };
        }
        if (a.fuentes.some((f) => !f.columnas)) seSabe = false;
      }
      if (!ms) {
        const v = buscarVariable(suya);
        if (v) {
          usarVariable(campo, v);
          return { es: 'variable' };
        }
        if (SIN_PARENTESIS_ORACLE.has(suya)) return NADA;
        // Una función sin parámetros se llama sin paréntesis.
        if (objetos.get(suya)?.clase === 'funcion' || EXCEPCIONES_ORACLE.has(suya)) return NADA;
      }
      if (!seSabe) return NADA;
      if (ms && !ambito) return invalido(campo);
      if (ambito) {
        // En Oracle puede ser una función suelta de la base, pero sin paréntesis casi nunca.
        return invalido(campo);
      }
      decir(campo, '', `PLS-00201: identifier '${suya}' must be declared`);
      return NADA;
    }
    if (/^(NEXTVAL|CURRVAL)$/i.test(campo.valor)) return NADA;
    const de = partes.at(-2) as Nombre;
    const suTabla = clave(de);
    for (let a = ambito; a; a = a.arriba) {
      const fuente = a.fuentes.find((f) => f.alias === suTabla);
      if (!fuente) continue;
      if (!fuente.columnas) return NADA;
      if (!fuente.columnas.has(suya)) {
        // Las que tiene toda fila, sin ser de la tabla.
        if (!ms && /^(ROWID|ORA_ROWSCN|OBJECT_VALUE)$/.test(suya)) return NADA;
        decir(
          campo,
          `Invalid column name '${campo.valor}'.`,
          `ORA-00904: "${suTabla}"."${suya}": invalid identifier`,
        );
        return NADA;
      }
      return {
        es: 'campo',
        fuente,
        clave: suya,
        de: a,
        campo: fuente.columnas.get(suya) ?? null,
      };
    }
    // `c.id.saldo`: un punto de más. Con un campo que es un objeto, sí puede ir.
    if (!ms && partes.length > 2) {
      const f = ambito?.fuentes.find((x) => x.alias === clave(primera));
      const columna = f?.columnas?.get(clave(partes[1] as Nombre));
      if (columna && /^(number|varchar2?|char|date|timestamp|clob|integer)/i.test(columna.tipo)) {
        decir(e, '', `ORA-00904: "${partes.map(clave).join('"."')}": invalid identifier`);
      }
      if (columna) return NADA;
    }
    if (!ms) {
      const fila = primera.valor.startsWith(':')
        ? filas.get(primera.valor.toUpperCase())
        : undefined;
      if (primera.valor.startsWith(':')) {
        if (!conFilas) return NADA;
        if (fila === undefined || (fila && !fila.has(suya))) {
          decir(
            e,
            '',
            `PLS-00049: bad bind variable '${primera.valor.slice(1).toUpperCase()}.${suya}'`,
          );
        }
        return NADA;
      }
      const v = buscarVariable(clave(primera));
      if (v) {
        usarVariable(primera, v);
        if (partes.length === 2 && v.columnas && !v.columnas.has(suya)) {
          decir(campo, '', `PLS-00302: component '${suya}' must be declared`);
        }
        return { es: 'variable' };
      }
      if (modelo.clase === 'trigger' && /^(NEW|OLD)$/i.test(primera.valor) && partes.length === 2) {
        decir(e, '', `PLS-00201: identifier '${clave(primera)}.${suya}' must be declared`);
        return NADA;
      }
      // `paquete.constante` y `esquema.funcion`: no se sabe.
      if (!ambito?.fuentes.length || /^(SQL|STANDARD|SYS)$/i.test(primera.valor)) return NADA;
      const deCampo = ambito.fuentes.some((f) => f.columnas?.has(suTabla));
      if (primera.valor.includes('_') && !deCampo) return NADA;
      if (objetos.has(suTabla) || partes.length > 2) return NADA;
      if (ambito && algunaOpaca(ambito) && !tablas.has(suTabla)) return NADA;
      decir(e, '', `ORA-00904: "${suTabla}"."${suya}": invalid identifier`);
      return NADA;
    }
    if (partes.length > 2 && !tablas.has(suTabla)) return NADA;
    decir(
      e,
      `The multi-part identifier "${partes.map((x) => x.valor).join('.')}" could not be bound.`,
    );
    return NADA;
  }
  const algunaOpaca = (a: Ambito | undefined): boolean =>
    !!a && (a.fuentes.some((f) => !f.alias) || algunaOpaca(a.arriba));

  /** Revisa los nombres de una expresión, con todo lo de adentro. */
  function mirar(e: Expr, ambito: Ambito | undefined, extra?: ReadonlySet<string>): void {
    switch (e.t) {
      case 'campo':
        buscar(e, ambito, extra);
        return;
      case 'variable': {
        const n = { ...e, valor: e.nombre };
        if (!ms || GLOBALES_SQLSERVER.has(e.nombre.toUpperCase())) return;
        if (!buscarVariable(clave(n))) decir(e, `Must declare the scalar variable "${e.nombre}".`);
        return;
      }
      case 'funcion':
        funcion(e, !!ambito);
        for (const x of e.args) mirar(x, ambito, extra);
        return;
      case 'subconsulta': {
        if (!ms && !ambito) {
          decir(
            e,
            '',
            'PLS-00103: Encountered the symbol "SELECT" when expecting one of the following:',
          );
        }
        const n = contar(e.q);
        columnasDe(e.q, ambito);
        if (ms && !e.existe && n !== null && n > 1) {
          decir(
            e.q.partes[0]?.campos[1] ?? e,
            'Only one expression can be specified in the select list when the subquery is not introduced with EXISTS.',
          );
        }
        return;
      }
      case 'operacion':
        for (const x of e.hijos) mirar(x, ambito, extra);
        return;
    }
  }

  function funcion(e: Extract<Expr, { t: 'funcion' }>, enConsulta: boolean): void {
    const ultima = e.partes.at(-1);
    if (!ultima || e.metodo) return;
    const suya = clave(ultima);
    const arriba = ultima.valor.toUpperCase();
    const suyo = objetos.get(suya);
    if (e.partes.length === 1 && e.cuantos !== undefined) {
      const admite = ARGUMENTOS[motor].get(arriba);
      const suyaPropia = !ms && (suyo || buscarVariable(suya));
      if (admite && !suyaPropia && (e.cuantos < admite[0] || e.cuantos > admite[1])) {
        const cuantos = admite[0] === admite[1] ? admite[0] : admite.join(' to ');
        decir(
          ultima,
          `The ${ultima.valor.toLowerCase()} function requires ${cuantos} argument(s).`,
          'ORA-00909: invalid number of arguments',
        );
      }
    }
    if (ms) {
      if (e.partes.length === 1) {
        if (!FUNCIONES_CONOCIDAS.sqlserver.has(arriba) && !/^\$|^@/.test(ultima.valor)) {
          decir(ultima, `'${ultima.valor}' is not a recognized built-in function name.`);
        }
        if (modelo.clase === 'funcion' && /^(NEWID|RAND|NEWSEQUENTIALID)$/.test(arriba)) {
          decir(
            ultima,
            `Invalid use of a side-effecting operator '${ultima.valor.toLowerCase()}' within a function.`,
          );
        }
        return;
      }
      if (e.partes.length > 2) return;
      if (suyo && suyo.clase !== 'vista') cantidad(ultima, suyo, e.args.length);
      else if (!suyo) deFuera(ultima, 'rutina');
      return;
    }
    if (e.partes.length > 1) {
      const v = buscarVariable(clave(e.partes[0] as Nombre));
      if (v || e.partes.length > 2) return;
      if (suyo && suyo.clase !== 'vista') cantidad(ultima, suyo, e.args.length);
      return;
    }
    const v = buscarVariable(suya);
    if (v) {
      usarVariable(ultima, v);
      return;
    }
    if (suyo) {
      if (suyo.clase !== 'vista') cantidad(ultima, suyo, e.args.length);
      return;
    }
    if (FUNCIONES_CONOCIDAS.oracle.has(arriba)) return;
    // Una mal escrita, o de otro motor. Si no se parece a ninguna, puede estar en la base.
    if (parecido(arriba, FUNCIONES.oracle) || deOtro(arriba)) {
      decir(
        ultima,
        '',
        enConsulta
          ? `ORA-00904: "${suya}": invalid identifier`
          : `PLS-00201: identifier '${suya}' must be declared`,
      );
    } else deFuera(ultima, 'rutina');
  }
  const deOtro = (x: string) =>
    FUNCIONES_CONOCIDAS.sqlserver.has(x) ||
    /^(IF|IFNULL|NOW|DATE_FORMAT|CURDATE|LEN|ISNULL)$/.test(x);

  /** Si recibe los que le dan. En SQL Server, una función no puede dejar ninguno sin decir. */
  function cantidad(en: Nombre, suyo: Objeto, dados: number): void {
    const firma = leerFirma(motor, suyo.sql, suyo.clase);
    if (!firma) return;
    const pide = firma.parametros.filter((p) => p.nombre);
    const necesita = pide.filter((p) => ms || !p.opcional).length;
    if (dados > pide.length) {
      decir(
        en,
        `Procedure or function ${suyo.nombre} has too many arguments specified.`,
        `PLS-00306: wrong number or types of arguments in call to '${clave(en)}'`,
      );
    } else if (dados < necesita) {
      decir(
        en,
        `An insufficient number of arguments were supplied for the procedure or function ${suyo.nombre}.`,
        `PLS-00306: wrong number or types of arguments in call to '${clave(en)}'`,
      );
    }
  }

  // ---------- las consultas

  type Dentro = { con: Map<string, Columnas>; ambito: Ambito | undefined };
  /** Las consultas con nombre que se ven donde se está leyendo. */
  let conNombre = new Map<string, Columnas>();

  /** Cuántos campos da. Nulo si no se sabe. */
  const cuantos = new WeakMap<Consulta, number | null>();
  const contar = (q: Consulta) => {
    if (!cuantos.has(q)) columnasDe(q, undefined, true);
    return cuantos.get(q) ?? null;
  };

  /** Dónde está lo que da una consulta, para saber qué reglas le tocan. */
  type Uso = 'vista' | 'derivada' | 'suelta';

  /** Revisa una consulta, y dice qué columnas da. */
  function columnasDe(q: Consulta, ambito: Ambito | undefined, soloContar = false): Columnas {
    // Al contar no se dice nada, ni se revisa dos veces.
    if (soloContar) {
      const [antes, afuera] = [hallazgos.length, fuera.length];
      const dadas = consulta(q, ambito, 'suelta');
      hallazgos.length = antes;
      fuera.length = afuera;
      return dadas;
    }
    return consulta(q, ambito, 'suelta');
  }

  function consulta(
    q: Consulta,
    ambito: Ambito | undefined,
    uso: Uso,
    propias?: Nombre[],
  ): Columnas {
    const antes = conNombre;
    conNombre = new Map(conNombre);
    nombradas(q.con, ambito);
    const { con }: Dentro = { con: conNombre, ambito };
    let primeras: Columnas = null;
    let cuenta: number | null = null;
    let seSabe = true;
    q.partes.forEach((s, i) => {
      const unica = q.partes.length === 1;
      // Los nombres los pone la primera de un UNION.
      const { columnas, n } = seleccion(
        s,
        con,
        ambito,
        unica ? q.orden : [],
        i || q.texto ? 'suelta' : uso,
        propias,
      );
      if (i === 0) {
        primeras = columnas;
        cuenta = n;
      } else if (n !== null && cuenta !== null && n !== cuenta && seSabe) {
        seSabe = false;
        decir(
          s,
          'All queries combined using a UNION, INTERSECT or EXCEPT operator must have an equal number of expressions in their target lists.',
          'ORA-01789: query block has incorrect number of result columns',
        );
      }
    });
    if (ms && q.orden.length && !q.limitada && uso !== 'suelta') {
      decir(
        q.orden[0] as Expr,
        'The ORDER BY clause is invalid in views, inline functions, derived tables, subqueries, and common table expressions, unless TOP, OFFSET or FOR XML is also specified.',
      );
    }
    cuantos.set(q, q.texto ? 1 : cuenta);
    conNombre = antes;
    return q.texto ? null : primeras;
  }
  function nombradas(con: Consulta['con'], ambito: Ambito | undefined): void {
    for (const x of con) {
      const suya = clave(x.nombre);
      // Se puede nombrar a sí misma: mientras se lee, no se sabe qué da.
      conNombre.set(suya, x.columnas.length ? lista(x.columnas) : null);
      const dadas = consulta(x.q, ambito, 'derivada', x.columnas);
      conNombre.set(suya, x.columnas.length ? lista(x.columnas) : dadas);
    }
  }

  /** Dos tablas de un FROM no se pueden llamar igual. */
  function mismoNombre(escritas: readonly Fuente[], leidas: readonly Visible[]): void {
    if (!ms) return;
    escritas.forEach((f, i) => {
      const suya = leidas[i]?.alias;
      const otra = suya ? leidas.findIndex((x) => x.alias === suya) : i;
      // Con esquemas distintos no son la misma.
      if (otra < i && (f.alias ?? f.partes.length === 1) && escritas[otra]?.partes.length !== 2) {
        const nombre = f.alias?.valor ?? f.partes.at(-1)?.valor ?? '';
        decir(
          f.alias ?? f,
          `The objects "${nombre}" and "${nombre}" in the FROM clause have the same exposed names. Use correlation names to distinguish them.`,
        );
      }
    });
  }

  function seleccion(
    s: Seleccion,
    con: Map<string, Columnas>,
    arriba: Ambito | undefined,
    orden: Expr[],
    uso: Uso,
    propias: Nombre[] | undefined,
  ): { columnas: Columnas; n: number | null } {
    const ambito: Ambito = { fuentes: [], arriba };
    for (const f of s.fuentes) {
      const deAntes: Ambito | undefined =
        f.lateral || f.args ? { ...ambito, fuentes: [...ambito.fuentes] } : arriba;
      if (f.q && !f.columnas) {
        const suya = f.alias ? clave(f.alias) : '';
        ambito.fuentes.push({ alias: suya, columnas: consulta(f.q, deAntes, 'derivada') });
      } else ambito.fuentes.push(visible(f, con, deAntes));
    }
    mismoNombre(s.fuentes, ambito.fuentes);
    if (s.rara) return { columnas: null, n: null };

    // Lo que da, para saber cuántas son y cómo se llaman.
    const dadas: { nombre: Nombre | null; en: Tramo; campo: CampoTabla | null }[] = [];
    let seSabe = true;
    const alias = new Set<string>();
    for (const x of s.campos) {
      if (x.expr.t === 'estrella') {
        const { de } = x.expr;
        const suyas = ambito.fuentes.filter((f) => !de || f.alias === clave(de));
        if (de && !suyas.length && ambito.fuentes.length && !algunaOpaca(ambito)) {
          decir(
            x,
            `The column prefix '${de.valor}' does not match with a table name or alias name used in the query.`,
            `ORA-00904: "${clave(de)}": invalid identifier`,
          );
        }
        if (!suyas.length || suyas.some((f) => !f.columnas)) seSabe = false;
        for (const f of suyas) {
          for (const [suya, campo] of f.columnas ?? []) {
            dadas.push({ nombre: { valor: suya, citado: true, ...tramoDe(x) }, en: x, campo });
          }
        }
        continue;
      }
      const dado = x.expr.t === 'campo' ? buscar(x.expr, ambito) : NADA;
      if (x.expr.t !== 'campo') mirar(x.expr, ambito);
      if (x.asigna) {
        const v = { ...x.expr, t: 'variable' as const, nombre: x.asigna };
        mirar({ ...v, desde: x.desde, hasta: x.desde + x.asigna.length }, undefined);
      }
      const nombre =
        x.alias ?? (x.expr.t === 'campo' && !x.asigna ? (x.expr.partes.at(-1) ?? null) : null);
      if (x.alias) alias.add(clave(x.alias));
      dadas.push({ nombre, en: x, campo: dado.es === 'campo' ? dado.campo : null });
    }

    for (const x of [...s.uniones, ...s.donde]) {
      mirar(x, ambito);
      sinAgregar(x, ambito);
    }
    for (const x of s.grupo ?? []) mirar(x, ambito, ms ? undefined : alias);
    for (const x of s.teniendo) mirar(x, ambito, ms ? undefined : alias);
    for (const x of orden) {
      const ordena = x.t === 'campo' && x.partes.length === 1 ? x.partes[0] : undefined;
      const iguales =
        ordena &&
        s.campos.filter((y) => {
          const suyo = y.alias ?? (y.expr.t === 'campo' ? y.expr.partes.at(-1) : undefined);
          return suyo && clave(suyo) === clave(ordena);
        });
      if (ms && ordena && iguales && iguales.length > 1) {
        decir(ordena, `Ambiguous column name '${ordena.valor}'.`);
      }
      mirar(
        x,
        ambito,
        new Set([...alias, ...dadas.flatMap((y) => (y.nombre ? [clave(y.nombre)] : []))]),
      );
      const partes = x.t === 'operacion' ? x.hijos : [x];
      for (const y of partes) {
        if (y.t !== 'valor' || y.clase !== 'numero' || !seSabe) continue;
        const n = Number(sql.slice(y.desde, y.hasta));
        if (Number.isInteger(n) && (n < 1 || n > dadas.length)) {
          decir(
            y,
            `The ORDER BY position number ${n} is out of range of the number of items in the select list.`,
            `ORA-01785: ORDER BY item must be the number of a SELECT-list expression`,
          );
        }
      }
    }
    for (const x of s.destinos ?? []) destino(x);
    agrupada(s, ambito, orden, alias);

    // Los nombres de lo que da una vista o una subconsulta.
    if (uso !== 'suelta' && !propias?.length) {
      dadas.forEach((x, i) => {
        if (x.nombre) return;
        if (ms) {
          decir(
            x.en,
            `Create View or Function failed because no column name was specified for column ${i + 1}.`,
          );
        } else if (uso === 'vista') {
          decir(x.en, '', 'ORA-00998: must name this expression with a column alias');
        }
      });
      const vistos = new Set<string>();
      for (const x of dadas) {
        if (!x.nombre) continue;
        const suya = clave(x.nombre);
        if (vistos.has(suya) && (ms || uso === 'vista')) {
          decir(
            x.en,
            `Column names in each view or function must be unique. Column name '${x.nombre.valor}' in view or function '${o.nombre}' is specified more than once.`,
            'ORA-00957: duplicate column name',
          );
          break;
        }
        vistos.add(suya);
      }
    }
    if (propias?.length && seSabe && propias.length !== dadas.length) {
      decir(
        s,
        dadas.length > propias.length
          ? `'${o.nombre}' has more columns than were specified in the column list.`
          : `'${o.nombre}' has fewer columns than were specified in the column list.`,
        'ORA-01730: invalid number of column names specified',
      );
    }
    const n = seSabe ? dadas.length : null;
    const { destinos } = s;
    if (!ms && destinos?.length && n !== null) guarda(destinos, n, s, 'INTO');
    if (s.crea) {
      creadas.set(
        clave(s.crea),
        seSabe
          ? new Map(dadas.flatMap((x) => (x.nombre ? [[clave(x.nombre), x.campo]] : [])))
          : null,
      );
    }
    if (ms && s.campos.some((x) => x.asigna)) {
      const suelto = s.campos.find((x) => !x.asigna);
      if (suelto) {
        decir(
          suelto,
          'A SELECT statement that assigns a value to a variable must not be combined with data-retrieval operations.',
        );
      }
    }
    return {
      columnas: seSabe
        ? new Map(dadas.flatMap((x) => (x.nombre ? [[clave(x.nombre), x.campo]] : [])))
        : null,
      n,
    };
  }
  const tramoDe = ({ desde, hasta }: Tramo): Tramo => ({ desde, hasta });

  /** Si lo que da una consulta cabe en las variables donde se guarda. */
  function guarda(destinos: Expr[], n: number, en: Tramo, que: 'INTO' | 'FETCH'): void {
    const deFila = destinos.some((x) => {
      if (x.t !== 'campo') return x.t !== 'variable';
      if (x.partes.length > 1) return false;
      const v = buscarVariable(clave(x.partes[0] as Nombre));
      return !v || v.columnas !== undefined;
    });
    if (deFila || destinos.length === n) return;
    decir(
      destinos[0] ?? en,
      'Cursorfetch: The number of variables declared in the INTO list must match that of selected columns.',
      que === 'FETCH'
        ? 'PLS-00394: wrong number of values in the INTO list of a FETCH statement'
        : destinos.length > n
          ? 'PL/SQL: ORA-00913: too many values'
          : 'PL/SQL: ORA-00947: not enough values',
    );
  }

  /** COUNT, SUM y las demás no van en un WHERE. */
  function sinAgregar(e: Expr, ambito: Ambito): void {
    if (e.t === 'operacion') {
      for (const x of e.hijos) sinAgregar(x, ambito);
      return;
    }
    if (e.t !== 'funcion') return;
    const nombre = e.partes.length === 1 ? (e.partes[0]?.valor ?? '') : '';
    if (e.ventana) {
      decir(
        e,
        'Windowed functions can only appear in the SELECT or ORDER BY clauses.',
        'ORA-30483: window functions are not allowed here',
      );
      return;
    }
    if (!AGREGA.test(nombre) || e.metodo) {
      for (const x of e.args) sinAgregar(x, ambito);
      return;
    }
    // Una de los campos de afuera sí se puede: es de la consulta que la contiene.
    const afuera = e.args.some(
      (x) =>
        x.t === 'campo' && callado(() => buscar(x, ambito)).es === 'campo' && deAfuera(x, ambito),
    );
    if (afuera) return;
    decir(
      e,
      'An aggregate may not appear in the WHERE clause unless it is in a subquery contained in a HAVING clause or a select list, and the column being aggregated is an outer reference.',
      'ORA-00934: group function is not allowed here',
    );
  }
  function callado<T>(hacer: () => T): T {
    const [antes, afuera] = [hallazgos.length, fuera.length];
    const x = hacer();
    hallazgos.length = antes;
    fuera.length = afuera;
    return x;
  }
  const deAfuera = (e: Extract<Expr, { t: 'campo' }>, ambito: Ambito) => {
    const x = callado(() => buscar(e, ambito));
    return x.es === 'campo' && x.de !== ambito;
  };

  /** Los espacios y las mayúsculas no cambian una expresión. */
  const igualada = (e: Tramo) =>
    sql
      .slice(e.desde, e.hasta)
      .split(/('(?:[^']|'')*')/)
      .map((x, i) => (i % 2 ? x : x.replace(/\s+/g, '').toLowerCase()))
      .join('');

  /** Un campo suelto junto a COUNT, SUM y las demás va en el GROUP BY. */
  function agrupada(s: Seleccion, ambito: Ambito, orden: Expr[], alias: ReadonlySet<string>): void {
    const usa = (e: Expr): boolean =>
      e.t === 'funcion'
        ? (!e.ventana && e.partes.length === 1 && AGREGA.test(e.partes[0]?.valor ?? '')) ||
          e.args.some(usa)
        : e.t === 'operacion' && e.hijos.some(usa);
    const suyos = [...s.campos.map((x) => x.expr), ...s.teniendo];
    if (!s.grupo && !s.teniendo.length && !suyos.some(usa)) return;
    const textos = new Set((s.grupo ?? []).map(igualada));
    const campos = new Set<string>();
    const sueltos = new Set<string>();
    const agrupar = (e: Expr) => {
      if (e.t === 'campo') {
        const x = callado(() => buscar(e, ambito));
        if (x.es === 'campo') campos.add(`${x.fuente.alias}.${x.clave}`);
        const ultima = e.partes.at(-1);
        if (ultima) sueltos.add(clave(ultima));
      } else if (e.t === 'operacion' && /tuple|rollup|cube|grouping|group_by/i.test(e.op)) {
        for (const x of e.hijos) {
          agrupar(x);
          textos.add(igualada(x));
        }
      }
    };
    for (const x of s.grupo ?? []) agrupar(x);
    // GROUP BY con el alias de un campo: lo que ese alias nombra.
    for (const x of s.campos)
      if (x.alias && sueltos.has(clave(x.alias)) && !ms) textos.add(igualada(x.expr));
    let dicho = false;
    const ver = (e: Expr): void => {
      if (dicho || textos.has(igualada(e))) return;
      if (e.t === 'funcion') {
        if (!e.ventana && e.partes.length === 1 && AGREGA.test(e.partes[0]?.valor ?? '')) return;
        for (const x of e.args) ver(x);
      } else if (e.t === 'operacion') for (const x of e.hijos) ver(x);
      else if (e.t === 'campo') {
        const x = callado(() => buscar(e, ambito));
        if (x.es !== 'campo' || x.de !== ambito) return;
        if (campos.has(`${x.fuente.alias}.${x.clave}`)) return;
        dicho = true;
        decir(
          e,
          `Column '${x.fuente.alias}.${x.clave}' is invalid in the select list because it is not contained in either an aggregate function or the GROUP BY clause.`,
          s.grupo
            ? `ORA-00979: "${x.clave}": must appear in the GROUP BY clause or be used in an aggregate function`
            : 'ORA-00937: not a single-group group function',
        );
      } else if (e.t === 'estrella' && s.fuentes.length) {
        const de = e.de && clave(e.de);
        const suyas = ambito.fuentes.filter((f) => !de || f.alias === de);
        const falta = suyas.some((f) =>
          [...(f.columnas?.keys() ?? [])].some((y) => !campos.has(`${f.alias}.${y}`)),
        );
        if (!falta) return;
        dicho = true;
        decir(
          e,
          `Column '*' is invalid in the select list because it is not contained in either an aggregate function or the GROUP BY clause.`,
          s.grupo
            ? 'ORA-00979: not a GROUP BY expression'
            : 'ORA-00937: not a single-group group function',
        );
      }
    };
    for (const x of suyos) ver(x);
    for (const x of orden) {
      const partes = x.t === 'operacion' ? x.hijos : [x];
      for (const y of partes) {
        const nombrado =
          y.t === 'campo' && y.partes.length === 1 && alias.has(clave(y.partes[0] as Nombre));
        if (!nombrado) ver(y);
      }
    }
  }

  // ---------- las sentencias

  /** `NEW` y `OLD`, o `inserted` y `deleted`. */
  const filas = new Map<string, Columnas>();
  const trigger = modelo.clase === 'trigger' ? leerTrigger(motor, sql) : null;
  // Con otros nombres para las filas, no se revisan.
  const conFilas = !ms && !!trigger && !/\bCOMPOUND\s+TRIGGER\b/i.test(sql);
  const llamadas = [modelo.filas?.nueva, modelo.filas?.vieja].map((x, i) =>
    x ? clave(x) : i ? 'OLD' : 'NEW',
  );
  if (trigger) {
    const suya = guardada(trigger.tabla);
    const vista = objetos.get(suya);
    const columnas =
      tablas.get(suya)?.columnas ?? (vista?.clase === 'vista' ? deVista(vista) : null);
    if (ms) {
      filas.set('inserted', columnas);
      filas.set('deleted', columnas);
    } else if (/\bEACH\s+ROW\b/i.test(sql) || /\bINSTEAD\s+OF\b/i.test(sql)) {
      for (const x of llamadas) filas.set(`:${x}`, columnas);
    }
  }

  /** Donde se guarda un valor: tiene que ser una variable que se pueda cambiar. */
  function destino(e: Expr): void {
    if (e.t === 'variable') {
      mirar(e, undefined);
      return;
    }
    if (ms || e.t !== 'campo') {
      if (e.t === 'operacion') for (const x of e.hijos) destino(x);
      return;
    }
    const primera = e.partes[0] as Nombre;
    if (primera.valor.startsWith(':')) {
      buscar(e, undefined);
      if (!conFilas || !trigger) return;
      if (primera.valor.slice(1).toUpperCase() === llamadas[1]) {
        decir(e, '', 'ORA-04085: cannot change the value of an OLD reference variable');
      } else if (trigger.momento === 'AFTER') {
        decir(e, '', 'ORA-04084: cannot change NEW values for this trigger type');
      }
      return;
    }
    const v = buscarVariable(clave(primera));
    if (!v) {
      if (e.partes.length === 1) {
        decir(e, '', `PLS-00201: identifier '${clave(primera)}' must be declared`);
      } else buscar(e, undefined);
      return;
    }
    buscar(e, undefined);
    if (v.d.fija) {
      decir(
        e,
        '',
        `PLS-00363: expression '${clave(primera)}' cannot be used as an assignment target`,
      );
    }
  }

  function sentencias(todas: readonly Sentencia[], de: Modelo['clase']): void {
    for (const s of todas) sentencia(s, de);
  }

  const enFuncion = (s: Tramo, que: string, tabla?: Fuente) => {
    if (!ms || modelo.clase !== 'funcion') return;
    if (tabla?.partes[0]?.valor.startsWith('@')) return;
    decir(s, `Invalid use of a side-effecting operator '${que}' within a function.`);
  };

  function sentencia(s: Sentencia, de: Modelo['clase']): void {
    switch (s.t) {
      case 'bloque': {
        // En SQL Server, lo que se declara en un BEGIN vale hasta el final.
        if (!ms) variables = { suyas: new Map(), arriba: variables };
        for (const d of s.declara) {
          declarar(d);
          if (d.q && d.clase === 'cursor') {
            const antes = variables;
            if (d.recibe?.length) {
              variables = { suyas: new Map(), arriba: variables };
              for (const x of d.recibe) declarar(x);
            }
            columnasDe(d.q, undefined);
            variables = antes;
          }
        }
        sentencias(s.dentro, s.de ?? de);
        if (!ms && variables.arriba) variables = variables.arriba;
        return;
      }
      case 'consulta': {
        columnasDe(s.q, undefined);
        const [primera] = s.q.partes;
        if (!primera || s.q.ciclo) return;
        if (
          ms &&
          modelo.clase === 'funcion' &&
          !primera.crea &&
          !primera.campos.some((x) => x.asigna)
        ) {
          decir(s, 'Select statements included within a function cannot return data to a client.');
        }
        return;
      }
      case 'asignar':
        if (s.valor) mirar(s.valor, undefined);
        destino(s.destino);
        return;
      case 'otra':
        if (/^(PRINT|RAISEERROR|RAISERROR|THROW|TRUNCATETABLE)$/.test(s.que)) {
          enFuncion(s, s.que === 'RAISEERROR' ? 'RAISERROR' : s.que.replace('TABLE', ' TABLE'));
        }
        // `WHEN (NEW.x > 1)` va sin los dos puntos.
        if (s.que === 'WHEN' && conFilas) {
          const nuevas = [...filas].map(([x, columnas]) => ({ alias: x.slice(1), columnas }));
          for (const x of s.valores) mirar(x, { fuentes: nuevas });
          return;
        }
        for (const x of s.valores) mirar(x, undefined);
        if (ms && s.que === 'PRINT') sinSubconsulta(s.valores);
        if (ms && s.que === 'THROW') {
          const n = numero(s.valores[0]);
          if (n !== null && n < 50000) {
            decir(
              s.valores[0] as Expr,
              `Error number ${n} in the THROW statement is outside the valid range. Specify an error number in the valid range of 50000 to 2147483647.`,
            );
          }
        }
        sentencias(s.dentro, de);
        return;
      case 'devolver':
        if (s.valor) mirar(s.valor, undefined);
        devolver(s, de);
        return;
      case 'lanzar': {
        const suya = clave(s.nombre);
        if (!buscarVariable(suya) && !EXCEPCIONES_ORACLE.has(suya)) {
          decir(s.nombre, '', `PLS-00201: identifier '${suya}' must be declared`);
        }
        return;
      }
      case 'crear':
        creadas.set(clave(s.tabla), s.columnas && lista(s.columnas));
        if (ms && modelo.clase === 'funcion') {
          decir(s.tabla, 'Cannot access temporary tables from within a function.');
        }
        return;
      case 'dinamica':
        for (const x of s.valores) mirar(x, undefined);
        for (const x of s.destinos) destino(x);
        return;
      case 'cursor': {
        for (const x of s.args) mirar(x, undefined);
        for (const x of s.destinos) destino(x);
        const v = buscarVariable(clave(s.nombre));
        if (!v) {
          decir(
            s.nombre,
            `A cursor with the name '${s.nombre.valor}' does not exist.`,
            `PLS-00201: identifier '${clave(s.nombre)}' must be declared`,
          );
          return;
        }
        const n = v.d.q ? contar(v.d.q) : null;
        if (n !== null && s.destinos.length) guarda(s.destinos, n, s, 'FETCH');
        return;
      }
      case 'llamar':
        llamar(s);
        return;
      case 'insertar':
        conCte(s.con, () => insertar(s));
        return;
      case 'actualizar':
      case 'borrar':
        conCte(s.con, () => cambiar(s));
        return;
      case 'mezclar':
        conCte(s.con, () => mezclar(s));
        return;
    }
  }
  /** PRINT solo recibe un valor, y EXEC lo mismo. */
  function sinSubconsulta(valores: readonly Expr[]): void {
    for (const x of valores) {
      if (x.t === 'subconsulta') {
        decir(
          x,
          'Subqueries are not allowed in this context. Only scalar expressions are allowed.',
        );
      } else if (x.t === 'operacion') sinSubconsulta(x.hijos);
      else if (x.t === 'funcion') sinSubconsulta(x.args);
    }
  }
  function conCte(con: Consulta['con'], hacer: () => void): void {
    const antes = conNombre;
    conNombre = new Map(conNombre);
    nombradas(con, undefined);
    hacer();
    conNombre = antes;
  }

  function devolver(s: Extract<Sentencia, { t: 'devolver' }>, de: Modelo['clase']): void {
    if (ms) {
      const deTabla = de === 'funcion' && !!modelo.devuelve?.filas;
      if (s.valor && (deTabla || de === 'trigger')) {
        decir(s, 'A RETURN statement with a return value cannot be used in this context.');
      } else if (!s.valor && de === 'funcion' && !deTabla) {
        decir(s, 'RETURN statements in scalar valued functions must include an argument.');
      }
      return;
    }
    if (s.valor && de !== 'funcion') {
      decir(s, '', 'PLS-00372: In a procedure, RETURN statement cannot contain an expression');
    } else if (!s.valor && de === 'funcion' && !modelo.devuelve?.filas) {
      decir(s, '', 'PLS-00503: RETURN <value> statement required for this return from function');
    }
  }

  /** El valor de un número escrito tal cual. */
  const numero = (e: Expr | undefined): number | null => {
    const n = e ? Number(sql.slice(e.desde, e.hasta).replace(/\s/g, '') || 'x') : Number.NaN;
    return Number.isNaN(n) ? null : n;
  };

  function llamar(s: Extract<Sentencia, { t: 'llamar' }>): void {
    for (const x of s.args) mirar(x.valor, undefined);
    const ultima = s.partes.at(-1);
    if (!ultima || s.partes.length > 2) return;
    const suya = clave(ultima);
    const suyo = objetos.get(suya);
    if (!ms) {
      if (s.partes.length > 1 && !suyo) return;
      const v = buscarVariable(suya);
      if (v) {
        usarVariable(ultima, v);
        return;
      }
      if (!suyo || suyo.clase === 'vista') {
        const arriba = ultima.valor.toUpperCase();
        if (arriba === 'RAISE_APPLICATION_ERROR') {
          const n = numero(s.args[0]?.valor);
          if (n !== null && (n > -20000 || n < -20999)) {
            decir(
              ultima,
              '',
              `ORA-21000: error number argument to raise_application_error of ${n} is out of range`,
            );
          }
          return;
        }
        if (FUNCIONES_CONOCIDAS.oracle.has(arriba)) return;
        if (
          /^(PUT_LINE|PRINT|PUT|SLEEP)$/.test(arriba) ||
          parecido(arriba, ['RAISE_APPLICATION_ERROR'])
        ) {
          decir(ultima, '', `PLS-00201: identifier '${suya}' must be declared`);
        } else deFuera(ultima, 'rutina');
        return;
      }
    } else if (!suyo || suyo.clase === 'vista') {
      if (!/^(sp|xp)_/i.test(ultima.valor)) deFuera(ultima, 'rutina');
      return;
    }
    if (!suyo) return;
    const firma = leerFirma(motor, suyo.sql, suyo.clase);
    if (!firma) return;
    const pide = firma.parametros.filter((p) => p.nombre);
    const nombrados = s.args.flatMap((x) => (x.nombre ? [x.nombre.toLowerCase()] : []));
    if (s.args.length > pide.length) {
      decir(
        ultima,
        `Procedure or function ${suyo.nombre} has too many arguments specified.`,
        `PLS-00306: wrong number or types of arguments in call to '${suya}'`,
      );
      return;
    }
    const raro = nombrados.find((x) => !pide.some((p) => p.escrito.toLowerCase() === x));
    if (raro) {
      decir(
        ultima,
        `${raro} is not a parameter for procedure ${suyo.nombre}.`,
        `PLS-00306: wrong number or types of arguments in call to '${suya}'`,
      );
      return;
    }
    const sueltos = s.args.length - nombrados.length;
    const falta = pide.find(
      (p, i) => i >= sueltos && !p.opcional && !nombrados.includes(p.escrito.toLowerCase()),
    );
    if (falta) {
      decir(
        ultima,
        `Procedure or function '${suyo.nombre}' expects parameter '${falta.escrito}', which was not supplied.`,
        `PLS-00306: wrong number or types of arguments in call to '${suya}'`,
      );
    }
  }

  /** Los campos que se nombran al guardar tienen que ser de la tabla. */
  function deTabla(nombres: readonly Nombre[], f: Visible): void {
    const vistos = new Set<string>();
    for (const x of nombres) {
      const suya = clave(x);
      if (vistos.has(suya)) {
        decir(
          x,
          `The column name '${x.valor}' is specified more than once in the SET clause or column list of an INSERT. A column cannot be assigned more than one value in the same clause.`,
          'ORA-00957: duplicate column name',
        );
      }
      vistos.add(suya);
      if (f.columnas && !f.columnas.has(suya)) invalido(x);
    }
  }
  const suTabla = (f: Visible) => (f.tabla ? tablas.get(f.tabla)?.t : undefined);

  function insertar(s: Extract<Sentencia, { t: 'insertar' }>): void {
    enFuncion(s, 'INSERT', s.tabla);
    const f = visible(s.tabla, new Map(), undefined);
    if (s.columnas) deTabla(s.columnas, f);
    const dadas = s.q ? columnasDe(s.q, undefined) && contar(s.q) : null;
    for (const x of s.filas) for (const y of x) mirar(y, { fuentes: [] });
    salida(s.salida, f, ['inserted']);
    for (const x of s.destinos) destino(x);
    const t = suTabla(f);
    // Sin decir los campos, el número que pone el motor no se cuenta.
    const propias = t?.campos.filter((x) => !(ms && x.autoincremento)).length;
    const pide = s.columnas?.length ?? (t ? propias : f.columnas?.size);
    if (pide !== undefined) {
      const mala = s.filas.find((x) => x.length !== pide);
      if (mala) {
        const menos = mala.length < pide;
        decir(
          { desde: mala[0]?.desde ?? s.desde, hasta: mala.at(-1)?.hasta ?? s.hasta },
          s.columnas
            ? `There are ${menos ? 'more' : 'fewer'} columns in the INSERT statement than values specified in the VALUES clause. The number of values in the VALUES clause must match the number of columns specified in the INSERT statement.`
            : 'Column name or number of supplied values does not match table definition.',
          `PL/SQL: ORA-${menos ? '00947: not enough' : '00913: too many'} values`,
        );
      } else if (s.q && dadas !== null && dadas !== pide) {
        decir(
          s.q,
          s.columnas
            ? `The select list for the INSERT statement contains ${dadas < pide ? 'fewer' : 'more'} items than the insert list. The number of SELECT values must match the number of INSERT columns.`
            : 'Column name or number of supplied values does not match table definition.',
          `PL/SQL: ORA-${dadas < pide ? '00947: not enough' : '00913: too many'} values`,
        );
      }
    }
    if (ms && t && s.columnas && !/IDENTITY_INSERT/i.test(sql)) {
      const numero = t.campos.find((x) => x.autoincremento);
      const puesto = numero && s.columnas.find((x) => clave(x) === guardada(numero.nombre));
      if (puesto && !conEnVezDe(t.nombre)) {
        decir(
          puesto,
          `Cannot insert explicit value for identity column in table '${t.nombre}' when IDENTITY_INSERT is set to OFF.`,
        );
      }
    }
  }
  /** Un trigger INSTEAD OF de esa tabla puede hacer otra cosa con lo que se guarda. */
  const conEnVezDe = (tabla: string) =>
    [...objetos.values()].some(
      (x) =>
        x.clase === 'trigger' &&
        /\bINSTEAD\s+OF\b/i.test(x.sql) &&
        guardada(leerTrigger(motor, x.sql)?.tabla ?? '') === guardada(tabla),
    );

  /** OUTPUT y RETURNING ven lo que se acaba de guardar. */
  function salida(
    valores: readonly Expr[],
    f: Visible,
    hay: readonly ('inserted' | 'deleted')[],
    mas: Visible[] = [],
  ): void {
    const fuentes = ms ? [...hay.map((alias) => ({ alias, columnas: f.columnas })), ...mas] : [f];
    for (const x of valores) {
      // `inserted.*`
      if (x.t !== 'estrella') mirar(x, { fuentes });
    }
  }

  function asignar(todas: readonly Asignacion[], f: Visible, ambito: Ambito): void {
    const nombres: Nombre[] = [];
    for (const x of todas) {
      if (x.campo.t === 'campo') {
        const { partes } = x.campo;
        const ultima = partes.at(-1) as Nombre;
        nombres.push(ultima);
        const numero = f.columnas?.get(clave(ultima));
        if (ms && numero?.autoincremento) {
          decir(ultima, `Cannot update identity column '${ultima.valor}'.`);
        }
      } else if (x.campo.t === 'variable') mirar(x.campo, undefined);
      if (!x.valor) continue;
      if (!x.varios || x.valor.t !== 'subconsulta') {
        mirar(x.valor, ambito);
        sinAgregar(x.valor, ambito);
        continue;
      }
      columnasDe(x.valor.q, ambito);
      const n = contar(x.valor.q);
      if (n !== null && n !== x.varios) {
        decir(
          x.valor,
          '',
          `PL/SQL: ORA-${n < x.varios ? '00947: not enough' : '00913: too many'} values`,
        );
      }
    }
    deTabla(nombres, f);
  }

  function cambiar(s: Extract<Sentencia, { t: 'actualizar' | 'borrar' }>): void {
    enFuncion(s, s.t === 'actualizar' ? 'UPDATE' : 'DELETE', s.tabla);
    const ambito: Ambito = { fuentes: [] };
    for (const f of s.fuentes) {
      const antes: Ambito = { fuentes: [...ambito.fuentes] };
      if (f.q && !f.columnas) {
        const suya = f.alias ? clave(f.alias) : '';
        ambito.fuentes.push({
          alias: suya,
          columnas: consulta(f.q, f.lateral ? antes : undefined, 'derivada'),
        });
      } else ambito.fuentes.push(visible(f, conNombre, antes));
    }
    mismoNombre(s.fuentes, ambito.fuentes);
    // `UPDATE c SET … FROM cliente c`: la que cambia ya está en el FROM.
    const suya = s.tabla.partes.at(-1);
    const enFrom =
      suya &&
      (ambito.fuentes.find((f) => f.alias === clave(suya)) ??
        ambito.fuentes.find((f) => f.tabla === clave(suya)));
    const f = enFrom ?? visible(s.tabla, conNombre, undefined);
    // Con un FROM, un nombre que no es de nadie no trae sus campos.
    if (!enFrom && (f.columnas || !s.fuentes.length)) ambito.fuentes.push(f);
    asignar(s.asigna, f, ambito);
    for (const x of s.donde) {
      mirar(x, ambito);
      sinAgregar(x, ambito);
    }
    salida(s.salida, f, s.t === 'borrar' ? ['deleted'] : ['inserted', 'deleted'], ambito.fuentes);
    for (const x of s.destinos) destino(x);
  }

  function mezclar(s: Extract<Sentencia, { t: 'mezclar' }>): void {
    enFuncion(s, 'MERGE', s.tabla);
    const f = visible(s.tabla, conNombre, undefined);
    const de =
      s.origen.q && !s.origen.columnas
        ? {
            alias: s.origen.alias ? clave(s.origen.alias) : '',
            columnas: consulta(s.origen.q, undefined, 'derivada'),
          }
        : visible(s.origen, conNombre, undefined);
    const ambito: Ambito = { fuentes: [f, de] };
    for (const x of s.donde) mirar(x, ambito);
    asignar(s.asigna, f, ambito);
    for (const x of s.insertadas) {
      if (x.columnas) deTabla(x.columnas, f);
      for (const y of x.valores) mirar(y, ambito);
      if (x.columnas && x.columnas.length !== x.valores.length) {
        const menos = x.valores.length < x.columnas.length;
        decir(
          x.columnas[0] as Nombre,
          `There are ${menos ? 'more' : 'fewer'} columns in the INSERT statement than values specified in the VALUES clause. The number of values in the VALUES clause must match the number of columns specified in the INSERT statement.`,
          `PL/SQL: ORA-${menos ? '00947: not enough' : '00913: too many'} values`,
        );
      }
    }
    salida(s.salida, f, ['inserted', 'deleted'], [de]);
  }

  // ---------- los tipos

  function deTipo(t: Tipo): void {
    if (t.delMotor || !t.partes.length) return;
    const ultima = t.partes.at(-1) as Nombre;
    if (t.de) {
      const [tabla, campo] = t.de === 'campo' ? t.partes.slice(-2) : [ultima];
      const suya = tabla && tablas.get(clave(tabla));
      if (t.de === 'campo' && suya && campo && !suya.columnas?.has(clave(campo))) {
        decir(campo, '', `PLS-00302: component '${clave(campo)}' must be declared`);
      }
      return;
    }
    if (t.partes.length > 1) return;
    const arriba = ultima.valor.toUpperCase();
    if (TIPOS_CONOCIDOS[motor].has(arriba)) return;
    if (declarados.has(clave(ultima))) return;
    decir(
      ultima,
      `Column, parameter, or variable #1: Cannot find data type ${ultima.valor}.`,
      `PLS-00201: identifier '${clave(ultima)}' must be declared`,
    );
  }
  /** Los tipos que declara el mismo código, estén donde estén. */
  const declarados = new Set<string>();
  const juntarTipos = (todas: readonly Sentencia[]) => {
    for (const s of todas) {
      if (s.t === 'bloque') {
        for (const d of s.declara) if (d.clase === 'tipo') declarados.add(clave(d.nombre));
      }
      if ('dentro' in s) juntarTipos(s.dentro);
    }
  };
  juntarTipos(modelo.cuerpo);

  // ---------- todo

  for (const t of modelo.tipos) deTipo(t);
  for (const p of modelo.parametros) declarar(p);
  if (modelo.devuelve?.tabla) declarar(modelo.devuelve.tabla);
  if (modelo.consulta) consulta(modelo.consulta, undefined, 'vista', modelo.columnas);
  // El primer bloque de una rutina ve lo que se declara antes que los que siguen.
  sentencias(modelo.cuerpo, modelo.clase);
  if (ms && modelo.clase === 'funcion' && modelo.cuerpo.length) {
    const [bloque] = modelo.cuerpo;
    const ultima = bloque?.t === 'bloque' ? bloque.dentro.at(-1) : undefined;
    if (ultima && ultima.t !== 'devolver') {
      decir(ultima, 'The last statement included within a function must be a return statement.');
    }
  }
  for (const x of modelo.fallos) hallazgos.push(x);
  hallazgos.sort((a, b) => a.desde - b.desde);
  return { hallazgos, fuera };
}
