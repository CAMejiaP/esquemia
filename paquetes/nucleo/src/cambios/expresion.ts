/**
 * Compara expresiones SQL por lo que dicen y no por cómo están escritas. Cada motor guarda las
 * suyas a su manera: `x IN ('a', 'b')` vuelve como `x = ANY (ARRAY['a'::text, 'b'::text])` de
 * PostgreSQL y como `[x]='b' OR [x]='a'` de SQL Server.
 *
 * Lo que no se sabe leer se compara tal cual: en la duda, dos expresiones son distintas.
 */

type Pieza = { clase: 'texto' | 'nombre' | 'palabra' | 'numero' | 'signo'; valor: string };

type Nodo =
  { op: 'texto' | 'numero' | 'nombre' | 'palabra'; valor: string } | { op: string; hijos: Nodo[] };

/** Las piezas de una expresión, según si una barra sirve de escape dentro de un texto. */
const piezaCon = (texto: string) => new RegExp(`\\s+|(${texto})|${RESTO.source}`, 'uy');
const RESTO =
  /("(?:[^"]|"")+"|`(?:[^`]|``)+`|\[(?:[^\]]|\]\])+\])|(0x[0-9a-f]*|\d+(?:\.\d*)?(?:e[+-]?\d+)?|\.\d+)|([\p{L}_@#$][\p{L}\p{N}_@#$]*)|(::|<=>|<>|!=|<=|>=|\|\||->>|->|!~~\*?|!~\*?|~~\*?|~\*?|@>|<@|&&|[-+*/%(),.=<>[\]:?^&|])/u;
const CON_BARRAS = piezaCon(String.raw`(?:_\w+|[NnEe])?'(?:[^'\\]|\\[^]|'')*'`);
const SIN_BARRAS = piezaCon(String.raw`[Ee]'(?:[^'\\]|\\[^]|'')*'|[Nn]?'(?:[^']|'')*'`);

class NoSeLee extends Error {}

/** Una expresión corta puede pedir un trabajo enorme. Al pasarse de lo razonable, no se lee. */
let quedan = 0;
function gastar() {
  if (--quedan < 0) throw new NoSeLee();
}

