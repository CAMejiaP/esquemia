import { tr } from './idioma.ts';
import { ErrorLectura } from './importar/lexico.ts';
import { Codigo, type Valor } from './mongo.ts';

/**
 * Los pasos de una vista de MongoDB, escritos como en mongosh. Se leen como datos y nunca se
 * ejecutan: así un script compartido no puede traer código de otra persona.
 */

/** Lo que se puede escribir como `ObjectId("…")`, y qué admite adentro. */
const LITERALES: Record<string, RegExp> = {
  ObjectId: /^"[0-9a-f]{24}"$/i,
  ISODate: /^"\d{4}-\d{2}-\d{2}(?:T[\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?"$/,
  NumberLong: /^(?:"[+-]?\d{1,19}"|[+-]?\d{1,15})$/,
  NumberInt: /^"?[+-]?\d{1,10}"?$/,
  Double: /^"?[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?"?$/i,
  NumberDecimal: /^"[+-]?(?:\d+(?:\.\d+)?(?:E[+-]?\d+)?|Infinity|NaN)"$/i,
};

const NIVELES = 60;
const PALABRA = /[A-Za-z_$][\w$]*/y;
const NUMERO = /-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?(?![\w$])/iy;
const LITERAL = /\(\s*("[^"\n]*"|'[^'\n]*'|[+-]?\d+)\s*\)/y;
const BINARIO = /BinData\(\s*(\d{1,3})\s*,\s*["']([A-Za-z0-9+/]*={0,2})["']\s*\)/y;
const PATRON = /\/((?:[^/\\\n\r[]|\\[^\n\r]|\[(?:[^\]\\\n\r]|\\[^\n\r])*\])+)\/([imsu]*)(?![\w$])/y;
const BLANCO = /(?:\s|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*/y;
const ESCAPES: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v' };

function esPatron(cuerpo: string, opciones: string): boolean {
  try {
    return !!new RegExp(cuerpo, opciones);
  } catch {
    return false;
  }
}

export const leerValorMongo = (texto: string): Valor => leerConLugares(texto).valor;

/** Una orden de mongosh, leída como datos. */
export interface OrdenMongo {
  /** La de `db.getCollection("…")`, o vacía si es de `db`. */
  coleccion: string;
  orden: string;
  datos: unknown[];
}

const LLAMADA = /db(?:\.getCollection(?=\())?/y;
const PUNTO = /\.\s*([a-zA-Z]+)(?=\()/y;

/**
 * Las órdenes de un script que escribió Esquemia, y en qué línea empieza cada una. Tampoco se
 * ejecutan: quien las recibe decide qué hacer con cada una.
 */
export function ordenesMongo(texto: string): { orden: OrdenMongo; linea: number }[] {
  const lector = lectorMongo(texto);
  const { saltar, coincidir, lugar, fallar } = lector;
  const ordenes: { orden: OrdenMongo; linea: number }[] = [];
  let linea = 1;
  let contado = 0;
  for (;;) {
    saltar();
    if (lugar() >= texto.length) return ordenes;
    if (coincidir(/;/y)) continue;
    // Elegir la base: en una de prueba solo hay una.
    if (coincidir(/db\s*=\s*db\.getSiblingDB(?=\()/y)) {
      lector.lista(')');
      continue;
    }
    linea += texto.slice(contado, lugar()).split('\n').length - 1;
    contado = lugar();
    const [inicio] =
      coincidir(LLAMADA) ?? fallar(tr('No se esperaba {letra}', { letra: texto[lugar()] }));
    const [coleccion = ''] = inicio === 'db' ? [] : lector.lista(')');
    const [, orden = ''] =
      coincidir(PUNTO) ?? fallar(tr('No se esperaba {letra}', { letra: texto[lugar()] }));
    const datos = lector.lista(')').map(aJson);
    ordenes.push({ orden: { coleccion: String(coleccion), orden, datos }, linea });
  }
}

interface Lugar {
  desde: number;
  hasta: number;
}
/** De cada objeto, dónde está el nombre de cada dato. De cada lista, dónde está cada uno. */
export type Lugares = WeakMap<object, Map<string, Lugar>>;

/** Los pasos de una vista, con el lugar de cada cosa. */
export function leerConLugares(texto: string): { valor: Valor; lugares: Lugares } {
  const { valor, saltar, lugar, fallar, lugares } = lectorMongo(texto);
  const leido = valor();
  saltar();
  if (lugar() < texto.length) fallar(tr('Sobra algo al final'));
  return { valor: leido, lugares };
}

const ESTRUCTURA = /^(?:createCollection|createView|createIndex|createIndexes)$/;
const CORCHETES = /db\s*\[\s*("[^"\n]*"|'[^'\n]*')\s*\]/y;
const SUELTA = /db((?:\s*\.\s*[A-Za-z_$][\w$]*)+)\s*(?=\()/y;
const ORDEN = /\s*\.\s*([a-zA-Z]+)\s*(?=\()/y;

/** Lo que hay entre una orden y otra: comentarios, textos, palabras y lo demás. */
const TROZO =
  /\s+|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:[^"\\\n]|\\[\s\S])*"?|'(?:[^'\\\n]|\\[\s\S])*'?|`(?:[^`\\]|\\[\s\S])*`?|[\w$]+|[\s\S]/y;

/** Dónde empieza cada `db` que abre una sentencia. */
function* ordenesSueltas(texto: string, seguir: () => number) {
  let previo = ';';
  let salto = false;
  for (let i = 0; i < texto.length; ) {
    TROZO.lastIndex = i;
    const trozo = TROZO.exec(texto)?.[0] ?? '';
    if (/^(?:\s|\/\/|\/\*)/.test(trozo)) {
      salto ||= trozo.includes('\n');
      i += trozo.length;
      continue;
    }
    // `const x = db…` o `f(db…)` son parte de otra cosa. Sin punto y coma, basta otra línea.
    const abre = /[;{}]/.test(previo) || (salto && /[\w)$\]"'`]/.test(previo));
    if (trozo === 'db' && abre) yield i;
    i = Math.max(i + trozo.length, seguir());
    previo = texto[i - 1] ?? '';
    salto = false;
  }
}

/**
 * Las órdenes que crean algo en un script de mongosh escrito por cualquiera. Lo que no entiende de
 * ellas se avisa; el resto, como llenar una colección, se salta.
 */
export function ordenesDeEstructura(texto: string): {
  ordenes: { orden: OrdenMongo; linea: number }[];
  avisos: { mensaje: string; linea: number }[];
} {
  const ordenes: { orden: OrdenMongo; linea: number }[] = [];
  const avisos: { mensaje: string; linea: number }[] = [];
  let linea = 1;
  let contado = 0;
  let hasta = 0;
  for (const inicio of ordenesSueltas(texto, () => hasta)) {
    for (; contado < inicio; contado++) if (texto[contado] === '\n') linea++;
    const lector = lectorMongo(texto, inicio);
    try {
      let coleccion = '';
      let orden = '';
      if (lector.coincidir(/db\s*\.\s*getCollection\s*(?=\()/y)) {
        const [nombre] = lector.lista(')');
        coleccion = typeof nombre === 'string' ? nombre : '';
        orden = lector.coincidir(ORDEN)?.[1] ?? '';
      } else {
        const [, citada] = lector.coincidir(CORCHETES) ?? [];
        if (citada) {
          coleccion = citada.slice(1, -1);
          orden = lector.coincidir(ORDEN)?.[1] ?? '';
        } else {
          // `db.ventas.pedido.createIndex`: lo último es la orden, y lo de antes la colección.
          const partes =
            lector
              .coincidir(SUELTA)?.[1]
              ?.split('.')
              .map((x) => x.trim()) ?? [];
          orden = partes.pop() ?? '';
          coleccion = partes.slice(1).join('.');
        }
      }
      if (!ESTRUCTURA.test(orden)) continue;
      const datos = lector.lista(')').map(aJson);
      ordenes.push({ orden: { coleccion, orden, datos }, linea });
      hasta = lector.lugar();
    } catch (e) {
      if (!(e instanceof ErrorLectura)) throw e;
      avisos.push({
        linea,
        mensaje: tr('{mensaje}{resto}. Esa parte no se importa.', {
          mensaje: e.message,
          resto: '',
        }),
      });
    }
  }
  return { ordenes, avisos };
}

function lectorMongo(texto: string, desde = 0) {
  let i = desde;
  const fallar = (mensaje: string): never => {
    throw new ErrorLectura(mensaje, i);
  };
  const coincidir = (patron: RegExp) => {
    patron.lastIndex = i;
    const m = patron.exec(texto);
    if (m) i += m[0].length;
    return m;
  };
  const saltar = () => coincidir(BLANCO);

  const cadena = (): string => {
    const comilla = texto[i++];
    let valor = '';
    for (;;) {
      const letra = texto[i++];
      if (letra === undefined || letra === '\n') {
        i--;
        return fallar(tr('Hay una comilla sin cerrar'));
      }
      if (letra === comilla) return valor;
      if (letra !== '\\') {
        valor += letra;
        continue;
      }
      const marca = texto[i++] ?? '';
      const [, codigo] = /^u([0-9a-f]{4})/i.exec(texto.slice(i - 1, i + 4)) ?? [];
      if (codigo) {
        i += 4;
        valor += String.fromCharCode(Number.parseInt(codigo, 16));
      } else valor += ESCAPES[marca] ?? marca;
    }
  };

  /** Lee lo que hay hasta el cierre, separado por comas. Admite una de más al final. */
  const separados = (cierre: string, leer: () => void) => {
    i++;
    for (;;) {
      saltar();
      if (texto[i] === cierre) {
        i++;
        return;
      }
      leer();
      saltar();
      if (texto[i] === ',') i++;
      else if (texto[i] !== cierre) fallar(tr('Falta una coma o {cierre}', { cierre }));
    }
  };

  /** Dónde está cada dato de lo que se leyó, para señalarlo. */
  const lugares: Lugares = new WeakMap();

  const valor = (nivel: number): Valor => {
    saltar();
    const letra = texto[i];
    if (letra === undefined) return fallar(tr('Falta algo al final'));
    if (nivel > NIVELES) return fallar(tr('Hay demasiados niveles, uno dentro de otro'));
    if (letra === '"' || letra === "'") return cadena();
    if (letra === '[') {
      const lista: Valor[] = [];
      const donde: Lugar[] = [];
      separados(']', () => {
        const desde = i;
        lista.push(valor(nivel + 1));
        donde.push({ desde, hasta: i });
      });
      lugares.set(lista, new Map(donde.map((x, n) => [String(n), x])));
      return lista;
    }
    if (letra === '{') {
      const datos: [string, Valor][] = [];
      const donde = new Map<string, Lugar>();
      separados('}', () => {
        const desde = i;
        const clave =
          texto[i] === '"' || texto[i] === "'"
            ? cadena()
            : (coincidir(PALABRA)?.[0] ?? coincidir(/\d+/y)?.[0]);
        if (clave === undefined) return fallar(tr('Falta el nombre de un dato'));
        donde.set(clave, { desde, hasta: i });
        saltar();
        if (texto[i] !== ':') fallar(tr('Faltan dos puntos después de {clave}', { clave }));
        i++;
        datos.push([clave, valor(nivel + 1)]);
      });
      const leido = Object.fromEntries(datos);
      lugares.set(leido, donde);
      return leido;
    }
    const numero = coincidir(NUMERO)?.[0];
    if (numero) return new Codigo(numero);
    const inicio = i;
    const [patron, cuerpo = '', opciones = ''] = coincidir(PATRON) ?? [];
    if (patron && esPatron(cuerpo, opciones)) return new Codigo(patron);
    i = inicio;
    const [binario, clase, datos] = coincidir(BINARIO) ?? [];
    if (binario && Number(clase) < 256) return new Codigo(`BinData(${clase}, "${datos}")`);
    i = inicio;
    const palabra = coincidir(PALABRA)?.[0];
    if (palabra === 'true' || palabra === 'false') return palabra === 'true';
    if (palabra === 'null') return new Codigo('null');
    if (palabra && Object.hasOwn(LITERALES, palabra)) {
      const dentro = coincidir(LITERAL)?.[1]?.replaceAll("'", '"');
      if (dentro && LITERALES[palabra]?.test(dentro)) return new Codigo(`${palabra}(${dentro})`);
    }
    i = inicio;
    return fallar(
      palabra
        ? tr('No se admite {palabra}: solo van datos, no código', { palabra })
        : tr('No se esperaba {letra}', { letra }),
    );
  };

  return {
    lugares,
    valor: () => valor(0),
    /** Los valores entre `(` y el cierre. */
    lista(cierre: string): Valor[] {
      const lista: Valor[] = [];
      separados(cierre, () => lista.push(valor(0)));
      return lista;
    },
    saltar,
    coincidir,
    fallar,
    lugar: () => i,
  };
}

export type Paso = { [clave: string]: Valor };

export const esObjeto = (x: Valor): x is Paso =>
  typeof x === 'object' && !Array.isArray(x) && !(x instanceof Codigo);

export function leerTuberia(texto: string): Paso[] {
  const leido = leerValorMongo(texto);
  if (!Array.isArray(leido)) {
    throw new ErrorLectura(tr('Los pasos van en una lista, entre corchetes'), 0);
  }
  return leido.map((x) => {
    const claves = esObjeto(x) ? Object.keys(x) : [];
    if (claves.length !== 1 || !claves[0]?.startsWith('$')) {
      throw new ErrorLectura(tr('Cada paso lleva una sola operación, como { $match: { … } }'), 0);
    }
    return x as Paso;
  });
}

const CON_TIPO: Record<string, string> = {
  $oid: 'ObjectId',
  $date: 'ISODate',
  $numberLong: 'NumberLong',
  $numberInt: 'NumberInt',
  $numberDecimal: 'NumberDecimal',
};

const TIPO_DE: Record<string, string> = {
  ...Object.fromEntries(Object.entries(CON_TIPO).map(([k, v]) => [v, k])),
  Double: '$numberDouble',
};

/** Lo contrario de `desdeJson`: un valor como JSON, para el driver. */
export function aJson(x: Valor): unknown {
  if (Array.isArray(x)) return x.map(aJson);
  if (!(x instanceof Codigo)) {
    return typeof x === 'object'
      ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, aJson(v)]))
      : x;
  }
  if (x.texto === 'null') return null;
  const [, tipo = '', dentro = ''] = /^(\w+)\("?([^"]*)"?\)$/.exec(x.texto) ?? [];
  const clave = TIPO_DE[tipo];
  if (clave) return { [clave]: dentro };
  const [, clase = '', base64 = ''] = /^BinData\((\d+), "([^"]*)"\)$/.exec(x.texto) ?? [];
  if (clase) {
    return { $binary: { base64, subType: Number(clase).toString(16).padStart(2, '0') } };
  }
  const [, pattern, options = ''] = /^\/(.*)\/([a-z]*)$/s.exec(x.texto) ?? [];
  if (pattern !== undefined) return { $regularExpression: { pattern, options } };
  // `1.0` es un número con decimales aunque no los tenga.
  return /[.e]/i.test(x.texto) ? { $numberDouble: String(Number(x.texto)) } : Number(x.texto);
}

/** Un valor que llegó como JSON, con sus tipos propios aparte: `{"$numberLong": "5"}`. */
export function desdeJson(x: unknown): Valor {
  if (x === null) return new Codigo('null');
  if (typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean') return x;
  if (Array.isArray(x)) return x.map(desdeJson);
  const datos = Object.entries(x as object);
  const [clave = '', dentro] = datos[0] ?? [];
  const tipo = datos.length === 1 && CON_TIPO[clave];
  if (tipo) {
    const escrito = JSON.stringify(dentro);
    if (LITERALES[tipo]?.test(escrito)) return new Codigo(`${tipo}(${escrito})`);
  }
  if (datos.length === 1 && clave === '$regularExpression') {
    const { pattern = '', options = '' } = dentro as { pattern?: string; options?: string };
    // Una barra suelta cerraría el patrón antes de tiempo.
    const cuerpo = pattern.replace(/\\[\s\S]|\//g, (m) => (m === '/' ? '\\/' : m));
    const leido = leerValorMongo(`/${cuerpo}/${options}`);
    if (leido instanceof Codigo) return leido;
  }
  if (tipo || SIN_ESCRIBIR.has(clave)) throw new ErrorLectura(tr('Falta algo al final'), 0);
  return Object.fromEntries(datos.map(([k, v]) => [k, desdeJson(v)]));
}

/** Tipos que en una vista casi no se usan, y que el editor no admite. */
const SIN_ESCRIBIR = new Set([
  '$binary',
  '$timestamp',
  '$minKey',
  '$maxKey',
  '$code',
  '$symbol',
  '$dbPointer',
]);
