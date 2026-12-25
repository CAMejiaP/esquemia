import { defectoComun, expresionCerradaComun, type ReglasDefecto } from './defecto-comun.ts';
import type { Campo, ContenidoDiagrama, Tabla } from './diagrama.ts';
import { enUnRenglon, foraneaSql, indicesSql, listaDe, nombreGenerado } from './generar-comun.ts';
import { tr } from './idioma.ts';
import type { Defecto } from './mysql.ts';
import { objetosSql } from './objetos.ts';
import { letrasLista, TIPOS_ORACLE } from './tipos-oracle.ts';
import { campoPostgres } from './tipos-postgres.ts';

export const BYTES_NOMBRE_ORACLE = 128;

/** Palabras que alguna versión de Oracle no acepta como nombre sin comillas. */
const RESERVADAS = new Set(
  `access add all alter analytic and any as asc audit between by char check cluster column comment
  compress connect connect_by_iscycle connect_by_isleaf connect_by_root containers create current
  current_date current_partset_key current_shard_key current_timestamp date dbtimezone decimal
  default delete desc distinct drop else except exclusive exists external file float for from
  grant graphql graphqlquery graph_table group having identified immediate in increment index
  initial insert integer intersect into is jsonize jsontoxml json_equal json_exists
  json_expand_array json_table json_textcontains lateral level like localtimestamp lock long
  maxextents minus mlslabel mode modify noaudit nocompress not nowait no_common_data
  no_containers no_cross_container no_object_link no_root_sw_for_local null number of offline on
  online option or ora_end_user_context ora_rowscn order pctfree prior public raw regexp_like
  relational rename resource revoke row rowid rownum rows select session sessiontimezone set
  shards share shell size smallint start successful synonym sysdate systimestamp sys_edc_no_cache
  sys_op_part_id sys_op_zone_id sys_uxt_no_updates table then to trigger uid union unique update
  user validate validate_conversion values varchar varchar2 vector_chunks view whenever where
  with xml2object xmlcast xmlcolattval xmlcomment xmlelement xmlexists xmlforest xmlpi xmlroot
  xmlserialize xmltable xmltojson xpathtable`.split(/\s+/),
);

/** Sin comillas, Oracle guarda el nombre en mayúsculas y luego se puede escribir de cualquier forma. */
const sinComillas = (nombre: string) =>
  /^[A-Za-zÀ-ÖØ-Þà-öø-þ][A-Za-zÀ-ÖØ-Þà-öø-þ0-9_]*$/.test(nombre) &&
  !RESERVADAS.has(nombre.toLowerCase());

export const nombreOracle = (nombre: string) =>
  sinComillas(nombre) ? nombre : `"${enUnRenglon(nombre).replaceAll('"', '')}"`;

/** El nombre como queda guardado, que es como hay que escribirlo entre comillas. */
export const guardadoOracle = (nombre: string) =>
  sinComillas(nombre) ? nombre.toUpperCase() : nombre;

const lista = (nombres: string[]) => listaDe(nombreOracle, nombres);

const citar = (texto: string) => `'${texto.replaceAll('\0', '').replaceAll("'", "''")}'`;

/**
 * SQL*Plus lee línea por línea, aunque esté dentro de un texto: una barra o un punto solos, un
 * punto y coma al final o una línea que empiece con # o @ le cortarían la sentencia.
 */
