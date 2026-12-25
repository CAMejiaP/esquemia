import type { Campo } from '../diagrama.ts';
import { tr } from '../idioma.ts';
import type { Motor } from '../motor.ts';
import { tipoMysql } from '../tipos-mysql.ts';
import type { Lector } from './lector.ts';
import type { Dialecto } from './sql.ts';

/** Otros nombres con los que MySQL y MariaDB conocen un tipo. */
const ALIAS: Record<string, string> = {
  INTEGER: 'INT',
  INT1: 'TINYINT',
  INT2: 'SMALLINT',
  INT3: 'MEDIUMINT',
  MIDDLEINT: 'MEDIUMINT',
  INT4: 'INT',
  INT8: 'BIGINT',
  DEC: 'DECIMAL',
  NUMERIC: 'DECIMAL',
  FIXED: 'DECIMAL',
  FLOAT4: 'FLOAT',
  FLOAT8: 'DOUBLE',
  REAL: 'DOUBLE',
  BOOL: 'BOOLEAN',
  CHARACTER: 'CHAR',
  NCHAR: 'CHAR',
  NVARCHAR: 'VARCHAR',
  VARCHARACTER: 'VARCHAR',
  LONG: 'MEDIUMTEXT',
  GEOMETRYCOLLECTION: 'GEOMETRY',
  GEOMCOLLECTION: 'GEOMETRY',
  MULTIPOINT: 'GEOMETRY',
  MULTILINESTRING: 'GEOMETRY',
  MULTIPOLYGON: 'GEOMETRY',
};

const AHORA = ['CURRENT_TIMESTAMP', 'NOW', 'LOCALTIME', 'LOCALTIMESTAMP'];

/** Pasa una marca de tiempo. Sus decimales son los del campo, y los pone el generador. */
function ahora(l: Lector): boolean {
  if (!l.una(...AHORA)) return false;
  if (l.esSigno('(')) l.grupo();
  return true;
}

function leerTipo(l: Lector, avisar: (mensaje: string) => void, motor: Motor): Partial<Campo> {
  if (l.tomar('SERIAL')) {
    return { tipo: 'BIGINT', sinSigno: true, autoincremento: true, nulo: false, unico: true };
  }
  l.tomar('NATIONAL');
  const escrito = l.nombre().toUpperCase();
  let tipo = ALIAS[escrito] ?? escrito;
  if (tipo === 'DOUBLE') l.tomar('PRECISION');
  if ((tipo === 'CHAR' || escrito === 'LONG') && l.una('VARYING', 'VARCHAR')) {
    if (tipo === 'CHAR') tipo = 'VARCHAR';
  }
  if (escrito === 'LONG' && l.tomar('VARBINARY')) tipo = 'MEDIUMBLOB';

  const dentro = l.esSigno('(') ? l.grupo() : null;
  const enTipo = tipoMysql(tipo);
  // MySQL no tiene los tipos propios de MariaDB: se usa un texto donde caben.
  if (motor !== 'mariadb') {
    if (tipo === 'UUID') return { tipo: 'CHAR', parametros: '36' };
    if (tipo === 'INET6') return { tipo: 'VARCHAR', parametros: '39' };
  }
  if (!enTipo) {
    avisar(tr('el tipo {escrito} no está en Esquemia, y queda como VARCHAR(255)', { escrito }));
    return { tipo: 'VARCHAR', parametros: '255' };
  }
  if (enTipo.parametros === 'valores') {
    const valores = dentro?.partes().map((p) => p.avanzar().valor) ?? [];
    return { tipo, valores };
  }
  const parametros = dentro
    ? dentro
        .partes()
        .map((p) => p.avanzar().valor)
        .join(',')
    : '';
  let sinSigno = false;
  for (let x = l.una('UNSIGNED', 'SIGNED', 'ZEROFILL'); x; ) {
    sinSigno ||= x !== 'SIGNED';
    x = l.una('UNSIGNED', 'SIGNED', 'ZEROFILL');
  }
  if (tipo === 'TINYINT' && parametros === '1' && !sinSigno) return { tipo: 'BOOLEAN' };
  if (tipo === 'FLOAT' && Number(parametros) > 24) tipo = 'DOUBLE';
  else if ((tipo === 'FLOAT' || tipo === 'DOUBLE') && parametros.includes(',')) {
    avisar(
      tr('{tipo}({parametros}) queda como {tipo2}, sin decir cuántas cifras muestra', {
        tipo,
        parametros,
        tipo2: tipo,
      }),
    );
  }
  if (sinSigno && !enTipo.sinSigno) {
    avisar(tr('{tipo} queda sin UNSIGNED, que Esquemia solo ofrece en enteros', { tipo }));
  }
  return {
    tipo,
    parametros: enTipo.parametros === 'ninguno' ? '' : parametros,
    sinSigno: sinSigno && !!enTipo.sinSigno,
  };
}

