import type { Campo, ContenidoDiagrama, Tabla } from '../diagrama.ts';
import { ErrorLectura } from '../importar/lexico.ts';
import {
  Codigo,
  cantidad,
  conDecimales,
  escribirValor,
  limiteNumero,
  type Valor,
} from '../mongo.ts';
import { tipoMongo } from '../tipos-mongo.ts';
import { esObjeto, leerValorMongo, type Paso } from '../tuberia.ts';
import { FILAS_DE_EJEMPLO, textoDe } from './ejemplos.ts';

/** Documentos inventados para probar una vista de MongoDB. */

const dosCifras = (n: number) => String(n).padStart(2, '0');
const hexadecimal = (n: number, largo: number) => n.toString(16).padStart(largo, '0');

/** Un número que respeta sus límites, y que cambia de un documento a otro si caben varios. */
function numeroDe(c: Campo, n: number): Valor {
  const leer = (texto: string | undefined) => {
    const limite = limiteNumero(c.tipo, texto ?? '');
    return limite ? Number(/-?[\d.]+(?:e[+-]?\d+)?/i.exec(limite.texto)?.[0]) : null;
  };
  const [minimo, maximo] = [leer(c.mongo?.minimo), leer(c.mongo?.maximo)];
  const admiteDecimales = /^(double|decimal|number)$/.test(c.tipo);
  let valor = admiteDecimales ? n * 10 + 0.5 : n;
  if (minimo !== null && valor < minimo) valor = minimo + n - 1;
  if (maximo !== null && valor > maximo) valor = Math.max(maximo - n + 1, minimo ?? -Infinity);
  if (c.tipo === 'decimal') return new Codigo(`NumberDecimal("${valor}")`);
  if (c.tipo === 'long') return new Codigo(`NumberLong("${valor}")`);
  return c.tipo === 'double' ? conDecimales(valor) : valor;
}

export class Documentos {
  readonly #c: ContenidoDiagrama;
  constructor(c: ContenidoDiagrama) {
    this.#c = c;
  }

  inventados(t: Tabla): Valor[] {
    return Array.from({ length: FILAS_DE_EJEMPLO }, (_, i) => this.#objeto(t, null, i + 1));
  }

  /** Los documentos, escritos como en mongosh. */
  escritos = (t: Tabla): string => escribirValor(this.inventados(t));

  #objeto(t: Tabla, padre: string | null, n: number): Record<string, Valor> {
    return Object.fromEntries(
      t.campos
        .filter((x) => (x.mongo?.padre ?? null) === padre)
        .map((x) => [x.nombre, this.#campo(t, x, n)]),
    );
  }

  #campo(t: Tabla, x: Campo, n: number): Valor {
    if (!x.mongo?.lista) return this.#uno(t, x, n, new Set());
    const cuantos = Math.min(
      Math.max(cantidad(x.mongo.minElementos) ?? 1, 1),
      cantidad(x.mongo.maxElementos) ?? 20,
      20,
    );
    return Array.from({ length: cuantos }, (_, i) => this.#uno(t, x, n + i, new Set()));
  }

  #uno(t: Tabla, x: Campo, n: number, vistos: Set<string>): Valor {
    vistos.add(x.id);
    for (const r of this.#c.relaciones) {
      const par = r.origen === t.id ? r.pares.find((p) => p.origen === x.id) : undefined;
      const otra = par && this.#c.tablas.find((y) => y.id === r.destino);
      const suyo = otra?.campos.find((y) => y.id === par?.destino);
      // El de una referencia es el del documento al que apunta.
      if (otra && suyo && !vistos.has(suyo.id)) {
        return this.#uno(otra, suyo, ((n - 1) % FILAS_DE_EJEMPLO) + 1, vistos);
      }
    }
    const dia = dosCifras(((n - 1) % 28) + 1);
    switch (x.tipo) {
      case 'string':
        return this.#texto(t, x, n);
      case 'bool':
        return n % 2 === 1;
      case 'date':
        return new Codigo(`ISODate("2026-01-${dia}T08:00:00Z")`);
      case 'objectId': {
        const cual = this.#c.tablas.indexOf(t) + 1;
        return new Codigo(`ObjectId("65b9f1a2c3d4${hexadecimal(cual, 6)}${hexadecimal(n, 6)}")`);
      }
      case 'binData':
        return new Codigo('BinData(0, "RXNxdWVtaWE=")');
      case 'object':
        return this.#objeto(t, x.id, n);
      default:
        return tipoMongo(x.tipo)?.numero ? numeroDe(x, n) : `${x.nombre} ${n}`;
    }
  }

  /** Con un patrón, lo primero que lo cumple: un enlace, un código, un número. */
  #conPatron(x: Campo, texto: string, n: number, minimo: number, maximo: number): string {
    let patron: RegExp;
    try {
      patron = new RegExp(x.mongo?.patron ?? '', 'u');
    } catch {
      return texto;
    }
    const letra = String.fromCharCode(64 + n);
    const candidatos = [
      texto,
      `${x.nombre.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${n}`,
      `${dosCifras(7 + n)}:00`,
      `2026-01-${dosCifras(n)}`,
      ...Array.from({ length: 20 }, (_, i) => String(n).padStart(i + 1, '0')),
      ...Array.from({ length: 10 }, (_, i) => letra.repeat(i + 1)),
      ...Array.from({ length: 10 }, (_, i) => letra.toLowerCase().repeat(i + 1)),
    ];
    const sirve = (y: string) => y.length >= minimo && y.length <= maximo && patron.test(y);
    return candidatos.find(sirve) ?? texto;
  }

  #texto(t: Tabla, x: Campo, n: number): string {
    if (x.valores.length) return x.valores[(n - 1) % x.valores.length] ?? '';
    const minimo = Math.min(cantidad(x.mongo?.minimo ?? '') ?? 0, 1000);
    const maximo = cantidad(x.mongo?.maximo ?? '') ?? 1000;
    const texto = textoDe(x.nombre, t.nombre, n);
    // Si no cabe entero, lo que distingue un documento de otro es el número.
    const cabe =
      texto.length <= maximo
        ? texto.padEnd(minimo, '.')
        : String(n).padStart(Math.max(minimo, 1), '0').slice(-maximo);
    return this.#conPatron(x, cabe, n, minimo, maximo);
  }
}

/** Los documentos que escribió la persona. Falla con `ErrorLectura` si no es una lista de ellos. */
export function leerDocumentos(texto: string, mensaje: string): Paso[] {
  const leido = leerValorMongo(texto);
  if (!Array.isArray(leido) || !leido.every(esObjeto)) throw new ErrorLectura(mensaje, 0);
  return leido;
}
