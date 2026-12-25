import type { Campo, Tabla } from '../diagrama.ts';
import type { Defecto } from '../mysql.ts';
import type { Clase, TipoComun } from '../tipos-comun.ts';
import type { Lector } from './lector.ts';
import type { Mesa } from './sql.ts';

/** Lo que comparten al importar SQLite, SQL Server y Oracle. */

/** Palabras que terminan un valor por defecto o un tipo, porque empiezan otro atributo del campo. */
export const ATRIBUTOS = [
  'NOT',
  'NULL',
  'CONSTRAINT',
  'PRIMARY',
  'UNIQUE',
  'CHECK',
  'REFERENCES',
  'GENERATED',
  'COLLATE',
  'DEFAULT',
  'ENABLE',
  'DISABLE',
  'WITH',
  'AS',
];

interface Lectura {
  tipo: TipoComun | undefined;
  defecto(campo: Campo): Defecto;
  funciones: Partial<Record<Clase, { admite: RegExp }>>;
}

/** El valor escrito de una forma que `defectoComun` entienda igual. */
function comoSeEscribe(
  texto: string,
  prefijo: string,
  campo: Campo,
  { tipo, defecto }: Lectura,
): string {
  const citado = `'${texto.replaceAll("'", "''")}'`;
  const ambiguo = !texto.trim() || /^(null|\(.*\)|N?'.*')$/is.test(texto.trim());
  if (ambiguo && tipo?.clase === 'texto') return citado;
  return !ambiguo && 'sql' in defecto({ ...campo, porDefecto: texto })
    ? texto
    : `(${prefijo}${citado})`;
}

/** Las expresiones se dejan entre paréntesis, menos las que el editor conoce. */
export function leerDefectoComun(l: Lector, campo: Campo, lectura: Lectura): string | null {
  const entero = l.expresion();
  const funcion = lectura.tipo && lectura.funciones[lectura.tipo.clase]?.admite.test(entero);
  if (funcion) return entero;
  while (l.signo('(')) {}
  const signo = l.signo('-') ? '-' : '';
  l.signo('+');
  let pieza = l.avanzar();
  // N'…', X'…' y DATE '…' llegan en dos piezas.
  let prefijo = '';
  if (pieza.clase === 'palabra' && l.ver()?.clase === 'texto') {
    prefijo = pieza.valor.toUpperCase();
    pieza = l.avanzar();
  }
  while (l.signo(')')) {}
  if (l.fin && /^(N|DATE|TIMESTAMP)?$/.test(prefijo)) {
    const { clase, valor } = pieza;
    if ((clase === 'texto' || clase === 'nombre') && !signo) {
      return comoSeEscribe(valor, prefijo === 'N' ? 'N' : '', campo, lectura);
    }
    if (clase === 'numero') return `${signo}${valor.replace(/^\./, '0.')}`;
    if (/^null$/i.test(valor)) return null;
    if (/^(true|false|0x[0-9a-f]*)$/i.test(valor)) return valor;
  }
  if (l.fin && prefijo === 'X') return `0x${pieza.valor}`;
  return `(${entero})`;
}

/** Un nombre sin sus comillas ni corchetes. */
export const sinCitar = (nombre: string) => {
  const cierre = /^["[]/.test(nombre) ? (nombre.at(-1) ?? '') : '';
  return cierre ? nombre.slice(1, -1).replaceAll(cierre + cierre, cierre) : nombre;
};

const minusculas = (texto: string) => texto.toLowerCase();

/** Un campo con `CHECK (campo IN ('a', 'b'))` es una lista de valores, y así se dibuja. */
export function comoLista(
  expresion: string,
  tabla: Tabla,
  esTexto: (campo: Campo) => boolean,
): { campo: Campo; valores: string[] } | null {
  const [, nombre = '', dentro = ''] =
    /^("(?:[^"]|"")+"|\[(?:[^\]]|\]\])+\]|[\p{L}_][\p{L}\p{N}_$#]*)\s+IN\s*\((.*)\)$/isu.exec(
      expresion,
    ) ?? [];
  // SQL Server guarda la misma lista como `[x]='b' OR [x]='a'`, al revés de como se escribió. Oracle,
  // como `X='a' OR X='b'` cuando el campo cambia de nombre.
  const partes = nombre
    ? []
    : [
        ...expresion.matchAll(
          /(?:^|\s+OR\s+)(\[(?:[^\]]|\]\])+\]|"[^"]+"|[\p{L}_][\p{L}\p{N}_$#]*)\s*=\s*N?('(?:[^']|'')*')/gisu,
        ),
      ];
  const entera = partes.map((m) => m[0]).join('') === expresion;
  const cual = nombre || (entera && partes.every((m) => m[1] === partes[0]?.[1]) && partes[0]?.[1]);
  const campo =
    cual && tabla.campos.find((c) => minusculas(c.nombre) === minusculas(sinCitar(cual)));
  if (!campo || !esTexto(campo)) return null;
  const textos = nombre
    ? /^\s*N?'(?:[^']|'')*'(?:\s*,\s*N?'(?:[^']|'')*')*\s*$/s.test(dentro)
      ? [...dentro.matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1] ?? '')
      : []
    : (cual.startsWith('[') ? partes.reverse() : partes).map((m) => (m[2] ?? '').slice(1, -1));
  const valores = textos.map((x) => x.replaceAll("''", "'"));
  return valores.length ? { campo, valores } : null;
}

/** Deja un campo de texto como una lista de valores. */
export const pasarALista = (campo: Campo, tipo: string, valores: string[]) =>
  Object.assign(campo, { tipo, valores, parametros: '' });

/** Lo que sigue a COMMENT ON, si es de una tabla o de un campo. */
export function comentar(l: Lector, mesa: Mesa, clave: (nombre: string) => string) {
  const cual = l.una('TABLE', 'COLUMN');
  if (!cual) return;
  const ruta = [l.nombre()];
  while (l.signo('.')) ruta.push(l.nombre());
  const campo = cual === 'COLUMN' ? clave(ruta.pop() ?? '') : undefined;
  const t = mesa.buscar(ruta.at(-1) ?? '');
  if (!t || !l.tomar('IS')) return;
  const pieza = l.avanzar();
  const comentario = pieza.clase === 'texto' ? pieza.valor.slice(0, 2000) : '';
  if (cual === 'TABLE') t.comentario = comentario;
  else for (const c of t.campos) if (clave(c.nombre) === campo) c.comentario = comentario;
}

/** Cómo se llama el disparador que crea esta sentencia. */
export function nombreDisparador(l: Lector): string {
  const c = l.copia();
  while (!c.fin) {
    if (!c.tomar('TRIGGER')) {
      c.avanzar();
      continue;
    }
    c.tomar('IF', 'NOT', 'EXISTS');
    return c.nombreTabla();
  }
  return '';
}
