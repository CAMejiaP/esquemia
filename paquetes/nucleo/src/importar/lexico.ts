import { tr } from '../idioma.ts';
/** Parte un script SQL en sentencias, y cada sentencia en piezas. */

export interface Pieza {
  /** `nombre` va entre comillas de nombre; `palabra` puede ser un nombre o una palabra de SQL. */
  clase: 'palabra' | 'nombre' | 'texto' | 'numero' | 'signo';
  /** Sin comillas y con los escapes resueltos. */
  valor: string;
  desde: number;
  hasta: number;
}

/** Lo que cambia de un motor a otro al leer. */
export interface Lexico {
  /** Una o más: SQLite también admite las de MySQL. */
  comillaNombre: string;
  /** `[nombre]` es un nombre. */
  corchetes?: boolean;
  /** Además de `'`. */
  comillaTexto?: string;
  /** `\'` es una comilla dentro de un texto. */
  escapes: boolean;
  /** Una barra al final de una línea une el texto con la siguiente. */
  barraUneLineas?: boolean;
  /**
   * `#` también comenta, `--` solo lo hace si le sigue un espacio, y lo que hay entre `/*!` y el
   * cierre se ejecuta.
   */
  comentariosMysql: boolean;
  /**
   * Reglas de PostgreSQL y de psql: los nombres sin comillas pasan a minúsculas, hay textos
   * `$$…$$` y `E'…'`, los comentarios se anidan, y COPY trae sus datos entre las sentencias.
   */
  psql: boolean;
  /** Textos `q'[…]'` de Oracle, y nombres con `#`. */
  oracle?: boolean;
  /** Una línea con solo esto termina la sentencia: `GO` en SQL Server y `/` en Oracle. */
  separador?: 'GO' | '/';
  /** El punto y coma es opcional: una sentencia nueva empieza en otra línea. */
  sinPuntoYComa?: boolean;
  /** Lo que empieza así trae sentencias dentro, y no termina en el primer punto y coma. */
  rutina?: RegExp;
}

export class ErrorLectura extends Error {
  posicion: number;
  constructor(mensaje: string, posicion: number) {
    super(mensaje);
    this.posicion = posicion;
  }
}

const ESCAPES: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', Z: '\x1a', 0: '\0' };

