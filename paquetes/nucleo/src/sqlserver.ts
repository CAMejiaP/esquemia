import { defectoComun, expresionCerradaComun, type ReglasDefecto } from './defecto-comun.ts';
import { type Campo, type ContenidoDiagrama, opcionesBase, type Tabla } from './diagrama.ts';
import { enUnRenglon, foraneaSql, indicesSql, listaDe, nombreGenerado } from './generar-comun.ts';
import { tr } from './idioma.ts';
import type { Defecto } from './mysql.ts';
import { objetosSql } from './objetos.ts';
import { campoPostgres } from './tipos-postgres.ts';
import { largoLista, TIPOS_SQLSERVER } from './tipos-sqlserver.ts';

export const LARGO_NOMBRE_SQLSERVER = 128;

/** Palabras que SQL Server no acepta como nombre sin corchetes. */
const RESERVADAS = new Set(
  `add all alter and any as asc authorization backup begin between break browse bulk by cascade case
  check checkpoint close clustered coalesce collate column commit compute constraint contains
  containstable continue convert create cross current current_date current_time current_timestamp
  current_user cursor database dbcc deallocate declare default delete deny desc disk distinct
  distributed double drop dump else end errlvl escape except exec execute exists exit external fetch
  file fillfactor for foreign freetext freetexttable from full function goto grant group having
  holdlock identity identity_insert identitycol if in index inner insert intersect into is join key
  kill left like lineno load merge national nocheck nonclustered not null nullif of off offsets on
  open opendatasource openquery openrowset openxml option or order outer over percent pivot plan
  precision primary print proc procedure public raiserror read readtext reconfigure references
  replication restore restrict return revert revoke right rollback rowcount rowguidcol rule save
  schema securityaudit select semantickeyphrasetable semanticsimilaritydetailstable
  semanticsimilaritytable session_user set setuser shutdown some statistics system_user table
  tablesample textsize then to top tran transaction trigger truncate try_convert tsequal union unique
  unpivot update updatetext use user values varying view waitfor when where while with within
  writetext`.split(/\s+/),
);

export const nombreSqlserver = (nombre: string) =>
  /^[A-Za-zÀ-ÖØ-öø-ÿ_][A-Za-zÀ-ÖØ-öø-ÿ0-9_]*$/.test(nombre) && !RESERVADAS.has(nombre.toLowerCase())
    ? nombre
    : `[${enUnRenglon(nombre).replaceAll(']', ']]')}]`;

/**
 * Dentro de un texto, una barra al final de una línea la une con la siguiente: hay que escribirla de
 * otra forma. Con ese mismo truco se parten `$(x)`, que es una variable para sqlcmd, y una línea que
 * solo diga GO, donde algunos programas cortarían el script.
 */
export const textoSqlserver = (texto: string) =>
  `N'${texto
    .replaceAll('\0', '')
    .replaceAll("'", "''")
    .replace(/\\(\r?\n)/g, '\\\\$1$1')
    .replaceAll('$(', '$\\\n(')
    .replace(/^([ \t]*g)(?=o\b)/gim, '$1\\\n')}'`;

/**
 * SQL Server vuelve a leer un valor por defecto cada vez que lo usa, y ahí la barra ya no estaría
 * escrita de la otra forma: se parte en dos textos.
 */
function valorSql(texto: string): string {
  const partes = texto.split(/(?<=\\)(?=\r?\n)/).map(textoSqlserver);
  return partes.length > 1 ? `(${partes.join(' + ')})` : textoSqlserver(texto);
}

/** Lo mismo con `$(` en una condición o en un valor calculado, donde solo puede ir en un texto. */
export const sinVariables = (expresion: string) => expresion.trim().replaceAll('$(', '$\\\n(');

const lista = (nombres: string[]) => listaDe(nombreSqlserver, nombres);

