import { DEFECTOS } from '../cambios/campos.ts';
import type { Campo, ContenidoDiagrama, Prueba, Tabla, TipoPropio } from '../diagrama.ts';
import { tr, trNombre } from '../idioma.ts';
import type { Motor } from '../motor.ts';
import { nombrePostgres, textoPostgres } from '../postgres.ts';
import { NOMBRAR } from '../renombrar.ts';
import { type MotorSql, tipoSqlDe } from '../tipos.ts';
import { campoPostgres } from '../tipos-postgres.ts';
import { tipoPropioDe } from '../tipos-propios.ts';

/** Filas inventadas para probar. Nunca salen de la base real: solo del diagrama. */

/** Los valores de una fila por el id de su campo. */
export type Fila = Prueba['datos'][number]['filas'][number];

/** Cuántas filas se inventan en cada tabla. */
export const FILAS_DE_EJEMPLO = 3;

const PERSONAS = ['Ana', 'Luis', 'Marta', 'Diego', 'Sofía'];
const DE_PERSONAS =
  /client|usuari|emplead|person|alumn|profesor|pacient|autor|user|customer|employee|student|teacher|author|patient/i;

/** Los textos que acepta un CHECK como `estado IN ('nuevo', 'listo')`. */
function deLaCondicion(t: Tabla, c: Campo): string[] {
  for (const { expresion } of t.restricciones) {
    const m =
      /^\W*([\p{L}_][\p{L}\p{N}_$]*)\W{0,3}\s*IN\s*\(((?:\s*N?'(?:[^']|'')*'\s*,?)+)\)/iu.exec(
        expresion,
      );
    if (m?.[1]?.toLowerCase() !== c.nombre.toLowerCase()) continue;
    return [...(m[2] ?? '').matchAll(/'((?:[^']|'')*)'/g)].map((x) =>
      (x[1] ?? '').replaceAll("''", "'"),
    );
  }
  return [];
}

const COMPARACION =
  /^\W*([\p{L}_][\p{L}\p{N}_$]*)\W{0,3}?\s*([<>])=?\s*\W?([\p{L}_][\p{L}\p{N}_$]*)\W*$/u;

/** Tipos que solo se pueden escribir con una expresión del motor. */
const EXPRESIONES: Partial<Record<Motor, Record<string, (n: number) => string>>> = {
  postgresql: {
    int4range: (n) => `('[${n},${n + 10})'::int4range)`,
    int8range: (n) => `('[${n},${n + 10})'::int8range)`,
    numrange: (n) => `('[${n},${n + 10})'::numrange)`,
    daterange: (n) => `('[2026-01-0${n},2026-02-0${n})'::daterange)`,
    tstzrange: (n) => `('[2026-01-0${n},2026-02-0${n})'::tstzrange)`,
    tsrange: (n) => `('[2026-01-0${n},2026-02-0${n})'::tsrange)`,
    tsvector: (n) => `('ejemplo ${n}'::tsvector)`,
    box: (n) => `('(${n},${n}),(0,0)'::box)`,
    circle: (n) => `('<(0,0),${n}>'::circle)`,
    line: (n) => `('{1,-1,${n}}'::line)`,
    lseg: (n) => `('[(0,0),(${n},${n})]'::lseg)`,
    path: (n) => `('[(0,0),(${n},${n})]'::path)`,
    polygon: (n) => `('((0,0),(0,${n}),(${n},${n}))'::polygon)`,
    tsquery: (n) => `('ejemplo & ${n}'::tsquery)`,
    xml: (n) => `('<n>${n}</n>'::xml)`,
    citext: (n) => `Texto ${n}`,
    hstore: (n) => `('n=>${n}'::hstore)`,
    ltree: (n) => `('raiz.n${n}'::ltree)`,
    point: (n) => `('(${n},${n})'::point)`,
  },
  oracle: {
    'INTERVAL DAY TO SECOND': (n) => `(INTERVAL '0${n + 7}:00:00' HOUR TO SECOND)`,
    'INTERVAL YEAR TO MONTH': (n) => `(INTERVAL '${n}' YEAR)`,
  },
};
const DE_MYSQL: Record<string, (n: number) => string> = {
  GEOMETRY: (n) => `(ST_GeomFromText('POINT(${n} ${n})'))`,
  POINT: (n) => `(ST_GeomFromText('POINT(${n} ${n})'))`,
  LINESTRING: (n) => `(ST_GeomFromText('LINESTRING(0 0, ${n} ${n})'))`,
  POLYGON: (n) => `(ST_GeomFromText('POLYGON((0 0, 0 ${n}, ${n} ${n}, 0 0))'))`,
};
EXPRESIONES.mysql = DE_MYSQL;
EXPRESIONES.mariadb = DE_MYSQL;

