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
  NumberDecimal: /^"[+-]?(?:\d+(?:\.\d+)?(?:E[+-]?\d+)?|Infinity|NaN)"$/i,
};

const NIVELES = 60;
const PALABRA = /[A-Za-z_$][\w$]*/y;
const NUMERO = /-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?(?![\w$])/iy;
const LITERAL = /\(\s*("[^"\n]*"|'[^'\n]*'|[+-]?\d+)\s*\)/y;
const BLANCO = /(?:\s|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*/y;
const ESCAPES: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v' };

export function leerValorMongo(texto: string): Valor {
  let i = 0;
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

  const valor = (nivel: number): Valor => {
    saltar();
    const letra = texto[i];
    if (letra === undefined) return fallar(tr('Falta algo al final'));
    if (nivel > NIVELES) return fallar(tr('Hay demasiados niveles, uno dentro de otro'));
    if (letra === '"' || letra === "'") return cadena();
    if (letra === '[') {
      const lista: Valor[] = [];
      separados(']', () => lista.push(valor(nivel + 1)));
      return lista;
    }
    if (letra === '{') {
      const datos: [string, Valor][] = [];
      separados('}', () => {
        const clave =
          texto[i] === '"' || texto[i] === "'"
            ? cadena()
            : (coincidir(PALABRA)?.[0] ?? coincidir(/\d+/y)?.[0]);
        if (clave === undefined) return fallar(tr('Falta el nombre de un dato'));
        saltar();
        if (texto[i] !== ':') fallar(tr('Faltan dos puntos después de {clave}', { clave }));
        i++;
        datos.push([clave, valor(nivel + 1)]);
      });
      return Object.fromEntries(datos);
    }
    const numero = coincidir(NUMERO)?.[0];
    if (numero) return new Codigo(numero);
    const inicio = i;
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

  const leido = valor(0);
  saltar();
  if (i < texto.length) fallar(tr('Sobra algo al final'));
  return leido;
}

export type Paso = { [clave: string]: Valor };

const esPaso = (x: Valor): x is Paso =>
  typeof x === 'object' && !Array.isArray(x) && !(x instanceof Codigo);

export function leerTuberia(texto: string): Paso[] {
  const leido = leerValorMongo(texto);
  if (!Array.isArray(leido)) {
    throw new ErrorLectura(tr('Los pasos van en una lista, entre corchetes'), 0);
  }
  return leido.map((x) => {
    const claves = esPaso(x) ? Object.keys(x) : [];
    if (claves.length !== 1 || !claves[0]?.startsWith('$')) {
      throw new ErrorLectura(tr('Cada paso lleva una sola operación, como { $match: { … } }'), 0);
    }
    return x as Paso;
  });
}