function partir(texto: string, { corchetes, barras, une }: OpcionesExpresion): Pieza[] {
  const piezas: Pieza[] = [];
  const pieza = barras ? CON_BARRAS : SIN_BARRAS;
  pieza.lastIndex = 0;
  while (pieza.lastIndex < texto.length) {
    const desde = pieza.lastIndex;
    let m = pieza.exec(texto);
    // En PostgreSQL, `ARRAY['a']` no es un nombre entre corchetes.
    if (m?.[2]?.startsWith('[') && !corchetes) {
      piezas.push({ clase: 'signo', valor: '[' });
      pieza.lastIndex = desde + 1;
      continue;
    }
    if (!m) throw new NoSeLee();
    const [, cadena, citado, numero, palabra, signo] = m;
    if (cadena) {
      const dentro = cadena.slice(cadena.indexOf("'") + 1, -1);
      const unido = une ? dentro.replace(/\\\r?\n/g, '') : dentro;
      const escapa = barras || /^e/i.test(cadena);
      const valor = unido.replace(escapa ? /''|\\'/g : /''/g, "'");
      piezas.push({ clase: 'texto', valor });
    } else if (citado) {
      const fin = citado.at(-1) ?? '';
      piezas.push({ clase: 'nombre', valor: citado.slice(1, -1).replaceAll(fin + fin, fin) });
    } else if (numero) piezas.push({ clase: 'numero', valor: numeroCanonico(numero) });
    else if (palabra) piezas.push({ clase: 'palabra', valor: palabra.toLowerCase() });
    else if (signo) piezas.push({ clase: 'signo', valor: signo });
    m = null;
  }
  return piezas;
}

/** `0.00`, `+0` y `.0` son el mismo número. */
export function numeroCanonico(texto: string): string {
  if (/^[+-]?[\d.]+e/i.test(texto.trim())) return String(Number(texto));
  const [, signo = '', enteros = '', decimales = ''] =
    /^([+-]?)0*(\d*)(?:\.(\d*?)0*)?$/.exec(texto.trim()) ?? [];
  if (!enteros && !decimales) return /^[+-]?[0.]+$/.test(texto.trim()) ? '0' : texto.toLowerCase();
  return `${signo === '-' ? '-' : ''}${enteros || '0'}${decimales && `.${decimales}`}`;
}

/** Funciones que son la misma con otro nombre. */
const IGUALES: Record<string, string> = {
  now: 'current_timestamp',
  getdate: 'current_timestamp',
  localtimestamp: 'current_timestamp',
  curdate: 'current_date',
  curtime: 'current_time',
  character_length: 'char_length',
  substr: 'substring',
  lcase: 'lower',
  ucase: 'upper',
  pow: 'power',
};

/** En MySQL y MariaDB, `LENGTH` cuenta bytes. En los demás cuenta letras. */
const DE_MYSQL: Record<string, string> = { octet_length: 'length' };

const COMPARAR: Record<string, string> = {
  '=': '=',
  '<>': '<>',
  '!=': '<>',
  '<': '<',
  '>': '>',
  '<=': '<=',
  '>=': '>=',
  '<=>': '<=>',
  '~~': 'like',
  '!~~': 'no like',
  '~~*': 'ilike',
  '!~~*': 'no ilike',
  '~': '~',
  '!~': 'no ~',
  '~*': '~*',
  '!~*': 'no ~*',
  '@>': '@>',
  '<@': '<@',
  '&&': '&&',
};

const NUMERICOS =
  /^(?!interval)(int|integer|bigint|smallint|tinyint|numeric|decimal|real|double|float|number|money)/;

/** PostgreSQL agrega estos cambios de tipo por su cuenta, y no cambian lo que se compara. */
const SIN_EFECTO = /^(text|character|varchar|bpchar|char|numeric|double)$/;

class Analizador {
  private i = 0;
  private readonly piezas: Pieza[];
  private readonly barras: boolean;
  private readonly renombrar: (nombre: string) => string;

  constructor(piezas: Pieza[], renombrar: (nombre: string) => string, barras = false) {
    this.piezas = piezas;
    this.barras = barras;
    this.renombrar = renombrar;
  }

  entera(): Nodo {
    const nodo = this.disyuncion();
    if (this.i < this.piezas.length) throw new NoSeLee();
    return nodo;
  }

  private es(clase: Pieza['clase'], ...valores: string[]): boolean {
    const pieza = this.piezas[this.i];
    return pieza?.clase === clase && valores.includes(pieza.valor);
  }

  private signo(...valores: string[]): string {
    if (!this.es('signo', ...valores)) return '';
    return this.piezas[this.i++]?.valor ?? '';
  }

  private palabra(...valores: string[]): string {
    if (!this.es('palabra', ...valores)) return '';
    return this.piezas[this.i++]?.valor ?? '';
  }

  private exigir(signo: string) {
    if (!this.signo(signo)) throw new NoSeLee();
  }

  private disyuncion(): Nodo {
    const hijos = [this.conjuncion()];
    while (this.palabra('or')) hijos.push(this.conjuncion());
    return hijos.length > 1 ? unir('or', hijos) : (hijos[0] as Nodo);
  }

  private conjuncion(): Nodo {
    const hijos = [this.negacion()];
    while (this.palabra('and')) hijos.push(this.negacion());
    return hijos.length > 1 ? unir('and', hijos) : (hijos[0] as Nodo);
  }

  private negacion(): Nodo {
    return this.palabra('not') ? negar(this.negacion()) : this.comparacion();
  }

  private comparacion(): Nodo {
    let izquierda = this.suma();
    for (;;) {
      if (this.palabra('is')) {
        const no = !!this.palabra('not');
        const que = this.palabra('null', 'true', 'false', 'json', 'unknown');
        if (!que) throw new NoSeLee();
        const nodo = { op: `is ${que}`, hijos: [izquierda] };
        izquierda = no ? negar(nodo) : nodo;
        continue;
      }
      const antes = this.i;
      const no = !!this.palabra('not');
      const cual = this.palabra('in', 'between', 'like', 'ilike', 'regexp', 'rlike');
      if (!cual) {
        this.i = antes;
        const signo = this.signo(...Object.keys(COMPARAR));
        if (!signo) return izquierda;
        const op = COMPARAR[signo] ?? signo;
        const todos = this.palabra('any', 'all');
        if (todos) {
          this.exigir('(');
          const lista = this.disyuncion();
          this.exigir(')');
          if (!('hijos' in lista) || lista.op !== 'lista') throw new NoSeLee();
          if (todos === 'any' && op === '=') izquierda = enLista(izquierda, lista.hijos);
          else if (todos === 'all' && op === '<>') {
            izquierda = negar(enLista(izquierda, lista.hijos));
          } else throw new NoSeLee();
          continue;
        }
        const derecha = this.suma();
        izquierda = op.startsWith('no ')
          ? negar({ op: op.slice(3), hijos: [izquierda, derecha] })
          : op === '<>'
            ? negar({ op: '=', hijos: [izquierda, derecha] })
            : { op, hijos: [izquierda, derecha] };
        continue;
      }
      let nodo: Nodo;
      if (cual === 'in') {
        this.exigir('(');
        const hijos = [this.disyuncion()];
        while (this.signo(',')) hijos.push(this.disyuncion());
        this.exigir(')');
        nodo = enLista(izquierda, hijos);
      } else if (cual === 'between') {
        const desde = this.suma();
        if (!this.palabra('and')) throw new NoSeLee();
        const hasta = this.suma();
        nodo = unir('and', [
          { op: '>=', hijos: [izquierda, desde] },
          { op: '<=', hijos: [izquierda, hasta] },
        ]);
      } else if (cual === 'regexp' || cual === 'rlike') {
        nodo = { op: 'f:regexp_like', hijos: [izquierda, this.suma()] };
      } else {
        const hijos = [izquierda, this.suma()];
        if (this.palabra('escape')) hijos.push(this.suma());
        nodo = { op: cual, hijos };
      }
      izquierda = no ? negar(nodo) : nodo;
    }
  }

  private suma(): Nodo {
    let izquierda = this.producto();
    for (;;) {
      const op = this.signo('+', '-', '||', '->', '->>', '&', '|', '^');
      if (!op) return izquierda;
      izquierda = concatenar(op, izquierda, this.producto());
    }
  }

  private producto(): Nodo {
    let izquierda = this.unario();
    for (;;) {
      // MariaDB guarda `a % 2` como `a MOD 2`.
      const op = this.signo('*', '/', '%') || (this.palabra('mod') && '%') || this.palabra('div');
      if (!op) return izquierda;
      izquierda = { op, hijos: [izquierda, this.unario()] };
    }
  }

  private unario(): Nodo {
    if (this.signo('+')) return this.unario();
    if (this.signo('-')) {
      const nodo = this.unario();
      return nodo.op === 'numero' && 'valor' in nodo
        ? { op: 'numero', valor: numeroCanonico(`-${nodo.valor}`) }
        : { op: 'menos', hijos: [nodo] };
    }
    let nodo = this.simple();
    for (;;) {
      if (this.signo('::')) {
        nodo = convertir(nodo, this.tipo());
      } else if (this.es('palabra', 'at')) {
        this.i++;
        if (!this.palabra('time') || !this.palabra('zone')) throw new NoSeLee();
        nodo = { op: 'en zona', hijos: [nodo, this.simple()] };
        while (this.signo('::')) this.tipo();
      } else if (this.palabra('collate')) {
        const pieza = this.piezas[this.i++];
        nodo = { op: `collate ${pieza?.valor.toLowerCase()}`, hijos: [nodo] };
      } else return nodo;
    }
  }

  /** Un tipo, como los que siguen a `::`. */
  private tipo(): string {
    const pieza = this.piezas[this.i++];
    let tipo = pieza?.valor.toLowerCase() ?? '';
    while (this.signo('.')) tipo = this.piezas[this.i++]?.valor.toLowerCase() ?? '';
    if (this.palabra('varying')) tipo = 'varchar';
    if (this.palabra('precision')) tipo = 'double';
    tipo = { character: 'char', bpchar: 'char', integer: 'int', decimal: 'numeric' }[tipo] ?? tipo;
    if (this.es('signo', '(')) {
      while (!this.es('signo', ')')) tipo += this.siguiente();
      tipo += this.siguiente();
    }
    while (this.palabra('with', 'without', 'time', 'zone')) {}
    if (this.palabra('charset')) this.i++;
    if (this.palabra('character') && this.palabra('set')) this.i++;
    while (this.signo('[')) while (!this.signo(']')) this.siguiente();
    return tipo;
  }

  private siguiente(): string {
    const pieza = this.piezas[this.i++];
    if (!pieza) throw new NoSeLee();
    return pieza.valor;
  }

  private simple(): Nodo {
    gastar();
    if (this.signo('(')) {
      const nodo = this.disyuncion();
      if (this.signo(',')) {
        const hijos = [nodo, this.disyuncion()];
        while (this.signo(',')) hijos.push(this.disyuncion());
        this.exigir(')');
        return { op: 'fila', hijos };
      }
      this.exigir(')');
      return nodo;
    }
    const pieza = this.piezas[this.i++];
    if (!pieza || pieza.clase === 'signo') throw new NoSeLee();
    if (pieza.clase === 'texto' || pieza.clase === 'numero') {
      return { op: pieza.clase, valor: pieza.valor };
    }
    if (pieza.clase === 'palabra') {
      if (pieza.valor === 'array' && this.signo('[')) {
        const hijos: Nodo[] = [];
        while (!this.signo(']')) {
          hijos.push(this.disyuncion());
          this.signo(',');
        }
        return { op: 'lista', hijos };
      }
      if (pieza.valor === 'case') return this.caso();
      if (/^(and|or|not|in|is|between|like|then|when|else|end|select)$/.test(pieza.valor)) {
        throw new NoSeLee();
      }
      // `DATE '2026-01-31'`.
      const siguiente = this.piezas[this.i];
      if (/^(date|time|timestamp|interval)$/.test(pieza.valor) && siguiente?.clase === 'texto') {
        this.i++;
        return { op: 'texto', valor: siguiente.valor };
      }
    }
    let nombre = pieza.valor;
    while (this.signo('.')) nombre = this.piezas[this.i++]?.valor ?? '';
    if (this.signo('(')) {
      const hijos: Nodo[] = [];
      if (/^(cast|try_cast)$/i.test(nombre)) {
        const nodo = this.disyuncion();
        if (!this.palabra('as')) throw new NoSeLee();
        const tipo = this.tipo();
        this.exigir(')');
        return convertir(nodo, tipo);
      }
      if (/^convert$/i.test(nombre)) {
        const antes = this.i;
        const tipo = this.tipo();
        if (this.signo(',')) {
          const nodo = this.disyuncion();
          if (this.signo(')')) return convertir(nodo, tipo);
        }
        this.i = antes;
      }
      if (/^extract$/i.test(nombre)) {
        const parte = this.siguiente();
        if (!this.palabra('from')) throw new NoSeLee();
        const nodo = this.disyuncion();
        this.exigir(')');
        return { op: `extract ${parte}`, hijos: [nodo] };
      }
      while (!this.signo(')')) {
        if (this.signo('*')) hijos.push({ op: 'palabra', valor: '*' });
        else hijos.push(this.disyuncion());
        if (!this.signo(',') && !this.es('signo', ')')) throw new NoSeLee();
      }
      const bajo = nombre.toLowerCase();
      if (bajo === 'mod' && hijos.length === 2) return { op: '%', hijos };
      const igual = IGUALES[bajo] ?? (this.barras ? DE_MYSQL[bajo] : undefined) ?? bajo;
      return hijos.length || !/^current_/.test(igual)
        ? { op: `f:${igual}`, hijos }
        : { op: 'palabra', valor: igual };
    }
    if (
      pieza.clase === 'palabra' &&
      /^(current_\w+|null|true|false|localtimestamp)$/.test(nombre)
    ) {
      return { op: 'palabra', valor: IGUALES[nombre] ?? nombre };
    }
    return { op: 'nombre', valor: this.renombrar(nombre) };
  }

  private caso(): Nodo {
    const hijos: Nodo[] = this.es('palabra', 'when') ? [] : [this.disyuncion()];
    const op = hijos.length ? 'case de' : 'case';
    while (this.palabra('when')) {
      hijos.push(this.disyuncion());
      if (!this.palabra('then')) throw new NoSeLee();
      hijos.push(this.disyuncion());
    }
    if (this.palabra('else')) hijos.push({ op: 'else', hijos: [this.disyuncion()] });
    if (!this.palabra('end')) throw new NoSeLee();
    return { op, hijos };
  }
}

/** `'a' + 'b'` es el texto `'ab'`. */
function concatenar(op: string, a: Nodo, b: Nodo): Nodo {
  const textos = a.op === 'texto' && b.op === 'texto' && 'valor' in a && 'valor' in b;
  return textos && (op === '+' || op === '||')
    ? { op: 'texto', valor: a.valor + b.valor }
    : { op, hijos: [a, b] };
}

/** `x::int`, `CAST(x AS int)` y `CONVERT(int, x)` hacen lo mismo. */
function convertir(nodo: Nodo, tipo: string): Nodo {
  const literal = 'valor' in nodo && /^(texto|numero|palabra)$/.test(nodo.op);
  if (literal && nodo.op === 'texto' && NUMERICOS.test(tipo)) {
    return { op: 'numero', valor: numeroCanonico(nodo.valor) };
  }
  if (SIN_EFECTO.test(tipo) || (literal && !tipo.includes('('))) return nodo;
  return { op: `como ${tipo}`, hijos: [nodo] };
}

const CONTRARIOS: Record<string, string> = { '<': '>=', '>=': '<', '>': '<=', '<=': '>' };

/** MySQL y MariaDB guardan `NOT (a > 3 OR b = 1)` como `a <= 3 AND b <> 1`. */
function negar(nodo: Nodo): Nodo {
  gastar();
  if (!('hijos' in nodo)) return { op: 'not', hijos: [nodo] };
  if (nodo.op === 'not') return nodo.hijos[0] as Nodo;
  if (nodo.op === 'or' || nodo.op === 'and') {
    return unir(nodo.op === 'or' ? 'and' : 'or', nodo.hijos.map(negar));
  }
  const contrario = CONTRARIOS[nodo.op];
  return contrario ? { op: contrario, hijos: nodo.hijos } : { op: 'not', hijos: [nodo] };
}

function enLista(izquierda: Nodo, valores: Nodo[]): Nodo {
  const unicos = new Map(valores.map((x) => [escribir(x), x]));
  const orden = [...unicos.keys()].sort().map((k) => unicos.get(k) as Nodo);
  return orden.length === 1
    ? { op: '=', hijos: [izquierda, orden[0] as Nodo] }
    : { op: 'in', hijos: [izquierda, ...orden] };
}

/**
 * Junta `(a AND b) AND c`, y convierte `x = 1 OR x = 2` en `x IN (1, 2)` y `x <> 1 AND x <> 2` en
 * `x NOT IN (1, 2)`.
 */
function unir(op: 'and' | 'or', hijos: Nodo[]): Nodo {
  const planos = hijos.flatMap((h) => (h.op === op && 'hijos' in h ? h.hijos : [h]));
  if (op === 'or') {
    const lista = unaLista(planos);
    if (lista) return lista;
  } else if (planos.length > 1 && planos.every((h) => h.op === 'not')) {
    const lista = unaLista(planos.map(negar));
    if (lista) return negar(lista);
  }
  return { op, hijos: planos };
}

/** `x = 1` y `x IN (2, 3)`, juntos en `x IN (1, 2, 3)`. Nulo si no son todos del mismo campo. */
function unaLista(planos: Nodo[]): Nodo | null {
  const lados = planos.map((h) => ('hijos' in h && /^(=|in)$/.test(h.op) ? h.hijos : null));
  const [primero] = lados;
  const mismo = primero && escribir(primero[0] as Nodo);
  if (mismo && lados.every((l) => l && escribir(l[0] as Nodo) === mismo)) {
    return enLista(
      primero[0] as Nodo,
      lados.flatMap((l) => l?.slice(1) ?? []),
    );
  }
  return null;
}

function escribir(nodo: Nodo): string {
  gastar();
  return 'hijos' in nodo
    ? `(${[nodo.op, ...nodo.hijos.map(escribir)].join(' ')})`
    : `${nodo.op}:${JSON.stringify(nodo.valor)}`;
}

export interface OpcionesExpresion {
  /** `[x]` es un nombre, como en SQL Server y SQLite. */
  corchetes?: boolean;
  /** Dentro de un texto, la barra sirve de escape, como en MySQL y MariaDB. */
  barras?: boolean;
  /** Una barra al final de una línea la une con la siguiente, como en SQL Server. */
  une?: boolean;
  /** Las mayúsculas distinguen un nombre entre comillas, como en PostgreSQL. */
  exacto?: boolean;
  /** Cómo se llama ahora un campo que cambió de nombre. */
  renombrar?(nombre: string): string;
}

/** La misma expresión, escrita siempre igual. */
export function expresionCanonica(texto: string, opciones: OpcionesExpresion = {}): string {
  const { exacto = false, renombrar = (x: string) => x } = opciones;
  const suyo = (nombre: string) => {
    const nuevo = renombrar(nombre);
    return exacto ? nuevo : nuevo.toLowerCase();
  };
  quedan = 2000 + 20 * texto.length;
  try {
    return escribir(new Analizador(partir(texto, opciones), suyo, opciones.barras).entera());
  } catch (e) {
    // Con miles de paréntesis, uno dentro de otro, se acaba la pila.
    if (!(e instanceof NoSeLee || e instanceof RangeError)) throw e;
    return texto.trim().replace(/\s+/g, ' ');
  }
}

/** Los nombres que usa una expresión, para saber qué campos toca. */
export function nombresUsados(texto: string, opciones: OpcionesExpresion = {}): string[] {
  try {
    return partir(texto, opciones).flatMap((p) =>
      p.clase === 'nombre' || p.clase === 'palabra' ? [p.valor.toLowerCase()] : [],
    );
  } catch (e) {
    if (!(e instanceof NoSeLee)) throw e;
    return texto.toLowerCase().match(/[\p{L}_][\p{L}\p{N}_]*/gu) ?? [];
  }
}