/** Un texto que diga algo: se entiende mejor un resultado con «Ana» que con «aaa». */
export function textoDe(nombre: string, tabla: string, n: number): string {
  const persona = PERSONAS[(n - 1) % PERSONAS.length] ?? '';
  if (/correo|e-?mail/i.test(nombre)) {
    return `${persona
      .normalize('NFD')
      .replace(/[^a-z]/gi, '')
      .toLowerCase()}${n > PERSONAS.length ? n : ''}@${trNombre('ejemplo')}.com`;
  }
  if (/telefono|tel[eé]fono|phone|celular/i.test(nombre)) return `5555-010${n}`;
  if (/^(url|web|enlace|link|sitio)/i.test(nombre)) return `https://ejemplo.com/${n}`;
  if (DE_PERSONAS.test(tabla) && /^(nombre|name|first_?name)/i.test(nombre)) return persona;
  return `${/^(nombre|name)$/i.test(nombre) ? tabla : nombre} ${n}`;
}

/** Un valor para un tipo, escrito como lo haría una persona. `null` si no se sabe inventar uno. */
export function valorDeTipo(
  motor: Motor,
  tipo: string,
  parametros: string,
  n: number,
  nombre = '',
  tabla = '',
): string | null {
  const vector = motor === 'postgresql' && DE_VECTOR[tipo];
  if (vector) return vector(n, parametros);
  const propia = EXPRESIONES[motor]?.[tipo];
  if (propia) return propia(n);
  const t = tipo.toLowerCase();
  const dia = String(((n - 1) % 28) + 1).padStart(2, '0');
  if (/^bool/.test(t)) return n % 2 ? 'true' : 'false';
  if (t === 'bit') {
    if (motor === 'sqlserver') return String(n % 2);
    const largo = Number(parametros) || 1;
    return (n % 2).toString(2).padStart(motor === 'postgresql' ? largo : 1, '0');
  }
  if (t === 'varbit') return '1';
  if (t === 'year') return String(2020 + (n % 100));
  if (t === 'interval') return `${n} days`;
  if (/^(uuid|uniqueidentifier)$/.test(t)) {
    return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  }
  if (/json/.test(t)) return `{"n": ${n}}`;
  if (/^(inet|inet4|cidr)$/.test(t)) return `10.0.0.${n % 250}`;
  if (t === 'inet6') return `::${n}`;
  if (/^macaddr/.test(t)) return `08:00:2b:01:02:${String(n % 90).padStart(2, '0')}`;
  if (/dec|num|money|float|double|real/.test(t)) {
    const [precision = 10, escala = /^(money|smallmoney)$/.test(t) ? 2 : 0] = parametros
      ? parametros.split(',').map(Number)
      : [];
    if (precision <= escala)
      return `0.${'0'.repeat(Math.max(escala - precision, 0))}${(n % 9) + 1}`;
    if (precision - escala < 3) return String(n % 10);
    return escala ? `${n * 10}.5` : String(n);
  }
  if (/int|serial/.test(t)) return String(n);
  if (/^date$/.test(t)) return `2026-01-${dia}`;
  if (/^time(tz|2)?$/.test(t)) return `08:${dia}:00`;
  if (/date|timestamp/.test(t)) return `2026-01-${dia} 08:00:00`;
  if (/binary|blob|bytea|raw|image/.test(t)) return `0x${(n % 256).toString(16).padStart(2, '0')}`;
  if (/char|text|clob|string/.test(t)) {
    const maximo = Number(parametros) || (/^n?char$/.test(t) ? 1 : 200);
    const texto = textoDe(nombre, tabla, n);
    // Si no cabe entero, lo que distingue una fila de otra es el número.
    return texto.length <= maximo ? texto : String(n).padStart(Math.min(maximo, 4), 'A');
  }
  return null;
}

