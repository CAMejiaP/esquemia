import { defectoComun, expresionCerradaComun, type ReglasDefecto } from './defecto-comun.ts';
import type { Campo, ContenidoDiagrama, Tabla } from './diagrama.ts';
import { foraneaSql, indicesSql, listaDe } from './generar-comun.ts';
import type { Defecto } from './mysql.ts';
import { objetosSql } from './objetos.ts';
import { nombreLibre } from './operaciones.ts';
import { campoPostgres } from './tipos-postgres.ts';
import { TIPOS_SQLITE } from './tipos-sqlite.ts';

/** Palabras que SQLite no acepta como nombre sin comillas, o que confunden a quien lee. */
const CON_COMILLAS = new Set(
  `abort action add after all alter always analyze and as asc attach autoincrement before begin between
  by cascade case cast check collate column commit conflict constraint create cross current
  current_date current_time current_timestamp database default deferrable deferred delete desc detach
  distinct do drop each else end escape except exclude exclusive exists explain fail filter first
  following for foreign from full generated glob group groups having if ignore immediate in index
  indexed initially inner insert instead intersect into is isnull join key last left like limit match
  materialized natural no not nothing notnull null nulls of offset on or order others outer over
  partition plan pragma preceding primary query raise range recursive references regexp reindex
  release rename replace restrict returning right rollback row rows savepoint select set table temp
  temporary then ties to transaction trigger unbounded union unique update using vacuum values view
  virtual when where window with within without true false rowid oid`.split(/\s+/),
);

export const nombreSqlite = (nombre: string) =>
  /^[\p{L}_][\p{L}\p{N}_]*$/u.test(nombre) && !CON_COMILLAS.has(nombre.toLowerCase())
    ? nombre
    : `"${nombre.replaceAll('"', '""')}"`;

export const textoSqlite = (texto: string) =>
  `'${texto.replaceAll('\0', '').replaceAll("'", "''")}'`;
const lista = (nombres: string[]) => listaDe(nombreSqlite, nombres);

export function tipoSqlite(c: Campo): string {
  // SQLite no conoce estos tipos: la comprobación la hace un CHECK.
  if (c.tipo === 'ENUM' || c.tipo === 'JSON') return 'TEXT';
  return `${c.tipo}${c.parametros && `(${c.parametros.replace(',', ', ')})`}`;
}

export const FUNCIONES_SQLITE: ReglasDefecto['funciones'] = {
  momento: {
    admite: /^(current_timestamp|now\s*\(\s*\))$/i,
    sql: 'CURRENT_TIMESTAMP',
    nombre: 'CURRENT_TIMESTAMP',
  },
  fecha: { admite: /^current_date$/i, sql: 'CURRENT_DATE', nombre: 'CURRENT_DATE' },
  hora: { admite: /^current_time$/i, sql: 'CURRENT_TIME', nombre: 'CURRENT_TIME' },
};

const REGLAS: ReglasDefecto = {
  texto: textoSqlite,
  // TRUE y FALSE solo se entienden desde SQLite 3.23.
  booleano: { si: '1', no: '0' },
  fecha: textoSqlite,
  hora: textoSqlite,
  // Con el mismo formato que CURRENT_TIMESTAMP, para que se puedan ordenar y comparar.
  momento: (texto) => textoSqlite(texto.replace('T', ' ')),
  binario: (bytes) => `X'${bytes}'`,
  funciones: FUNCIONES_SQLITE,
  tipo: tipoSqlite,
  cerrada: (expresion) => expresionCerradaComun(expresion, 'todas'),
};

export function defectoSqlite(campo: Campo): Defecto {
  const tipo = TIPOS_SQLITE.find((t) => t.nombre === campo.tipo);
  return tipo ? defectoComun(campo, tipo, REGLAS) : { sql: '' };
}

/** El CHECK que hace de tipo donde SQLite no tiene uno. */
function comprobacion(c: Campo): string {
  const nombre = nombreSqlite(c.nombre);
  if (c.tipo === 'ENUM') return `CHECK (${nombre} IN (${c.valores.map(textoSqlite).join(', ')}))`;
  if (c.tipo !== 'JSON') return '';
  // En SQLite 3.27, `json_valid(NULL)` da falso y no dejaría el campo vacío.
  return `CHECK (${c.nulo ? `${nombre} IS NULL OR ` : ''}json_valid(${nombre}))`;
}

/** SQLite no guarda comentarios aparte, pero conserva los que van dentro de CREATE TABLE. */
const comentar = (texto: string, margen = '') =>
  texto
    .split(/\r\n|\r|\n/)
    .map((linea) => `${margen}-- ${linea}`.trimEnd())
    .join('\n');