const PALABRA = /[\p{L}\p{N}_$@]+/uy;
const PALABRA_CON_ALMOHADILLA = /[\p{L}\p{N}_$@#]+/uy;
const NUMERO = /(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?(?![\p{L}\p{N}_$])/iuy;
const PRIMERA = /[\p{L}_]+/uy;
const DOLARES = /\$(?:[\p{L}_][\p{L}\p{N}_]*)?\$/uy;
const SEPARADORES = {
  GO: /GO(?:[ \t]+\d+)?[ \t]*;?[ \t]*(?:--[^\n]*)?(?=\r?\n|$)/iy,
  '/': /\/[ \t]*(?=\r?\n|$)/y,
};
/** Con qué empieza una sentencia de T-SQL. `ALTER COLUMN` y `DROP CONSTRAINT` son parte de otra. */
const EMPIEZA =
  /(?:CREATE|ALTER\s+(?!COLUMN)|DROP\s+(?!COLUMN|CONSTRAINT|PRIMARY)|EXEC(?:UTE)?|INSERT|SET(?!\s+(?:NULL|DEFAULT))|USE|IF|DECLARE|PRINT|BEGIN|END|SELECT|UPDATE|DELETE\s+(?!CASCADE|SET|NO)|GRANT|COMMIT)\b/iy;
/** Órdenes de SQL*Plus, que ocupan su línea y no llevan punto y coma. */
const DE_SQLPLUS =
  /(?:SET\s+(?!TRANSACTION|ROLE|CONSTRAINT)|REM(?:ARK)?\b|PRO(?:MPT)?\b|SPOOL\b|WHENEVER\s|(?:UN)?DEF(?:INE)?\s|CONN(?:ECT)?\s|EXIT\b|QUIT\b|SHOW\s|COLUMN\s|@)[^\n]*/iy;
const CIERRES: Record<string, string> = { '[': ']', '{': '}', '(': ')', '<': '>' };
const DELIMITADOR = /[ \t]+(\S+)[^\n]*/y;

function coincidir(patron: RegExp, texto: string, i: number): string | null {
  patron.lastIndex = i;
  return patron.exec(texto)?.[0] ?? null;
}

/** Si `i` es lo primero de su línea. */
function empiezaLinea(s: string, i: number): boolean {
  let j = i - 1;
  while (s[j] === ' ' || s[j] === '\t') j--;
  return j < 0 || s[j] === '\n';
}

/** Posición después de un `GO` o una barra solos en su línea, o -1. */
function finSeparador(s: string, i: number, { separador }: Lexico): number {
  const cual = separador && empiezaLinea(s, i) && coincidir(SEPARADORES[separador], s, i);
  return cual ? i + cual.length : -1;
}

function finComentario(s: string, inicio: number, anidados: boolean): number {
  let i = inicio;
  let nivel = 0;
  do {
    const fin = s.indexOf('*/', i + 2);
    if (fin < 0) throw new ErrorLectura(tr('Hay un comentario sin cerrar'), inicio);
    const otro = anidados ? s.indexOf('/*', i + 2) : -1;
    const abre = otro >= 0 && otro < fin;
    nivel += abre ? 1 : -1;
    i = abre ? otro : fin;
  } while (nivel >= 0);
  return i + 2;
}

/** Posición después de los espacios y comentarios que haya en `i`. */
export function saltarBlancos(s: string, i: number, lexico: Lexico): number {
  for (;;) {
    const letra = s[i];
    if (letra === undefined) return i;
    if (/\s|\ufeff/.test(letra)) i++;
    else if (
      (letra === '#' && lexico.comentariosMysql) ||
      (s.startsWith('--', i) && (!lexico.comentariosMysql || /^\s?$/.test(s[i + 2] ?? '')))
    ) {
      const fin = s.indexOf('\n', i);
      if (fin < 0) return s.length;
      i = fin + 1;
    } else if (s.startsWith('/*', i)) {
      if (lexico.comentariosMysql && s[i + 2] === '!') {
        i += 3;
        while (/\d/.test(s[i] ?? '')) i++;
        continue;
      }
      i = finComentario(s, i, lexico.psql);
      // El cierre de un comentario cuyo contenido sí se lee.
    } else if (lexico.comentariosMysql && s.startsWith('*/', i)) i += 2;
    else return i;
  }
}

/** Posición después de la comilla que cierra. */
function finComillas(s: string, inicio: number, escapes: boolean): number {
  const comilla = s[inicio];
  for (let i = inicio + 1; i < s.length; i++) {
    if (s[i] === '\\' && escapes) i++;
    else if (s[i] === comilla) {
      if (s[i + 1] !== comilla) return i + 1;
      i++;
    }
  }
  throw new ErrorLectura(tr('Hay una comilla sin cerrar'), inicio);
}

/** Una pieza a partir de `desde`, que no puede ser un blanco. */
export function leerPieza(s: string, desde: number, lexico: Lexico, conValor: boolean): Pieza {
  const letra = s[desde] as string;
  const dolares = lexico.psql && letra === '$' && coincidir(DOLARES, s, desde);
  if (dolares) {
    const inicio = desde + dolares.length;
    const fin = s.indexOf(dolares, inicio);
    if (fin < 0) throw new ErrorLectura(tr('Falta el {dolares} que cierra', { dolares }), desde);
    const valor = conValor ? s.slice(inicio, fin) : '';
    return { clase: 'texto', valor, desde, hasta: fin + dolares.length };
  }
  if (lexico.psql && /e/i.test(letra) && s[desde + 1] === "'") {
    return { ...leerPieza(s, desde + 1, { ...lexico, escapes: true }, conValor), desde };
  }
  if (lexico.corchetes && letra === '[') {
    let fin = s.indexOf(']', desde);
    while (fin >= 0 && s[fin + 1] === ']') fin = s.indexOf(']', fin + 2);
    if (fin < 0) throw new ErrorLectura(tr('Hay una comilla sin cerrar'), desde);
    const valor = s.slice(desde + 1, fin).replaceAll(']]', ']');
    return { clase: 'nombre', valor, desde, hasta: fin + 1 };
  }
  if (lexico.oracle && /q/i.test(letra) && s[desde + 1] === "'") {
    const abre = s[desde + 2] ?? '';
    const fin = s.indexOf(`${CIERRES[abre] ?? abre}'`, desde + 3);
    if (fin < 0) throw new ErrorLectura(tr('Hay una comilla sin cerrar'), desde);
    return { clase: 'texto', valor: s.slice(desde + 3, fin), desde, hasta: fin + 2 };
  }
  const esNombre = lexico.comillaNombre.includes(letra);
  if (esNombre || letra === "'" || letra === lexico.comillaTexto) {
    const escapes = !esNombre && lexico.escapes;
    const hasta = finComillas(s, desde, escapes);
    let valor = conValor ? s.slice(desde + 1, hasta - 1).replaceAll(letra + letra, letra) : '';
    if (escapes && valor.includes('\\')) {
      // `\%` y `\_` conservan la barra: solo importan al buscar con LIKE.
      valor = valor.replace(/\\([^%_])/gs, (_, x: string) => ESCAPES[x] ?? x);
    }
    if (!esNombre && lexico.barraUneLineas) valor = valor.replace(/\\\r?\n/g, '');
    return { clase: esNombre ? 'nombre' : 'texto', valor, desde, hasta };
  }
  const numero = coincidir(NUMERO, s, desde);
  const palabra =
    numero ??
    coincidir(
      lexico.oracle || lexico.separador === 'GO' ? PALABRA_CON_ALMOHADILLA : PALABRA,
      s,
      desde,
    );
  const valor = palabra ?? letra;
  return {
    clase: numero ? 'numero' : palabra ? 'palabra' : 'signo',
    valor: lexico.psql && palabra ? valor.toLowerCase() : valor,
    desde,
    hasta: desde + valor.length,
  };
}

/**
 * Recorre las sentencias del script. De las que no interesan no guarda las piezas, porque una copia
 * de seguridad puede traer millones de filas.
 */
export function* sentencias(
  script: string,
  lexico: Lexico,
  interesa: (primera: string) => boolean,
): Generator<Pieza[]> {
  let delimitador = ';';
  let i = 0;
  for (;;) {
    i = saltarBlancos(script, i, lexico);
    if (i >= script.length) return;
    if (script.startsWith(delimitador, i)) {
      i += delimitador.length;
      continue;
    }
    const primera = coincidir(PRIMERA, script, i)?.toUpperCase() ?? '';
    if (lexico.psql && script[i] === '\\') {
      // Una orden de psql ocupa su línea.
      const fin = script.indexOf('\n', i);
      if (fin < 0) return;
      i = fin;
      continue;
    }
    const orden = lexico.oracle && empiezaLinea(script, i) && coincidir(DE_SQLPLUS, script, i);
    if (orden) {
      i += orden.length;
      continue;
    }
    if (primera === 'DELIMITER' && lexico.comentariosMysql) {
      // Es una orden del cliente de MySQL: ocupa su línea y no termina en punto y coma.
      DELIMITADOR.lastIndex = i + primera.length;
      const cambio = DELIMITADOR.exec(script);
      delimitador = cambio?.[1] ?? delimitador;
      i = cambio ? DELIMITADOR.lastIndex : i + primera.length;
      continue;
    }
    // Con otro delimitador viene el cuerpo de una rutina, que tiene sus propios puntos y comas.
    let tope = script.length;
    if (delimitador !== ';') {
      const fin = script.indexOf(delimitador, i);
      if (fin >= 0) tope = fin;
    }
    const salto = finSeparador(script, i, lexico);
    if (salto >= 0) {
      i = salto;
      continue;
    }
    const guardar = interesa(primera);
    const inicio = i;
    const piezas: Pieza[] = [];
    const rutina = !!lexico.rutina && coincidir(lexico.rutina, script, i) !== null;
    let nivel = 0;
    let anterior = '';
    /** Bloques y CASE abiertos dentro de la rutina: cada uno tiene su propio END. */
    let abiertos = 0;
    while (i < tope) {
      if (lexico.separador && i > inicio) {
        if (finSeparador(script, i, lexico) >= 0) break;
        const otra =
          lexico.sinPuntoYComa &&
          !rutina &&
          !nivel &&
          empiezaLinea(script, i) &&
          coincidir(EMPIEZA, script, i);
        if (otra) break;
      }
      const pieza = leerPieza(script, i, lexico, guardar);
      if (pieza.hasta > tope && pieza.clase === 'palabra') {
        // `END$$`: el delimitador va antes que la palabra, aunque `$` pueda ser parte de un nombre.
        pieza.hasta = tope;
        pieza.valor = pieza.valor.slice(0, tope - pieza.desde);
      }
      if (delimitador === ';' && pieza.valor === ';' && pieza.clase === 'signo') {
        // Una rutina sigue hasta su separador o, si el motor no tiene uno, hasta su END.
        if (!rutina || (!lexico.separador && /^end$/i.test(anterior) && abiertos <= 0)) break;
      }
      if (pieza.clase === 'signo')
        nivel += Number(pieza.valor === '(') - Number(pieza.valor === ')');
      anterior = script.slice(pieza.desde, Math.min(pieza.hasta, pieza.desde + 6));
      if (rutina && pieza.clase === 'palabra') {
        if (/^(?:case|begin)$/i.test(anterior)) abiertos++;
        else if (/^end$/i.test(anterior)) abiertos--;
      }
      if (guardar) piezas.push(pieza);
      i = saltarBlancos(script, pieza.hasta, lexico);
    }
    if (tope < script.length) i = Math.max(i, tope);
    if (lexico.psql && primera === 'COPY' && /\sFROM\s+STDIN\b/i.test(script.slice(inicio, i))) {
      const fin = script.indexOf('\n\\.', i);
      i = fin < 0 ? script.length : fin + 3;
    }
    if (piezas.length) yield piezas;
  }
}