export function tipoSqlserver(c: Campo): string {
  if (c.tipo === 'enum') return `nvarchar(${largoLista(c.valores)})`;
  if (c.tipo === 'json') return 'nvarchar(max)';
  if (/^(n?var(char|binary))$/.test(c.tipo)) return `${c.tipo}(${c.parametros || 'max'})`;
  return `${c.tipo}${c.parametros && `(${c.parametros.replace(',', ', ')})`}`;
}

export const FUNCIONES_SQLSERVER: ReglasDefecto['funciones'] = {
  momento: {
    admite: /^(current_timestamp|(now|getdate)\s*\(\s*\))$/i,
    sql: 'CURRENT_TIMESTAMP',
    nombre: 'CURRENT_TIMESTAMP',
  },
  fecha: {
    admite: /^(current_date|current_timestamp|getdate\s*\(\s*\))$/i,
    sql: 'GETDATE()',
    nombre: 'GETDATE()',
  },
  hora: {
    admite: /^(current_time|current_timestamp|getdate\s*\(\s*\))$/i,
    sql: 'GETDATE()',
    nombre: 'GETDATE()',
  },
  uuid: { admite: /^(newid|uuid)\s*\(\s*\)$/i, sql: 'NEWID()', nombre: 'NEWID()' },
};

/** Con GETDATE() se perdería la zona horaria. */
export const FUNCIONES_CON_ZONA: ReglasDefecto['funciones'] = {
  momento: {
    admite: /^(current_timestamp|(now|sysdatetimeoffset)\s*\(\s*\))$/i,
    sql: 'SYSDATETIMEOFFSET()',
    nombre: 'SYSDATETIMEOFFSET()',
  },
};

/** Con la T y los segundos se lee igual en cualquier idioma. */
function momentoSql(texto: string, c: Campo): string {
  const [fecha = '', hora = '00:00'] = texto.split(/[ T]/);
  const [horas, decimales = ''] = (hora.length === 5 ? `${hora}:00` : hora).split('.');
  // datetime solo guarda milésimas, y rechaza lo que traiga más.
  const cortos = c.tipo === 'datetime' ? decimales.slice(0, 3) : decimales;
  return `'${fecha}T${horas}${cortos && `.${cortos}`}'`;
}

const REGLAS: ReglasDefecto = {
  texto: valorSql,
  largo: (texto) => texto.length,
  booleano: { si: '1', no: '0' },
  fecha: (texto) => `'${texto}'`,
  hora: (texto) => `'${texto}'`,
  momento: momentoSql,
  binario: (bytes) => `0x${bytes}`,
  funciones: FUNCIONES_SQLSERVER,
  tipo: tipoSqlserver,
  cerrada: (expresion) => expresionCerradaComun(expresion, 'corchetes'),
};

export function defectoSqlserver(campo: Campo): Defecto {
  const tipo = TIPOS_SQLSERVER.find((t) => t.nombre === campo.tipo);
  if (!tipo) return { sql: '' };
  const conZona = campo.tipo === 'datetimeoffset';
  const defecto = defectoComun(
    campo,
    tipo,
    conZona ? { ...REGLAS, funciones: FUNCIONES_CON_ZONA } : REGLAS,
  );
  const antigua =
    campo.tipo === 'datetime' &&
    'sql' in defecto &&
    /^DEFAULT '(0|1[0-6]|17[0-4]|175[0-2])/.test(defecto.sql);
  if (antigua) return { error: tr('datetime empieza en 1753') };
  return 'sql' in defecto ? { sql: sinVariables(defecto.sql) } : defecto;
}

export function comprobacionSqlserver(c: Campo): string {
  const nombre = nombreSqlserver(c.nombre);
  if (c.tipo === 'enum')
    return `CHECK (${nombre} IN (${c.valores.map(textoSqlserver).join(', ')}))`;
  return c.tipo === 'json' ? `CHECK (ISJSON(${nombre}) = 1)` : '';
}

/** Si otra tabla apunta a estos campos, su clave única no puede ser un índice con condición. */
export const recibeRelacion = (contenido: ContenidoDiagrama, t: Tabla, campos: string[]) =>
  contenido.relaciones.some(
    (r) =>
      r.destino === t.id &&
      r.pares.length === campos.length &&
      r.pares.every((p) => campos.includes(p.destino)),
  );