/** El valor por defecto como va en el script, o vacío. */
export function clausulaDefectoSqlite(c: Campo): string {
  const defecto = defectoSqlite(c);
  // El revisor ya marca los que no sirven; aquí se ven tal como se escribieron.
  return 'sql' in defecto ? defecto.sql : `DEFAULT ${textoSqlite(c.porDefecto ?? '')}`;
}

/** `tipo` es el que va en el script, si no es el del diagrama. */
export const definicionSqlite = (c: Campo, unicaClave = false, tipo = tipoSqlite(c)) =>
  [
    nombreSqlite(c.nombre),
    tipo,
    // Un INTEGER PRIMARY KEY nunca es NULL; las demás claves lo aceptarían.
    !c.nulo && !(unicaClave && c.tipo === 'INTEGER') && 'NOT NULL',
    unicaClave && 'PRIMARY KEY',
    c.autoincremento && 'AUTOINCREMENT',
    clausulaDefectoSqlite(c),
    c.unico && 'UNIQUE',
    comprobacion(c),
  ]
    .filter(Boolean)
    .join(' ');

export function tablaSqlite(
  contenido: ContenidoDiagrama,
  t: Tabla,
  /** Cómo se escribe un campo, y lo que va al final: `STRICT`, por ejemplo. */
  { definir = definicionSqlite, opciones = '' } = {},
): string {
  const pk = t.campos.filter((c) => c.pk);
  const lineas = t.campos.map((c) => {
    const comentario = c.comentario && `${comentar(c.comentario, '  ')}\n`;
    return `${comentario}  ${definir(c, c.pk && pk.length === 1)}`;
  });
  if (pk.length > 1) lineas.push(`  PRIMARY KEY ${lista(pk.map((c) => c.nombre))}`);
  for (const r of t.restricciones) {
    const nombre = r.nombre && `CONSTRAINT ${nombreSqlite(r.nombre)} `;
    lineas.push(`  ${nombre}CHECK (${r.expresion.trim()})`);
  }
  // SQLite no puede agregarlas después: van dentro, y no importa si la otra tabla aún no existe.
  for (const r of contenido.relaciones.filter((r) => r.origen === t.id)) {
    const foranea = foraneaSql(contenido, r, nombreSqlite);
    if (foranea)
      lineas.push(`  ${foranea.sql}\n    ON DELETE ${r.alBorrar} ON UPDATE ${r.alActualizar}`);
  }
  const comentario = t.comentario && `${comentar(t.comentario)}\n`;
  return `${comentario}CREATE TABLE ${nombreSqlite(t.nombre)} (\n${lineas.join(',\n')}\n)${opciones && ` ${opciones}`};`;
}

/** Un disparador por cada campo que guarda cuándo cambió su fila. */
export function disparadoresSqlite(t: Tabla, usados: string[]): string[] {
  return t.campos
    .filter((c) => campoPostgres(c).actualizar)
    .map((c) => {
      const nombre = nombreLibre(`set_${t.nombre}_${c.nombre}`, usados);
      usados.push(nombre);
      const campo = nombreSqlite(c.nombre);
      const tabla = nombreSqlite(t.nombre);
      const ahora = c.tipo === 'DATE' ? 'CURRENT_DATE' : 'CURRENT_TIMESTAMP';
      const fila = t.campos.some((x) => /^rowid$/i.test(x.nombre)) ? '_rowid_' : 'rowid';
      // Si quien actualiza ya puso otra fecha, se respeta. Lo último evita que se repita solo.
      return `CREATE TRIGGER ${nombreSqlite(nombre)} AFTER UPDATE ON ${tabla}\nFOR EACH ROW WHEN NEW.${campo} IS OLD.${campo} AND NEW.${campo} IS NOT ${ahora}\nBEGIN\n  UPDATE ${tabla} SET ${campo} = ${ahora} WHERE ${fila} = NEW.${fila};\nEND;`;
    });
}

/** Script completo. Solo es ejecutable si `revisarSqlite` no encuentra errores. */
export function generarSqlite(contenido: ContenidoDiagrama): string {
  const { tablas } = contenido;
  const objetos = objetosSql('sqlite', contenido);
  if (!tablas.length && !objetos.length) return '';
  // Tablas, índices y disparadores comparten los nombres.
  const usados = [
    ...tablas.flatMap((t) => [t.nombre, ...t.indices.map((i) => i.nombre)]),
    ...(contenido.objetos ?? []).map((o) => o.nombre),
  ];
  const partes = [
    ...tablas.map((t) => tablaSqlite(contenido, t)),
    tablas.flatMap((t) => indicesSql(contenido, t, usados, { nombrar: nombreSqlite })).join('\n'),
    ...tablas.flatMap((t) => disparadoresSqlite(t, usados)),
    ...objetos,
  ].filter(Boolean);
  // También se deshace la creación de tablas: o se crea todo, o nada.
  return `PRAGMA foreign_keys = ON;\n\nBEGIN;\n\n${partes.join('\n\n')}\n\nCOMMIT;\n`;
}