export function valorDeEjemplo(motor: Motor, t: Tabla, c: Campo, n: number): string | null {
  if (campoPostgres(c).lista && motor === 'postgresql') return '{}';
  const opciones = c.valores.length ? c.valores : deLaCondicion(t, c);
  if (opciones.length) return opciones[(n - 1) % opciones.length] ?? null;
  return valorDeTipo(motor, c.tipo, c.parametros, n, c.nombre, t.nombre);
}

const largoDe = (parametros: string) => Math.min(Number(parametros) || 3, 16_000);

/** Los de pgvector dicen cuántos números llevan. */
const DE_VECTOR: Record<string, (n: number, parametros: string) => string> = {
  vector: (n, x) => `('[${Array(largoDe(x)).fill(n)}]'::vector)`,
  halfvec: (n, x) => `('[${Array(largoDe(x)).fill(n)}]'::halfvec)`,
  sparsevec: (n, x) => `('{1:${n}}/${largoDe(x)}'::sparsevec)`,
};

/** Un valor que cumpla las reglas más comunes de un tipo con regla. */
function deLaRegla(t: TipoPropio, n: number, tabla: string): string | null {
  const [, lista] =
    /^\W*VALUE\W{0,3}\s*IN\s*\(((?:\s*'(?:[^']|'')*'\s*,?)+)\)/iu.exec(t.regla) ?? [];
  if (lista) {
    const suyos = [...lista.matchAll(/'((?:[^']|'')*)'/g)].map((x) => x[1] ?? '');
    return suyos[(n - 1) % suyos.length]?.replaceAll("''", "'") ?? null;
  }
  const [, desde] = /VALUE\s*(?:>=?|BETWEEN)\s*(\d{1,9})\b/i.exec(t.regla) ?? [];
  if (desde) return String(Number(desde) + n);
  const nombre = /@/.test(t.regla) ? 'correo' : t.nombre;
  return valorDeTipo('postgresql', t.tipo, t.parametros, n, nombre, tabla);
}

/** Un valor de un tipo propio de PostgreSQL. */
export function valorPropio(
  c: ContenidoDiagrama,
  t: TipoPropio,
  n: number,
  tabla: string,
): string | null {
  if (t.clase === 'lista') return t.valores[(n - 1) % t.valores.length] ?? null;
  if (t.clase === 'regla') return deLaRegla(t, n, tabla);
  if (t.clase === 'otro') return null;
  const partes = t.campos.map((p) => {
    if (p.lista) return "'{}'";
    const suyo = tipoPropioDe(c, p);
    const valor = suyo
      ? valorPropio(c, suyo, n, t.nombre)
      : valorDeTipo('postgresql', p.tipo, p.parametros, n, p.nombre, t.nombre);
    if (valor === null) return 'NULL';
    return /^\(.*\)$/s.test(valor) ? valor : textoPostgres(valor);
  });
  return `(ROW(${partes.join(', ')})::${nombrePostgres(t.nombre)})`;
}

const SOLO_EXPRESION = 'este tipo solo admite una expresión entre paréntesis';
const ESCRITO = /char|text|clob|string/i;
const DE_LISTA = /^(enum|set)$/i;

/** Un valor escrito por la persona como va en el INSERT. */
export function valorSql(
  motor: MotorSql,
  c: Campo,
  valor: string | null,
): { sql: string } | { error: string } {
  if (valor === null) return { sql: 'NULL' };
  // En un campo de texto todo es texto: `(502) 555` no es una expresión, ni `now()` una función.
  const texto = (ESCRITO.test(c.tipo) || DE_LISTA.test(c.tipo)) && !campoPostgres(c).lista;
  const porDefecto = texto ? `'${valor.replaceAll("'", "''")}'` : valor;
  // Se lee igual que un valor por defecto, que ya sabe qué admite cada tipo.
  const leido = DEFECTOS[motor]({
    ...c,
    porDefecto,
    autoincremento: false,
    nulo: true,
    unico: false,
    pk: false,
  });
  if ('error' in leido) {
    // Una dirección IP, un rango: el motor los lee de un texto.
    return leido.error === tr(SOLO_EXPRESION) && !/^\(.*\)$/s.test(valor.trim())
      ? { sql: `'${valor.replaceAll('\0', '').replaceAll("'", "''")}'` }
      : leido;
  }
  const sql = leido.sql.replace(/^DEFAULT /, '');
  return sql ? { sql } : { error: tr(SOLO_EXPRESION) };
}