const CORTA = /^\s*(?:[/.]\s*$|[#@])|;\s*$/;
const seCorta = (texto: string) =>
  texto
    .split(/\r\n|\r|\n/)
    .some((x, i, { length }) => length > 1 && (i || /;\s*$/.test(x)) && CORTA.test(x));

/** Un texto dentro de una expresión. */
function textoSql(texto: string): string {
  if (!seCorta(texto)) return citar(texto);
  const partes = texto.split(/(\r|\n)/).filter(Boolean);
  const unir = partes.map((x) => (x === '\n' ? 'CHR(10)' : x === '\r' ? 'CHR(13)' : citar(x)));
  return `(${unir.join(' || ')})`;
}

/** En una sola línea, si en varias SQL*Plus la cortaría. */
export const enLineaOracle = (texto: string) =>
  seCorta(texto) ? texto.replace(/\s*[\r\n]+\s*/g, ' ') : texto;

export function tipoOracle(c: Campo): string {
  switch (c.tipo) {
    case 'BOOLEAN':
      return 'NUMBER(1)';
    case 'ENUM':
      return `VARCHAR2(${letrasLista(c.valores)} CHAR)`;
    case 'JSON':
      return 'CLOB';
    // Sin decir CHAR, lo normal es contar bytes, y una letra con acento ocupa dos.
    case 'VARCHAR2':
    case 'CHAR':
      return `${c.tipo}${c.parametros && `(${c.parametros} CHAR)`}`;
  }
  const parametros = c.parametros && `(${c.parametros.replace(',', ', ')})`;
  return c.tipo.replace(/^\w+/, (nombre) => nombre + parametros);
}

const ahora = (sql: string) => ({
  admite: /^(systimestamp|sysdate|current_timestamp|now\s*\(\s*\))$/i,
  sql,
  nombre: sql,
});

export const FUNCIONES_ORACLE: ReglasDefecto['funciones'] = {
  momento: ahora('SYSTIMESTAMP'),
  binario: { admite: /^(sys_guid|uuid)\s*\(\s*\)$/i, sql: 'SYS_GUID()', nombre: 'SYS_GUID()' },
};

function momentoSql(texto: string, c: Campo): string {
  const [fecha = '', hora] = texto.split(/[ T]/);
  if (c.tipo === 'DATE' && !hora) return `DATE '${fecha}'`;
  const completa = !hora ? '00:00:00' : hora.length === 5 ? `${hora}:00` : hora;
  return `TIMESTAMP '${fecha} ${completa}'`;
}

const REGLAS: ReglasDefecto = {
  texto: textoSql,
  largo: (texto, c) => (/^N/.test(c.tipo) ? texto.length : [...texto].length),
  booleano: { si: '1', no: '0' },
  fecha: citar,
  momento: momentoSql,
  binario: (bytes) => `HEXTORAW('${bytes}')`,
  funciones: FUNCIONES_ORACLE,
  tipo: tipoOracle,
  cerrada: (expresion) => expresionCerradaComun(expresion, 'dobles'),
};

const esGuid = (d: Defecto) => 'sql' in d && d.sql === 'DEFAULT SYS_GUID()';

export function defectoOracle(campo: Campo): Defecto {
  const tipo = TIPOS_ORACLE.find((t) => t.nombre === campo.tipo);
  if (!tipo) return { sql: '' };
  const reglas =
    campo.tipo === 'DATE' ? { ...REGLAS, funciones: { momento: ahora('SYSDATE') } } : REGLAS;
  const defecto = defectoComun(campo, tipo, reglas);
  if (campo.tipo === 'RAW' && +campo.parametros < 16 && esGuid(defecto)) {
    return { error: tr('no cabe en {tipoSql}', { tipoSql: tipoOracle(campo) }) };
  }
  return 'sql' in defecto ? { sql: enLineaOracle(defecto.sql) } : defecto;
}

export function comprobacionOracle(c: Campo): string {
  const nombre = nombreOracle(c.nombre);
  if (c.tipo === 'BOOLEAN') return `CHECK (${nombre} IN (0, 1))`;
  if (c.tipo === 'JSON') return `CHECK (${nombre} IS JSON)`;
  if (c.tipo !== 'ENUM') return '';
  // SQL*Plus no lee líneas de más de 2499 letras.
  const valores = c.valores.map(textoSql);
  const separador = valores.join().length > 1000 ? ',\n    ' : ', ';
  return `CHECK (${nombre} IN (${valores.join(separador)}))`;
}

/** Una clave foránea no puede apuntar a un índice único: tiene que ser una restricción. */
export const indicesConRelacion = (contenido: ContenidoDiagrama, t: Tabla) =>
  t.indices.filter(
    (i) =>
      i.unico &&
      contenido.relaciones.some(
        (r) =>
          r.destino === t.id &&
          r.pares.length === i.campos.length &&
          r.pares.every((p) => i.campos.includes(p.destino)),
      ),
  );

/** El valor por defecto como va en el script, o vacío. */
export function clausulaDefectoOracle(c: Campo): string {
  const defecto = defectoOracle(c);
  // El revisor ya marca los que no sirven; aquí se ven tal como se escribieron.
  return 'sql' in defecto ? defecto.sql : `DEFAULT ${textoSql(c.porDefecto ?? '')}`;
}

export const definicionOracle = (c: Campo) =>
  [
    nombreOracle(c.nombre),
    tipoOracle(c),
    c.autoincremento && 'GENERATED BY DEFAULT ON NULL AS IDENTITY',
    clausulaDefectoOracle(c),
    !c.nulo && 'NOT NULL',
  ]
    .filter(Boolean)
    .join(' ');

export function tablaOracle(contenido: ContenidoDiagrama, t: Tabla): string {
  const pk = t.campos.filter((c) => c.pk);
  const lineas = t.campos.map((c) =>
    [
      definicionOracle(c),
      c.pk && pk.length === 1 && 'PRIMARY KEY',
      c.unico && 'UNIQUE',
      comprobacionOracle(c),
    ]
      .filter(Boolean)
      .join(' '),
  );
  if (pk.length > 1) lineas.push(`PRIMARY KEY ${lista(pk.map((c) => c.nombre))}`);
  for (const i of indicesConRelacion(contenido, t)) {
    const campos = i.campos.map((id) => t.campos.find((c) => c.id === id)?.nombre ?? '');
    lineas.push(`CONSTRAINT ${nombreOracle(i.nombre)} UNIQUE ${lista(campos)}`);
  }
  for (const r of t.restricciones) {
    const nombre = r.nombre && `CONSTRAINT ${nombreOracle(r.nombre)} `;
    lineas.push(`${nombre}CHECK (${enLineaOracle(r.expresion.trim())})`);
  }
  return `CREATE TABLE ${nombreOracle(t.nombre)} (\n  ${lineas.join(',\n  ')}\n);`;
}

/** El comentario de una tabla, o de uno de sus campos. */
export const comentarioOracle = (texto: string, tabla: string, campo = '') =>
  `COMMENT ON ${campo ? 'COLUMN' : 'TABLE'} ${nombreOracle(tabla)}${campo && `.${nombreOracle(campo)}`} IS ${citar(enLineaOracle(texto))};`;

export const comentariosOracle = (t: Tabla): string[] => [
  ...(t.comentario ? [comentarioOracle(t.comentario, t.nombre)] : []),
  ...t.campos
    .filter((c) => c.comentario)
    .map((c) => comentarioOracle(c.comentario, t.nombre, c.nombre)),
];

export const bytesDeOracle = (texto: string) => new TextEncoder().encode(texto).length;

/** Un disparador por cada campo que guarda cuándo cambió su fila. */
export function disparadoresOracle(t: Tabla, usados: string[]): string[] {
  return t.campos
    .filter((c) => campoPostgres(c).actualizar)
    .map((c) => {
      const nombre = nombreGenerado(
        `set_${t.nombre}_${c.nombre}`,
        usados,
        BYTES_NOMBRE_ORACLE,
        bytesDeOracle,
      );
      usados.push(nombre);
      const ahora = c.tipo === 'DATE' ? 'SYSDATE' : 'SYSTIMESTAMP';
      // Si quien actualiza ya puso una fecha, se respeta. La barra sola es de SQL*Plus.
      return `CREATE OR REPLACE TRIGGER ${nombreOracle(nombre)}\nBEFORE UPDATE ON ${nombreOracle(t.nombre)} FOR EACH ROW\nBEGIN\n  IF NOT UPDATING(${citar(guardadoOracle(c.nombre))}) THEN\n    :NEW.${nombreOracle(c.nombre)} := ${ahora};\n  END IF;\nEND;\n/`;
    });
}

/** Script completo. Solo es ejecutable si `revisarOracle` no encuentra errores. */
export function generarOracle(contenido: ContenidoDiagrama): string {
  const { tablas } = contenido;
  const objetos = objetosSql('oracle', contenido);
  if (!tablas.length && !objetos.length) return '';
  // Los nombres de índices no se repiten en todo el esquema, y los de restricciones tampoco.
  const indices = tablas.flatMap((t) => t.indices.map((i) => i.nombre));
  const restricciones = [
    ...tablas.flatMap((t) => t.restricciones.map((r) => r.nombre)),
    ...tablas.flatMap((t) => indicesConRelacion(contenido, t).map((i) => i.nombre)),
  ];
  const foraneas = contenido.relaciones.flatMap((r) => {
    const f = foraneaSql(contenido, r, nombreOracle);
    if (!f) return [];
    const nombre = nombreGenerado(
      `fk_${f.origen.nombre}_${f.destino.nombre}`,
      restricciones,
      BYTES_NOMBRE_ORACLE,
      bytesDeOracle,
    );
    restricciones.push(nombre);
    const alBorrar = r.alBorrar === 'NO ACTION' ? '' : `\n  ON DELETE ${r.alBorrar}`;
    return `ALTER TABLE ${nombreOracle(f.origen.nombre)}\n  ADD CONSTRAINT ${nombreOracle(nombre)} ${f.sql}${alBorrar};`;
  });
  const disparadores = (contenido.objetos ?? []).map((o) => o.nombre);
  const script = [
    ...tablas.map((t) => tablaOracle(contenido, t)),
    tablas
      .flatMap((t) =>
        indicesSql(contenido, t, indices, {
          nombrar: nombreOracle,
          maximo: BYTES_NOMBRE_ORACLE,
          medir: bytesDeOracle,
          omitir: indicesConRelacion(contenido, t),
        }),
      )
      .join('\n'),
    ...foraneas,
    tablas.flatMap(comentariosOracle).join('\n'),
    ...tablas.flatMap((t) => disparadoresOracle(t, disparadores)),
    ...objetos,
  ].filter(Boolean);
  const ajustes = [
    // Para SQL*Plus, & pide un valor.
    script.some((x) => x.includes('&')) && 'SET DEFINE OFF',
    // Y una línea en blanco cancela la sentencia.
    script.some((x) => /\n\s*\n/.test(x)) && 'SET SQLBLANKLINES ON',
  ].filter(Boolean);
  return `${[ajustes.join('\n'), ...script].filter(Boolean).join('\n\n')}\n`;
}
