import {
  type Campo,
  type ContenidoDiagrama,
  opcionesBase,
  type Relacion,
  type Tabla,
  type TipoPropio,
} from './diagrama.ts';
import { tr } from './idioma.ts';
import { type Defecto, fechaValida, HORA } from './mysql.ts';
import { objetosSql } from './objetos.ts';
import { nombreLibre } from './operaciones.ts';
import { campoPostgres, indicePostgres } from './tipos-postgres.ts';
import {
  esHeredado,
  extensionesDe,
  madresDe,
  tablasEnOrden,
  tiposEnOrden,
} from './tipos-propios.ts';

/** Bytes que admite un nombre. PostgreSQL recorta los más largos sin avisar de un error. */
export const BYTES_NOMBRE = 63;

export const bytesDe = (texto: string) => new TextEncoder().encode(texto).length;

/** No pueden ser el nombre de una tabla o un campo sin comillas. */
export const RESERVADAS: ReadonlySet<string> = new Set(
  `all analyse analyze and any array as asc asymmetric authorization binary both case cast check
  collate collation column concurrently constraint create cross current_catalog current_date
  current_role current_schema current_time current_timestamp current_user default deferrable desc
  distinct do else end except false fetch for foreign freeze from full grant group having ilike in
  initially inner intersect into is isnull join lateral leading left like limit localtime
  localtimestamp natural not notnull null offset on only or order outer overlaps placing primary
  references returning right select session_user similar some symmetric system_user table
  tablesample then to trailing true union unique user using variadic verbose when where window
  with`.split(/\s+/),
);

/** Tienen un uso propio en algunas partes de SQL: con comillas nunca se confunden. */
const CON_COMILLAS = new Set(
  `between bigint bit boolean char character coalesce dec decimal exists extract float greatest
  grouping inout int integer interval json json_array json_arrayagg json_exists json_object
  json_objectagg json_query json_scalar json_serialize json_table json_value least merge_action
  national nchar none normalize nullif numeric out overlay position precision real row setof
  smallint substring time timestamp treat trim values varchar xmlattributes xmlconcat xmlelement
  xmlexists xmlforest xmlnamespaces xmlparse xmlpi xmlroot xmlserialize xmltable`.split(/\s+/),
);

/** Sin comillas cuando no hacen falta, como los escribe quien usa PostgreSQL. */
export const nombrePostgres = (nombre: string) =>
  /^[a-z_][a-z0-9_]*$/.test(nombre) && !RESERVADAS.has(nombre) && !CON_COMILLAS.has(nombre)
    ? nombre
    : `"${nombre.replaceAll('"', '""')}"`;

// La barra invertida no es especial dentro de un texto, y el carácter nulo no se puede guardar.
export const textoPostgres = (texto: string) =>
  `'${texto.replaceAll('\0', '').replaceAll("'", "''")}'`;
const lista = (nombres: string[]) => `(${nombres.map(nombrePostgres).join(', ')})`;

const TEXTO_O_NOMBRE = /([\p{L}\p{N}_$]*)('(?:[^']|'')*'|"(?:[^"]|"")*")/gu;

/** Cambia los textos por `''` y los nombres entre comillas por lo que devuelva `alNombrar`. */
export const sinTextos = (expresion: string, alNombrar = (_: string) => ' x ') =>
  expresion.replace(TEXTO_O_NOMBRE, (_, antes: string, trozo: string) =>
    trozo.startsWith("'")
      ? `${antes}''`
      : `${antes}${alNombrar(trozo.slice(1, -1).replaceAll('""', '"'))}`,
  );

/**
 * Comprueba que una expresión se pueda poner entre paréntesis sin cerrarlos antes de tiempo ni
 * comentar el resto del script. No admite `E'…'` ni `$$…$$`, que siguen otras reglas para terminar, ni `\`, con la que psql ejecuta sus propias órdenes. No comprueba que PostgreSQL la
 * entienda.
 */