/**
 * UNIQUE solo deja una fila sin valor. Para que pueda haber varias, como en los demás motores, hace
 * falta un índice que no las mire.
 */
export const sinNulos =
  (contenido: ContenidoDiagrama, t: Tabla) =>
  (campos: string[]): string => {
    const nulos = t.campos.filter((c) => campos.includes(c.id) && c.nulo);
    return recibeRelacion(contenido, t, campos)
      ? ''
      : nulos.map((c) => `${nombreSqlserver(c.nombre)} IS NOT NULL`).join(' AND ');
  };

/** El valor por defecto como va en el script, o vacío. */
export function clausulaDefectoSqlserver(c: Campo): string {
  const defecto = defectoSqlserver(c);
  // El revisor ya marca los que no sirven; aquí se ven tal como se escribieron.
  return 'sql' in defecto ? defecto.sql : `DEFAULT ${textoSqlserver(c.porDefecto ?? '')}`;
}

export const definicionSqlserver = (c: Campo, unicaClave = false) =>
  [
    nombreSqlserver(c.nombre),
    tipoSqlserver(c),
    c.autoincremento && 'IDENTITY(1, 1)',
    c.nulo ? 'NULL' : 'NOT NULL',
    unicaClave && 'PRIMARY KEY',
    clausulaDefectoSqlserver(c),
  ]
    .filter(Boolean)
    .join(' ');

export function tablaSqlserver(
  contenido: ContenidoDiagrama,
  t: Tabla,
  nombrarTabla = nombreSqlserver,
): string {
  const pk = t.campos.filter((c) => c.pk);
  const conIndice = sinNulos(contenido, t);
  const lineas = t.campos.map((c) =>
    [
      definicionSqlserver(c, c.pk && pk.length === 1),
      c.unico && !conIndice([c.id]) && 'UNIQUE',
      comprobacionSqlserver(c),
    ]
      .filter(Boolean)
      .join(' '),
  );
  if (pk.length > 1) lineas.push(`PRIMARY KEY ${lista(pk.map((c) => c.nombre))}`);
  for (const r of t.restricciones) {
    const nombre = r.nombre && `CONSTRAINT ${nombreSqlserver(r.nombre)} `;
    lineas.push(`${nombre}CHECK (${sinVariables(r.expresion)})`);
  }
  return `CREATE TABLE ${nombrarTabla(t.nombre)} (\n  ${lineas.join(',\n  ')}\n);`;
}

export const comentarioSqlserver = (texto: string, tabla: string, campo = '', esquema = 'dbo') =>
  `EXEC sp_addextendedproperty N'MS_Description', ${textoSqlserver(texto)},\n  ${lugarSqlserver(tabla, campo, esquema)};`;

/** Dónde está una tabla o un campo, como lo piden los procedimientos que guardan sus comentarios. */
export const lugarSqlserver = (tabla: string, campo: string, esquema: string) =>
  `N'SCHEMA', ${textoSqlserver(esquema)}, N'TABLE', ${textoSqlserver(tabla)}${campo && `, N'COLUMN', ${textoSqlserver(campo)}`}`;

export function comentariosSqlserver(t: Tabla, esquema = 'dbo'): string[] {
  return [
    ...(t.comentario ? [comentarioSqlserver(t.comentario, t.nombre, '', esquema)] : []),
    ...t.campos
      .filter((c) => c.comentario)
      .map((c) => comentarioSqlserver(c.comentario, t.nombre, c.nombre, esquema)),
  ];
}

const AHORA: Record<string, string> = {
  date: 'GETDATE()',
  datetimeoffset: 'SYSDATETIMEOFFSET()',
};

