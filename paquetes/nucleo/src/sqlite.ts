import { defectoComun, expresionCerradaComun, type ReglasDefecto } from './defecto-comun.ts';
import type { Campo, ContenidoDiagrama, Tabla } from './diagrama.ts';
import type { Defecto } from './mysql.ts';
import { nombreLibre } from './operaciones.ts';
import { campoPostgres, indicePostgres } from './tipos-postgres.ts';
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

const textoSql = (texto: string) => `'${texto.replaceAll('\0', '').replaceAll("'", "''")}'`;
const lista = (nombres: string[]) => `(${nombres.map(nombreSqlite).join(', ')})`;

function tipoSql(c: Campo): string {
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
  texto: textoSql,
  // TRUE y FALSE solo se entienden desde SQLite 3.23.
  booleano: { si: '1', no: '0' },
  fecha: textoSql,
  hora: textoSql,
  // Con el mismo formato que CURRENT_TIMESTAMP, para que se puedan ordenar y comparar.
  momento: (texto) => textoSql(texto.replace('T', ' ')),
  binario: (bytes) => `X'${bytes}'`,
  funciones: FUNCIONES_SQLITE,
  tipo: tipoSql,
  cerrada: (expresion) => expresionCerradaComun(expresion, 'todas'),
};

export function defectoSqlite(campo: Campo): Defecto {
  const tipo = TIPOS_SQLITE.find((t) => t.nombre === campo.tipo);
  return tipo ? defectoComun(campo, tipo, REGLAS) : { sql: '' };
}

/** El CHECK que hace de tipo donde SQLite no tiene uno. */
function comprobacion(c: Campo): string {
  const nombre = nombreSqlite(c.nombre);
  if (c.tipo === 'ENUM') return `CHECK (${nombre} IN (${c.valores.map(textoSql).join(', ')}))`;
  return c.tipo === 'JSON' ? `CHECK (json_valid(${nombre}))` : '';
}

/** SQLite no guarda comentarios aparte, pero conserva los que van dentro de CREATE TABLE. */
const comentar = (texto: string, margen = '') =>
  texto
    .split(/\r\n|\r|\n/)
    .map((linea) => `${margen}-- ${linea}`.trimEnd())
    .join('\n');

function tablaSql(contenido: ContenidoDiagrama, t: Tabla): string {
  const pk = t.campos.filter((c) => c.pk);
  const lineas = t.campos.map((c) => {
    const defecto = defectoSqlite(c);
    const unicaClave = c.pk && pk.length === 1;
    const partes = [
      nombreSqlite(c.nombre),
      tipoSql(c),
      // Un INTEGER PRIMARY KEY nunca es NULL; las demás claves lo aceptarían.
      !c.nulo && !(unicaClave && c.tipo === 'INTEGER') && 'NOT NULL',
      unicaClave && 'PRIMARY KEY',
      c.autoincremento && 'AUTOINCREMENT',
      // El revisor ya marca los que no sirven; aquí se ven tal como se escribieron.
      'sql' in defecto ? defecto.sql : `DEFAULT ${textoSql(c.porDefecto ?? '')}`,
      c.unico && 'UNIQUE',
      comprobacion(c),
    ];
    const comentario = c.comentario && `${comentar(c.comentario, '  ')}\n`;
    return `${comentario}  ${partes.filter(Boolean).join(' ')}`;
  });
  if (pk.length > 1) lineas.push(`  PRIMARY KEY ${lista(pk.map((c) => c.nombre))}`);
  for (const r of t.restricciones) {
    const nombre = r.nombre && `CONSTRAINT ${nombreSqlite(r.nombre)} `;
    lineas.push(`  ${nombre}CHECK (${r.expresion.trim()})`);
  }
  // SQLite no puede agregarlas después: van dentro, y no importa si la otra tabla aún no existe.
  for (const r of contenido.relaciones.filter((r) => r.origen === t.id)) {
    const destino = contenido.tablas.find((x) => x.id === r.destino);
    if (!destino) continue;
    const campos = (de: Tabla, ids: string[]) =>
      lista(ids.map((id) => de.campos.find((c) => c.id === id)?.nombre ?? ''));
    const propios = campos(
      t,
      r.pares.map((p) => p.origen),
    );
    const ajenos = campos(
      destino,
      r.pares.map((p) => p.destino),
    );
    lineas.push(
      `  FOREIGN KEY ${propios} REFERENCES ${nombreSqlite(destino.nombre)} ${ajenos}\n    ON DELETE ${r.alBorrar} ON UPDATE ${r.alActualizar}`,
    );
  }
  const comentario = t.comentario && `${comentar(t.comentario)}\n`;
  return `${comentario}CREATE TABLE ${nombreSqlite(t.nombre)} (\n${lineas.join(',\n')}\n);`;
}

function indicesSql(contenido: ContenidoDiagrama, t: Tabla, usados: string[]): string[] {
  const nombreDe = (id: string) => t.campos.find((c) => c.id === id)?.nombre ?? '';
  const tabla = nombreSqlite(t.nombre);
  const cubiertos = [
    t.campos.filter((c) => c.pk).map((c) => c.id),
    ...t.campos.filter((c) => c.unico).map((c) => [c.id]),
  ];
  const lineas = t.indices.map((i) => {
    const donde = indicePostgres(i).donde.trim();
    if (!donde) cubiertos.push(i.campos);
    const parcial = donde && ` WHERE ${donde}`;
    return `CREATE ${i.unico ? 'UNIQUE ' : ''}INDEX ${nombreSqlite(i.nombre)} ON ${tabla} ${lista(i.campos.map(nombreDe))}${parcial};`;
  });
  // SQLite no indexa las claves foráneas por su cuenta, y sin índice borrar en la otra tabla es lento.
  for (const r of contenido.relaciones.filter((r) => r.origen === t.id)) {
    const ids = [...new Set(r.pares.map((p) => p.origen))];
    const cubierto = cubiertos.some((campos) => {
      const primeros = campos.slice(0, ids.length);
      return ids.every((id) => primeros.includes(id));
    });
    if (cubierto) continue;
    const nombre = nombreLibre(['ix', t.nombre, ...ids.map(nombreDe)].join('_'), usados);
    usados.push(nombre);
    lineas.push(`CREATE INDEX ${nombreSqlite(nombre)} ON ${tabla} ${lista(ids.map(nombreDe))};`);
    cubiertos.push(ids);
  }
  return lineas;
}

/** Un disparador por cada campo que guarda cuándo cambió su fila. */
function disparadoresSql(t: Tabla, usados: string[]): string[] {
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
  if (!tablas.length) return '';
  // Tablas, índices y disparadores comparten los nombres.
  const usados = tablas.flatMap((t) => [t.nombre, ...t.indices.map((i) => i.nombre)]);
  const partes = [
    ...tablas.map((t) => tablaSql(contenido, t)),
    tablas.flatMap((t) => indicesSql(contenido, t, usados)).join('\n'),
    ...tablas.flatMap((t) => disparadoresSql(t, usados)),
  ].filter(Boolean);
  // También se deshace la creación de tablas: o se crea todo, o nada.
  return `PRAGMA foreign_keys = ON;\n\nBEGIN;\n\n${partes.join('\n\n')}\n\nCOMMIT;\n`;
}