/** Las tablas en un orden en que cada una va después de las que apunta. */
export function porForaneas(c: ContenidoDiagrama, tablas: Tabla[]): Tabla[] {
  const porId = new Map(tablas.map((t) => [t.id, t]));
  const listas = new Set<Tabla>();
  const abiertas = new Set<Tabla>();
  const destinos = Map.groupBy(c.relaciones, (r) => r.origen);
  const poner = (t: Tabla) => {
    if (listas.has(t) || abiertas.has(t)) return;
    abiertas.add(t);
    for (const r of destinos.get(t.id) ?? []) {
      const otra = porId.get(r.destino);
      if (otra) poner(otra);
    }
    listas.add(t);
  };
  tablas.forEach(poner);
  return [...listas];
}

/** Las filas de cada tabla: las que cambió la persona, o las que inventa Esquemia. */
export class Ejemplos {
  readonly #motor: Motor;
  readonly #c: ContenidoDiagrama;
  readonly #propias: Map<string, Fila[]>;

  constructor(motor: Motor, c: ContenidoDiagrama, prueba?: Prueba) {
    this.#motor = motor;
    this.#c = c;
    this.#propias = new Map(prueba?.datos.map((d) => [d.tabla, d.filas]));
  }

  /** Si la persona cambió las filas de esta tabla. */
  propias = (t: Tabla) => this.#propias.has(t.id);