export function expresionCerradaPostgres(expresion: string): boolean {
  let especial = false;
  const limpia = expresion.replace(TEXTO_O_NOMBRE, (_, antes: string) => {
    if (/^e$/i.test(antes)) especial = true;
    return `${antes} x `;
  });
  if (especial || /['"`;\\\0]|--|\/\*|\$[\p{L}\p{N}_]*\$/u.test(limpia) || !limpia.trim()) {
    return false;
  }
  let nivel = 0;
  for (const letra of limpia) {
    if (letra === '(') nivel++;
    if (letra === ')' && --nivel < 0) return false;
  }
  return nivel === 0;
}

const BITS: Record<string, bigint> = { smallint: 15n, integer: 31n, bigint: 63n };

const MOMENTO =
  /^(now\s*\(\s*\)|(current_timestamp|localtimestamp)(\s*\(\s*[0-6]\s*\))?|current_date)$/i;
const FUNCIONES: Record<string, RegExp> = {
  timestamptz: MOMENTO,
  timestamp: MOMENTO,
  date: MOMENTO,
  time: /^(current_time|localtime)(\s*\(\s*[0-6]\s*\))?$/i,
  uuid: /^gen_random_uuid\s*\(\s*\)$/i,
};

const ZONA = /(?:\s?(?:Z|[+-](?:0\d|1[0-4])(?::?[0-5]\d)?))$/i;
const UNIDADES =
  'microseconds?|milliseconds?|seconds?|secs?|minutes?|mins?|hours?|days?|weeks?|months?|mons?|years?';
const INTERVALO = new RegExp(
  String.raw`^(?=\S)([+-]?\d{1,6}(\.\d{1,6})?\s*(${UNIDADES})(\s+|$))*([+-]?\d{1,4}:[0-5]\d(:[0-5]\d(\.\d{1,6})?)?)?$`,
  'i',
);

/** Tipo de un campo sin contar si es una lista ni el nombre de su enum. */
export const conParametros = ({ tipo, parametros }: Pick<Campo, 'tipo' | 'parametros'>) =>
  `${tipo}${parametros && `(${parametros.replace(',', ', ')})`}`;

/** Si el número, ya redondeado a los decimales del campo, cabe en su precisión. */
function cabe(numero: string, parametros: string): boolean {
  // Si la precisión está mal escrita, el revisor ya lo dice.
  if (!/^\d+(,\d+)?$/.test(parametros)) return true;
  const [precision = 0, escala = 0] = parametros.split(',').map(Number);
  const [enteros = '', decimales = ''] = numero.replace(/^[+-]/, '').split('.');
  const guardado = BigInt(enteros + decimales.slice(0, escala).padEnd(escala, '0'));
  const sube = Number(decimales[escala] ?? 0) >= 5 ? 1n : 0n;
  return guardado + sube < 10n ** BigInt(precision);
}

/** Comprueba un valor escrito tal cual y devuelve cómo se pone en el script. */
function literal(campo: Campo, texto: string): Defecto {
  const { tipo, parametros } = campo;
  const escrito = texto.trim();
  const noCabe: Defecto = {
    error: tr('no cabe en {conParametros}', { conParametros: conParametros(campo) }),
  };
  const comoTexto: Defecto = { sql: textoPostgres(texto) };
  const bits = BITS[tipo];
  if (bits) {
    if (!/^[+-]?\d{1,30}$/.test(escrito)) return { error: tr('debe ser un número entero') };
    const valor = BigInt(escrito.replace('+', ''));
    const tope = 2n ** bits;
    return valor >= tope || valor < -tope ? noCabe : { sql: String(valor) };
  }
  switch (tipo) {
    case 'numeric':
      if (!/^[+-]?\d{1,1000}(\.\d{1,1000})?$/.test(escrito))
        return { error: tr('debe ser un número') };
      return cabe(escrito, parametros) ? { sql: escrito } : noCabe;
    case 'real':
    case 'double precision': {
      if (!/^[+-]?\d+(\.\d+)?(e[+-]?\d{1,3})?$/i.test(escrito)) {
        return { error: tr('debe ser un número') };
      }
      const valor = tipo === 'real' ? Math.fround(Number(escrito)) : Number(escrito);
      const desaparece = valor === 0 && /[1-9]/.test(escrito.replace(/e.*/i, ''));
      return Number.isFinite(valor) && !desaparece ? { sql: escrito } : noCabe;
    }
    case 'boolean':
      return /^(true|false)$/i.test(escrito)
        ? { sql: escrito.toUpperCase() }
        : { error: tr('debe ser TRUE o FALSE') };
    case 'text':
    case 'citext':
      return comoTexto;
    case 'money':
      return /^-?\d{1,15}(\.\d{1,2})?$/.test(escrito)
        ? { sql: escrito }
        : { error: tr('debe ser un número') };
    case 'timetz':
      return HORA.test(escrito.replace(ZONA, ''))
        ? { sql: textoPostgres(escrito) }
        : { error: tr('debe ser una hora como 08:30:00-06:00') };
    case 'varchar':
    case 'char': {
      const largo = parametros || (tipo === 'char' ? '1' : '');
      return largo && [...texto].length > Number(largo) ? noCabe : comoTexto;
    }
    case 'enum':
      return campo.valores.includes(texto)
        ? comoTexto
        : { error: tr('debe ser uno de los valores permitidos') };
    case 'date':
      return fechaValida(escrito)
        ? { sql: textoPostgres(escrito) }
        : { error: tr('debe ser una fecha como 2026-01-31, o CURRENT_DATE') };
    case 'time':
      return HORA.test(escrito)
        ? { sql: textoPostgres(escrito) }
        : { error: tr('debe ser una hora como 08:30:00, o LOCALTIME') };
    case 'timestamptz':
    case 'timestamp': {
      const [fecha = '', hora] = escrito.split(/[ T](.*)/s);
      const sinZona = tipo === 'timestamptz' ? hora?.replace(ZONA, '') : hora;
      return fechaValida(fecha) && (sinZona === undefined || HORA.test(sinZona))
        ? { sql: textoPostgres(escrito) }
        : { error: tr('debe ser now() o una fecha como 2026-01-31 08:30:00') };
    }
    case 'interval':
      return INTERVALO.test(escrito)
        ? { sql: textoPostgres(escrito) }
        : { error: tr('debe ser una duración en inglés, como 30 minutes o 1 day') };
    case 'uuid':
      return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(escrito)
        ? { sql: textoPostgres(escrito) }
        : { error: tr('debe ser un UUID, o gen_random_uuid()') };
    case 'json':
    case 'jsonb':
      try {
        JSON.parse(texto);
        return comoTexto;
      } catch {
        return { error: tr('no es un JSON válido') };
      }
    case 'bytea':
      return !texto.includes('\\') || /^\\x([0-9a-f]{2})*$/i.test(texto)
        ? comoTexto
        : { error: tr('debe ser un texto sin \\, o bytes como \\x1f2e') };
    case 'bit':
    case 'varbit': {
      const [, digitos] = /^(?:b')?([01]+)'?$/i.exec(escrito) ?? [];
      if (!digitos) return { error: tr('debe tener solo ceros y unos') };
      const largo = Number(parametros || (tipo === 'bit' ? 1 : Number.POSITIVE_INFINITY));
      const bien = tipo === 'bit' ? digitos.length === largo : digitos.length <= largo;
      return bien
        ? { sql: `B'${digitos}'` }
        : { error: tr('no tiene los bits de {tipo}({largo})', { tipo, largo }) };
    }
  }
  return { error: tr('este tipo solo admite una expresión entre paréntesis') };
}

/** Convierte lo que la persona escribió como valor por defecto en su cláusula SQL. */
export function defectoPostgres(campo: Campo): Defecto {
  const escrito = campo.porDefecto?.trim() ?? '';
  if (campo.porDefecto === null || campo.autoincremento) return { sql: '' };
  const conValor = (d: Defecto): Defecto => ('sql' in d ? { sql: `DEFAULT ${d.sql}` } : d);
  if (/^null$/i.test(escrito)) {
    return campo.nulo ? conValor({ sql: 'NULL' }) : { error: tr('el campo no acepta NULL') };
  }
  if (escrito.startsWith('(') && escrito.endsWith(')')) {
    return expresionCerradaPostgres(escrito.slice(1, -1))
      ? conValor({ sql: escrito })
      : { error: tr('la expresión no está bien cerrada') };
  }
  // Quien ya conoce SQL suele escribir las comillas.
  const entreComillas = /^'(.*)'$/s.exec(escrito);
  const texto = entreComillas ? (entreComillas[1] ?? '').replaceAll("''", "'") : campo.porDefecto;

  if (campoPostgres(campo).lista) {
    const [, dentro] = /^\{([^{}"\\]*)\}$/.exec(texto.trim()) ?? [];
    if (dentro === undefined) {
      return {
        error: tr('debe ser una lista como {}, {uno,dos} o una expresión entre paréntesis'),
      };
    }
    for (const valor of dentro.trim() ? dentro.split(',').map((x) => x.trim()) : []) {
      if (!valor) return { error: tr('tiene un elemento vacío') };
      if (/^null$/i.test(valor)) continue;
      const suyo = literal(campo, valor);
      if ('error' in suyo) return { error: `${valor} ${suyo.error}` };
      if (/^b'/i.test(valor) && campo.tipo.endsWith('bit')) {
        return { error: tr('debe tener solo ceros y unos') };
      }
    }
    return conValor({ sql: textoPostgres(texto.trim()) });
  }
  if (!entreComillas && FUNCIONES[campo.tipo]?.test(escrito)) return conValor({ sql: escrito });
  return conValor(literal(campo, texto));
}

/** Recorta por letras completas hasta que quepa, y deja sitio para el número que evita repetirlo. */
export function nombreGeneradoPostgres(base: string, usados: string[]): string {
  const letras = [...base];
  while (bytesDe(letras.join('')) > BYTES_NOMBRE - 5) letras.pop();
  return nombreLibre(letras.join(''), usados, (n) => n);
}

/**
 * Cómo se llama en la base el tipo de cada campo que usa uno creado por alguien. A un campo `enum`
 * sin tipo propio se le crea el suyo, y `tipos` son esos. Una clave foránea usa el del campo al que
 * apunta: aunque tuvieran los mismos valores, dos tipos distintos no se pueden comparar.
 */
export function nombresEnum(c: ContenidoDiagrama): {
  porCampo: Map<string, string>;
  tipos: { nombre: string; valores: string[] }[];
} {
  const apunta = new Map(c.relaciones.flatMap((r) => r.pares.map((p) => [p.origen, p.destino])));
  for (const x of c.tablas.flatMap((t) => t.campos)) {
    if (x.postgres?.heredado !== undefined) apunta.set(x.id, x.postgres.heredado);
  }
  const raiz = (id: string) => {
    const vistos = new Set<string>();
    let actual = id;
    for (let sigue = apunta.get(actual); sigue && !vistos.has(sigue); sigue = apunta.get(actual)) {
      vistos.add(sigue);
      actual = sigue;
    }
    // En un ciclo, todos eligen el mismo.
    return vistos.has(id) ? ([...vistos].sort()[0] ?? id) : actual;
  };
  // Cada tabla crea también un tipo con su nombre.
  const usados = [...c.tablas, ...(c.tipos ?? [])].map((t) => t.nombre);
  const propios = new Map(c.tipos?.map((t) => [t.id, t.nombre]));
  const porCampo = new Map<string, string>();
  const tipos: { nombre: string; valores: string[] }[] = [];
  const campos = c.tablas.flatMap((t) =>
    t.campos.flatMap((x) => {
      const propio = propios.get(x.postgres?.propio ?? '');
      if (propio !== undefined) porCampo.set(x.id, propio);
      return x.tipo === 'enum' && propio === undefined ? [{ t, x }] : [];
    }),
  );
  for (const { t, x } of campos) {
    if (raiz(x.id) !== x.id) continue;
    const nombre = nombreGeneradoPostgres(`${t.nombre}_${x.nombre}`, usados);
    usados.push(nombre);
    porCampo.set(x.id, nombre);
    tipos.push({ nombre, valores: x.valores });
  }
  for (const { x } of campos) {
    const nombre = porCampo.get(raiz(x.id));
    if (nombre) porCampo.set(x.id, nombre);
  }
  return { porCampo, tipos };
}

/** El tipo de un campo. `enums` dice cómo se llama en SQL el tipo de cada campo con uno creado. */
export const tipoPostgresSql = (c: Campo, enums: Map<string, string>) => {
  const creado = enums.get(c.id);
  const tipo = creado === undefined ? conParametros(c) : `${creado}${parametrosDeOtro(c)}`;
  return `${tipo}${campoPostgres(c).lista ? '[]' : ''}`;
};

/** Los parámetros de un tipo que Esquemia no conoce, como `geometry(Point,4326)`. */
export const parametrosDeOtro = ({ tipo, parametros }: Pick<Campo, 'tipo' | 'parametros'>) =>
  tipo === 'otro' && /^[\p{L}\p{N}_ ,.-]+$/u.test(parametros) ? `(${parametros})` : '';

/** El valor por defecto como va en el script, o vacío. */
export function clausulaDefecto(c: Campo): string {
  const defecto = defectoPostgres(c);
  // El revisor ya marca los que no sirven; aquí se ven tal como se escribieron.
  return 'sql' in defecto ? defecto.sql : `DEFAULT ${textoPostgres(c.porDefecto ?? '')}`;
}

export const definicionPostgres = (c: Campo, enums: Map<string, string>, unicaClave = false) =>
  [
    nombrePostgres(c.nombre),
    tipoPostgresSql(c, enums),
    c.autoincremento && 'GENERATED BY DEFAULT AS IDENTITY',
    !c.nulo && !unicaClave && 'NOT NULL',
    clausulaDefecto(c),
    unicaClave && 'PRIMARY KEY',
  ]
    .filter(Boolean)
    .join(' ');

export const enumPostgres = (tipo: string, valores: string[]) =>
  `CREATE TYPE ${tipo} AS ENUM (${valores.map(textoPostgres).join(', ')});`;

/** Un campo de un grupo, como va en CREATE TYPE o en ALTER TYPE. */
export const partePostgres = (
  p: TipoPropio['campos'][number],
  nombreDe: (id: string) => string | undefined,
) => {
  const propio = p.propio === undefined ? undefined : nombreDe(p.propio);
  const tipo =
    propio === undefined ? conParametros(p) : `${nombrePostgres(propio)}${parametrosDeOtro(p)}`;
  return `${nombrePostgres(p.nombre)} ${tipo}${p.lista ? '[]' : ''}`;
};

/** La sentencia que crea un tipo propio. Vacía si es uno que ya está en la base. */
export function tipoPropioPostgres(
  t: TipoPropio,
  nombreDe: (id: string) => string | undefined,
): string {
  const nombre = nombrePostgres(t.nombre);
  if (t.clase === 'otro') return '';
  if (t.clase === 'lista') return enumPostgres(nombre, t.valores);
  if (t.clase === 'regla') {
    const regla = t.regla.trim() && `\n  CHECK (${t.regla.trim()})`;
    return `CREATE DOMAIN ${nombre} AS ${conParametros(t)}${regla};`;
  }
  const partes = t.campos.map((p) => partePostgres(p, nombreDe));
  return `CREATE TYPE ${nombre} AS (${partes.length ? `\n  ${partes.join(',\n  ')}\n` : ''});`;
}

export const comentarioTipo = (t: TipoPropio, texto = textoPostgres(t.comentario)) =>
  `COMMENT ON ${t.clase === 'regla' ? 'DOMAIN' : 'TYPE'} ${nombrePostgres(t.nombre)} IS ${texto};`;

/** `madres` son los nombres de las tablas de las que hereda. */
export function tablaPostgres(t: Tabla, enums: Map<string, string>, madres: string[] = []): string {
  const pk = t.campos.filter((c) => c.pk);
  // Lo heredado ya lo dice la madre, menos las claves: en una línea aparte.
  const sola = pk.length === 1 && !pk.some(esHeredado);
  const lineas = t.campos.flatMap((c) =>
    esHeredado(c)
      ? []
      : [`${definicionPostgres(c, enums, c.pk && sola)}${c.unico ? ' UNIQUE' : ''}`],
  );
  if (pk.length && !sola) lineas.push(`PRIMARY KEY ${lista(pk.map((c) => c.nombre))}`);
  for (const c of t.campos) {
    if (c.unico && esHeredado(c)) lineas.push(`UNIQUE ${lista([c.nombre])}`);
  }
  for (const r of t.restricciones) {
    const nombre = r.nombre && `CONSTRAINT ${nombrePostgres(r.nombre)} `;
    lineas.push(`${nombre}CHECK (${r.expresion.trim()})`);
  }
  const cuerpo = lineas.length ? `\n  ${lineas.join(',\n  ')}\n` : '';
  const hereda = madres.length ? ` INHERITS ${lista(madres)}` : '';
  return `CREATE TABLE ${nombrePostgres(t.nombre)} (${cuerpo})${hereda};${numerarHeredados(t)}`;
}

/** Que un campo se numere solo tampoco se hereda, y no se puede decir dentro de CREATE TABLE. */
export const numerarHeredados = (t: Tabla) =>
  t.campos
    .filter((c) => c.autoincremento && esHeredado(c))
    .map(
      (c) =>
        `\nALTER TABLE ${nombrePostgres(t.nombre)} ALTER COLUMN ${nombrePostgres(c.nombre)} ADD GENERATED BY DEFAULT AS IDENTITY;`,
    )
    .join('');

/** Las tablas de las que hereda, por su nombre. */
export const nombresMadres = (t: Tabla, tablas: Tabla[]) =>
  madresDe(t).flatMap((id) => tablas.find((x) => x.id === id)?.nombre ?? []);

export function indicesPostgres(t: Tabla, relaciones: Relacion[]): string[] {
  const nombreDe = (id: string) => t.campos.find((c) => c.id === id)?.nombre ?? '';
  const tabla = nombrePostgres(t.nombre);
  const cubiertos = [
    t.campos.filter((c) => c.pk).map((c) => c.id),
    ...t.campos.filter((c) => c.unico).map((c) => [c.id]),
  ];
  const lineas = t.indices.map((i) => {
    const { metodo, donde } = indicePostgres(i);
    if (metodo === 'btree' && !donde.trim()) cubiertos.push(i.campos);
    const usando = metodo === 'btree' ? '' : ` USING ${metodo}`;
    const parcial = donde.trim() && ` WHERE (${donde.trim()})`;
    return `CREATE ${i.unico ? 'UNIQUE ' : ''}INDEX ${nombrePostgres(i.nombre)} ON ${tabla}${usando} ${lista(i.campos.map(nombreDe))}${parcial};`;
  });
  // PostgreSQL no indexa las claves foráneas por su cuenta, y sin índice borrar en la otra tabla es lento.
  for (const r of relaciones.filter((r) => r.origen === t.id)) {
    const ids = [...new Set(r.pares.map((p) => p.origen))];
    const cubierto = cubiertos.some((campos) => {
      const primeros = campos.slice(0, ids.length);
      return ids.every((id) => primeros.includes(id));
    });
    if (cubierto) continue;
    lineas.push(`CREATE INDEX ON ${tabla} ${lista(ids.map(nombreDe))};`);
    cubiertos.push(ids);
  }
  return lineas;
}

export function comentariosPostgres(t: Tabla): string[] {
  const tabla = nombrePostgres(t.nombre);
  return [
    ...(t.comentario ? [`COMMENT ON TABLE ${tabla} IS ${textoPostgres(t.comentario)};`] : []),
    ...t.campos
      .filter((c) => c.comentario)
      .map(
        (c) =>
          `COMMENT ON COLUMN ${tabla}.${nombrePostgres(c.nombre)} IS ${textoPostgres(c.comentario)};`,
      ),
  ];
}

/** Los campos que guardan cuándo cambió su fila. */
export const marcasDe = (tablas: Tabla[]) =>
  tablas.flatMap((t) => t.campos.filter((c) => campoPostgres(c).actualizar).map((c) => ({ t, c })));

/** Una función por cada nombre de campo, y un disparador por tabla que la usa. */
export function disparadoresPostgres(
  marcas: { t: Tabla; c: Campo }[],
  ocupados: string[] = [],
): string[] {
  const funciones = new Map<string, string>();
  const partes: string[] = [];
  const disparadores: string[] = [];
  for (const { t, c } of marcas) {
    let funcion = funciones.get(c.nombre);
    if (!funcion) {
      funcion = nombreGeneradoPostgres(`set_${c.nombre}`, [...funciones.values(), ...ocupados]);
      funciones.set(c.nombre, funcion);
      const cuerpo = `\nBEGIN\n  NEW.${nombrePostgres(c.nombre)} := now();\n  RETURN NEW;\nEND\n`;
      partes.push(
        `CREATE OR REPLACE FUNCTION ${nombrePostgres(funcion)}() RETURNS trigger LANGUAGE plpgsql AS ${cuerpo.includes('$') ? textoPostgres(cuerpo) : `$$${cuerpo}$$`};`,
      );
    }
    disparadores.push(
      `CREATE TRIGGER ${nombrePostgres(funcion)} BEFORE UPDATE ON ${nombrePostgres(t.nombre)}\n  FOR EACH ROW EXECUTE FUNCTION ${nombrePostgres(funcion)}();`,
    );
  }
  return [...partes, ...disparadores];
}

export const extensionPostgres = (nombre: string) => `CREATE EXTENSION IF NOT EXISTS ${nombre};`;

/** Script completo. Solo es ejecutable si `revisarPostgres` no encuentra errores. */
export function generarPostgres(contenido: ContenidoDiagrama): string {
  const { tablas, relaciones, tipos = [] } = contenido;
  const partes: string[] = [];
  const base = opcionesBase(contenido);
  // Antes de cambiar de esquema: una extensión se instala una vez para toda la base.
  partes.push(extensionesDe(contenido).map(extensionPostgres).join('\n'));
  if (base.crear) {
    const nombre = nombrePostgres(base.nombre);
    partes.push(
      `CREATE SCHEMA IF NOT EXISTS ${nombre};\nSET search_path TO ${nombre}${base.nombre === 'public' ? '' : ', public'};`,
    );
  }
  const enums = nombresEnum(contenido);
  const enSql = new Map([...enums.porCampo].map(([id, nombre]) => [id, nombrePostgres(nombre)]));
  const deTipo = new Map(tipos.map((t) => [t.id, t.nombre]));
  partes.push(
    tiposEnOrden(tipos)
      .map((t) => tipoPropioPostgres(t, (id) => deTipo.get(id)))
      .filter(Boolean)
      .join('\n'),
    enums.tipos
      .map(({ nombre, valores }) => enumPostgres(nombrePostgres(nombre), valores))
      .join('\n'),
    ...tablasEnOrden(tablas).map((t) => tablaPostgres(t, enSql, nombresMadres(t, tablas))),
    tablas.flatMap((t) => indicesPostgres(t, relaciones)).join('\n'),
  );

  // Las claves foráneas van después de todas las tablas para que su orden no importe.
  for (const r of relaciones) {
    const origen = tablas.find((t) => t.id === r.origen);
    const destino = tablas.find((t) => t.id === r.destino);
    if (!origen || !destino) continue;
    const campos = (t: Tabla, ids: string[]) =>
      lista(ids.map((id) => t.campos.find((c) => c.id === id)?.nombre ?? ''));
    const propios = campos(
      origen,
      r.pares.map((p) => p.origen),
    );
    const ajenos = campos(
      destino,
      r.pares.map((p) => p.destino),
    );
    partes.push(
      `ALTER TABLE ${nombrePostgres(origen.nombre)}\n  ADD FOREIGN KEY ${propios} REFERENCES ${nombrePostgres(destino.nombre)} ${ajenos}\n  ON DELETE ${r.alBorrar} ON UPDATE ${r.alActualizar};`,
    );
  }
  partes.push(
    ...disparadoresPostgres(
      marcasDe(tablas),
      (contenido.objetos ?? []).map((o) => o.nombre),
    ),
    ...objetosSql('postgresql', contenido),
    [
      ...tipos.filter((t) => t.comentario && t.clase !== 'otro').map((t) => comentarioTipo(t)),
      ...tablas.flatMap(comentariosPostgres),
    ].join('\n'),
  );

  const llenas = partes.filter(Boolean);
  // En PostgreSQL también se deshace la creación de tablas: o se crea todo, o nada.
  return llenas.length ? `BEGIN;\n\n${llenas.join('\n\n')}\n\nCOMMIT;\n` : '';
}