/** El valor escrito de una forma que `defectoSql` entienda igual. */
function comoSeEscribe(texto: string, campo: Campo): string {
  const grupo = tipoMysql(campo.tipo)?.grupo;
  const ambiguo = !texto.trim() || /^(null|\(.*\)|'.*')$/is.test(texto.trim());
  return ambiguo && grupo !== 'Números' ? `'${texto.replaceAll("'", "''")}'` : texto;
}

function leerDefecto(l: Lector, campo: Campo): string | null {
  // Un prefijo como _utf8mb4 indica el juego de caracteres del texto.
  if (/^_\w+$/.test(l.palabra()) && l.ver(1)?.clase === 'texto') l.avanzar();
  if (l.esSigno('(')) return `(${l.grupo().expresion()})`;
  if (ahora(l)) return 'CURRENT_TIMESTAMP';
  const signo = l.signo('-') ? '-' : '';
  l.signo('+');
  const pieza = l.avanzar();
  if (pieza.clase === 'texto') return comoSeEscribe(pieza.valor, campo);
  if (pieza.clase === 'numero') return `${signo}${pieza.valor.replace(/^\./, '0.')}`;
  const palabra = pieza.valor.toUpperCase();
  if (palabra === 'NULL') return null;
  // b'01' y x'ff' llegan en dos piezas.
  const siguiente = l.ver();
  if (/^[BX]$/.test(palabra) && siguiente?.clase === 'texto') {
    l.avanzar();
    return palabra === 'B' && campo.tipo === 'BIT'
      ? siguiente.valor
      : `(${palabra.toLowerCase()}'${siguiente.valor}')`;
  }
  if (/^0X/.test(palabra)) return `(${pieza.valor})`;
  if (/^0B/.test(palabra)) return campo.tipo === 'BIT' ? pieza.valor.slice(2) : `(${pieza.valor})`;
  // MariaDB admite funciones sin encerrarlas entre paréntesis.
  if (l.esSigno('(')) {
    const dentro = l.grupo().expresion();
    return /^(CURDATE|CURTIME|CURRENT_DATE|CURRENT_TIME)$/.test(palabra)
      ? palabra
      : `(${pieza.valor}(${dentro}))`;
  }
  return pieza.valor;
}

const NO_DIBUJADOS = ['ENGINE_ATTRIBUTE', 'SECONDARY_ENGINE_ATTRIBUTE', 'SRID'];

export const dialectoMysql = (motor: Motor = 'mysql'): Dialecto => ({
  lexico: {
    comillaNombre: '`',
    comillaTexto: '"',
    escapes: true,
    comentariosMysql: true,
    psql: false,
  },
  restricciones: [
    'CONSTRAINT',
    'PRIMARY',
    'UNIQUE',
    'KEY',
    'INDEX',
    'FULLTEXT',
    'SPATIAL',
    'FOREIGN',
    'CHECK',
  ],
  // En InnoDB, NO ACTION es lo mismo que RESTRICT, que se entiende mejor.
  sinAccion: 'RESTRICT',
  indicesConLargo: true,
  clave: (nombre) => nombre.toLowerCase(),
  tipo: (l, avisar) => leerTipo(l, avisar, motor),

  defecto(l, campo) {
    const alCambiar = /ON UPDATE.*/.exec(campo.porDefecto ?? '')?.[0];
    const valor = leerDefecto(l, campo);
    // Un TINYINT(1) que guarda otros números no es un booleano.
    if (campo.tipo === 'BOOLEAN' && /^-?\d+$/.test(valor ?? '') && !/^[01]$/.test(valor ?? '')) {
      campo.tipo = 'TINYINT';
    }
    return alCambiar ? [valor, alCambiar].filter(Boolean).join(' ') : valor;
  },

  atributo(l, campo) {
    if (l.tomar('KEY')) campo.pk = true;
    else if (l.una('AUTO_INCREMENT', 'AUTOINCREMENT')) campo.autoincremento = true;
    else if (l.tomar('COMMENT')) campo.comentario = l.avanzar().valor;
    else if (l.tomar('ON', 'UPDATE') && ahora(l)) {
      campo.porDefecto = [campo.porDefecto, 'ON UPDATE CURRENT_TIMESTAMP']
        .filter(Boolean)
        .join(' ');
    } else if (l.una('COLUMN_FORMAT', 'STORAGE', ...NO_DIBUJADOS)) {
      l.signo('=');
      l.avanzar();
    } else return !!l.una('VISIBLE', 'INVISIBLE', 'ASCII', 'UNICODE', 'BINARY', 'BYTE', 'ZEROFILL');
    return true;
  },

  condicion(expresion, tabla) {
    // Así guarda MariaDB un campo JSON.
    const [, nombre] = /^json_valid\s*\(\s*`?([^`]+?)`?\s*\)$/i.exec(expresion) ?? [];
    const campo = tabla.campos.find((c) => c.nombre === nombre && c.tipo === 'LONGTEXT');
    if (campo) campo.tipo = 'JSON';
    return !!campo;
  },
});