  filas(t: Tabla): Fila[] {
    const suyas = this.#propias.get(t.id);
    const inventar = (n: number) => this.inventada(t, n);
    if (!suyas) return Array.from({ length: this.#cuantas(t) }, (_, i) => inventar(i + 1));
    // Un campo que se agregó después de escribir las filas también necesita algo.
    return suyas.map((fila, i) => {
      const nueva = inventar(i + 1);
      const faltan = t.campos.filter(
        (x) => !(x.id in fila) && x.id in nueva && !x.nulo && x.porDefecto === null,
      );
      return { ...fila, ...Object.fromEntries(faltan.map((x) => [x.id, nueva[x.id] ?? null])) };
    });
  }

  /** Si un campo no se repite y tiene pocas opciones, no caben más filas. */
  #cuantas(t: Tabla, vistas = new Set<string>()): number {
    if (vistas.has(t.id)) return FILAS_DE_EJEMPLO;
    vistas.add(t.id);
    const claves = t.campos.filter((x) => x.pk);
    const solos = t.campos.filter((x) => x.unico || (x.pk && claves.length === 1));
    return solos.reduce((n, x) => {
      const apunta = this.#destino(t, x);
      if (apunta && apunta.tabla.id !== t.id)
        return Math.min(n, this.#cuantas(apunta.tabla, vistas));
      const opciones = x.valores.length || deLaCondicion(t, x).length;
      return Math.min(n, opciones || (/^bool/i.test(x.tipo) ? 2 : n));
    }, FILAS_DE_EJEMPLO);
  }

  /** El campo al que apunta una clave foránea. */
  #destino(t: Tabla, x: Campo): { tabla: Tabla; campo: Campo } | null {
    for (const r of this.#c.relaciones) {
      const par = r.origen === t.id ? r.pares.find((p) => p.origen === x.id) : undefined;
      const tabla = par && this.#c.tablas.find((y) => y.id === r.destino);
      const campo = tabla?.campos.find((y) => y.id === par?.destino);
      if (tabla && campo) return { tabla, campo };
    }
    return null;
  }

  /** La fila `n` que inventa Esquemia. Lo que la base numera sola no va. */
  inventada(t: Tabla, n: number): Fila {
    const fila = this.#suelta(t, n);
    // `hora_fin > hora_inicio`: al que va después le toca un valor más adelante.
    for (const { expresion } of t.restricciones) {
      const [, uno = '', signo, otro = ''] = COMPARACION.exec(expresion) ?? [];
      const [a, b] = [uno, otro].map((x) =>
        t.campos.find((y) => y.nombre.toLowerCase() === x.toLowerCase()),
      );
      const mayor = signo?.startsWith('>') ? a : b;
      if (!a || !b || !mayor || typeof fila[mayor.id] !== 'string') continue;
      fila[mayor.id] = valorDeEjemplo(this.#motor, t, mayor, n + 10);
    }
    return fila;
  }

  #suelta(t: Tabla, n: number): Fila {
    return Object.fromEntries(
      t.campos.flatMap((x) => {
        if (x.autoincremento || this.#loPoneElMotor(x)) return [];
        return [[x.id, this.#valor(t, x, n, new Set())]];
      }),
    );
  }

  #loPoneElMotor = (x: Campo) =>
    campoPostgres(x).actualizar ||
    /^(rowversion|timestamp)$/i.test(this.#motor === 'sqlserver' ? x.tipo : '') ||
    // `now()` y compañía: lo natural es dejar que se llenen.
    (x.porDefecto !== null && /\(|^(current|local|sys)/i.test(x.porDefecto)) ||
    (this.#motor !== 'mongodb' && !tipoSqlDe(this.#motor, x.tipo));

  /** El de una clave foránea es el de la fila `n` a la que apunta. */
  #valor(t: Tabla, x: Campo, n: number, vistos: Set<string>): string | null {
    vistos.add(x.id);
    const apunta = this.#destino(t, x);
    if (apunta) {
      const { tabla: otra, campo: suyo } = apunta;
      // Una fila que apunta a su propia tabla todavía no tiene a cuál.
      if (otra.id === t.id && x.nulo) return null;
      const filas = this.#propias.get(otra.id);
      if (filas && !filas.length) return null;
      const cual = ((n - 1) % (filas?.length ?? this.#cuantas(otra))) + 1;
      const escrito = filas?.[cual - 1]?.[suyo.id];
      if (escrito !== undefined) return escrito;
      if (suyo.autoincremento) return String(cual);
      if (filas) return null;
      if (!vistos.has(suyo.id)) return this.#valor(otra, suyo, cual, vistos);
    }
    const propio = this.#motor === 'postgresql' && tipoPropioDe(this.#c, x);
    if (propio && !campoPostgres(x).lista) return valorPropio(this.#c, propio, n, t.nombre);
    return valorDeEjemplo(this.#motor, t, x, n);
  }
}

/** El INSERT de una fila, o los campos cuyo valor no sirve. */
export function insertar(
  motor: MotorSql,
  t: Tabla,
  fila: Fila,
): { sql: string } | { errores: { campo: string; mensaje: string }[] } {
  const nombrar = NOMBRAR[motor];
  const suyos = t.campos.filter((x) => x.id in fila);
  const leidos = suyos.map((x) => ({ x, valor: valorSql(motor, x, fila[x.id] ?? null) }));
  const errores = leidos.flatMap(({ x, valor }) =>
    'error' in valor ? [{ campo: x.nombre, mensaje: valor.error }] : [],
  );
  if (errores.length) return { errores };
  const tabla = nombrar(t.nombre);
  if (!suyos.length) {
    if (motor === 'mysql' || motor === 'mariadb')
      return { sql: `INSERT INTO ${tabla} () VALUES ()` };
    if (motor === 'oracle') {
      const primero = nombrar(t.campos[0]?.nombre ?? '');
      return { sql: `INSERT INTO ${tabla} (${primero}) VALUES (DEFAULT)` };
    }
    return { sql: `INSERT INTO ${tabla} DEFAULT VALUES` };
  }
  const valores = leidos.map(({ valor }) => ('sql' in valor ? valor.sql : ''));
  return {
    sql: `INSERT INTO ${tabla} (${suyos.map((x) => nombrar(x.nombre)).join(', ')})\nVALUES (${valores.join(', ')})`,
  };
}