/** Un disparador por cada campo que guarda cuándo cambió su fila. */
export function disparadoresSqlserver(
  t: Tabla,
  usados: string[],
  nombrarTabla = nombreSqlserver,
): string[] {
  const pk = t.campos.filter((c) => c.pk).map((c) => nombreSqlserver(c.nombre));
  return t.campos
    .filter((c) => campoPostgres(c).actualizar)
    .map((c) => {
      const nombre = nombreGenerado(`set_${t.nombre}_${c.nombre}`, usados, LARGO_NOMBRE_SQLSERVER);
      usados.push(nombre);
      const campo = nombreSqlserver(c.nombre);
      const tabla = nombrarTabla(t.nombre);
      const misma = pk.map((x) => `t.${x} = i.${x}`).join(' AND ');
      // Si quien actualiza ya puso una fecha, se respeta. Eso también evita que se repita solo.
      return `CREATE TRIGGER ${nombrarTabla(nombre)} ON ${tabla} AFTER UPDATE AS\nBEGIN\n  SET NOCOUNT ON;\n  IF UPDATE(${campo}) RETURN;\n  UPDATE t SET ${campo} = ${AHORA[c.tipo] ?? 'CURRENT_TIMESTAMP'}\n  FROM ${tabla} AS t JOIN inserted AS i ON ${misma};\nEND;`;
    });
}

/** Script completo. Solo es ejecutable si `revisarSqlserver` no encuentra errores. */
export function generarSqlserver(contenido: ContenidoDiagrama): string {
  const { tablas } = contenido;
  const base = opcionesBase(contenido);
  const lotes: string[] = [];
  if (base.crear) {
    const nombre = nombreSqlserver(base.nombre);
    lotes.push(`CREATE DATABASE ${nombre};`, `USE ${nombre};`);
  }
  const objetos = objetosSql('sqlserver', contenido);
  if (!tablas.length && !objetos.length) return lotes.map((x) => `${x}\nGO\n`).join('\n');

  // Las tablas, las restricciones y los disparadores comparten los nombres.
  const usados = [
    ...tablas.flatMap((t) => [t.nombre, ...t.restricciones.map((r) => r.nombre)]),
    ...(contenido.objetos ?? []).map((o) => o.nombre),
  ];
  const foraneas = contenido.relaciones.flatMap((r) => {
    const f = foraneaSql(contenido, r, nombreSqlserver);
    if (!f) return [];
    const nombre = nombreGenerado(
      `fk_${f.origen.nombre}_${f.destino.nombre}`,
      usados,
      LARGO_NOMBRE_SQLSERVER,
    );
    usados.push(nombre);
    return `ALTER TABLE ${nombreSqlserver(f.origen.nombre)}\n  ADD CONSTRAINT ${nombreSqlserver(nombre)} ${f.sql}\n  ON DELETE ${r.alBorrar} ON UPDATE ${r.alActualizar};`;
  });
  const indices = tablas.flatMap((t) =>
    indicesSql(
      contenido,
      t,
      t.indices.map((i) => i.nombre),
      {
        nombrar: nombreSqlserver,
        maximo: LARGO_NOMBRE_SQLSERVER,
        sinNulos: sinNulos(contenido, t),
        condicion: sinVariables,
      },
    ),
  );
  const partes = [
    ...tablas.map((t) => tablaSqlserver(contenido, t)),
    indices.join('\n'),
    ...foraneas,
    tablas.flatMap((t) => comentariosSqlserver(t)).join('\n'),
  ].filter(Boolean);
  lotes.push(
    // sqlcmd lo trae apagado, y los índices con condición lo necesitan.
    'SET QUOTED_IDENTIFIER ON;',
    // También se deshace la creación de tablas: o se crea todo, o nada.
    `SET XACT_ABORT ON;\nBEGIN TRANSACTION;\n\n${partes.join('\n\n')}\n\nCOMMIT;`,
    // Cada disparador, vista o rutina tiene que ir solo en su lote.
    ...tablas.flatMap((t) => disparadoresSqlserver(t, usados)),
    ...objetos,
  );
  return lotes.map((x) => `${x}\nGO\n`).join('\n');
}
