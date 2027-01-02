import {
  type Campo,
  type ContenidoDiagrama,
  INTERCALACION_INICIAL,
  type Intercalacion,
  opcionesBase,
  type Relacion,
  type Tabla,
} from './diagrama.ts';
import { tr } from './idioma.ts';
import { objetosSql } from './objetos.ts';
import { nombreLibre, sinAcentos } from './operaciones.ts';
import { tipoMysql } from './tipos-mysql.ts';

/**
 * MariaDB nació de MySQL y comparte casi todo con él: aquí se escribe y se revisa para los dos, y
 * `contenido.motor` dice cuál es cuando hay algo distinto.
 */

/** Largo máximo de un nombre en MySQL. */
export const LARGO_NOMBRE = 64;

export const nombreMysql = (nombre: string) => `\`${nombre.replaceAll('`', '``')}\``;
export const textoMysql = (texto: string) =>
  `'${texto.replaceAll('\\', '\\\\').replaceAll("'", "''").replaceAll('\n', '\\n').replaceAll('\0', '\\0')}'`;
const lista = (nombres: string[]) => `(${nombres.map(nombreMysql).join(', ')})`;

export function tipoSql(campo: Campo): string {
  const parametros = campo.valores.length
    ? campo.valores.map(textoMysql).join(', ')
    : campo.parametros.replace(',', ', ');
  return `${campo.tipo}${parametros && `(${parametros})`}${campo.sinSigno ? ' UNSIGNED' : ''}`;
}

/**
 * Comprueba que una expresión se pueda poner entre paréntesis sin cerrarlos antes de tiempo ni
 * comentar el resto del script. Fuera de los textos tampoco admite `\\`, con la que el cliente de
 * MySQL ejecuta sus propias órdenes, ni `DELIMITER`. No comprueba que MySQL la entienda.
 */
export function expresionCerrada(expresion: string): boolean {
  let nivel = 0;
  const sinTextos = expresion.replace(/'(?:[^'\\]|\\.|'')*'|"(?:[^"\\]|\\.|"")*"|`[^`]+`/gs, ' x ');
  if (/['"`;#\\]|\/\*|--(\s|$)|^\s*delimiter\b/im.test(sinTextos) || !sinTextos.trim())
    return false;
  for (const letra of sinTextos) {
    if (letra === '(') nivel++;
    if (letra === ')' && --nivel < 0) return false;
  }
  return nivel === 0;
}

const RANGOS: Record<string, number> = {
  TINYINT: 8,
  SMALLINT: 16,
  MEDIUMINT: 24,
  INT: 32,
  BIGINT: 64,
};

const AHORA = String.raw`(?:CURRENT_TIMESTAMP|NOW|LOCALTIME|LOCALTIMESTAMP)(?:\s*\(\s*\d?\s*\))?`;
const MARCA_DE_TIEMPO = new RegExp(`^(${AHORA})?\\s*(ON\\s+UPDATE\\s+${AHORA})?$`, 'i');

export function fechaValida(texto: string): boolean {
  const [, a, m, d] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto) ?? [];
  if (!a || a === '0000') return false;
  const fecha = new Date(`${texto}T00:00:00Z`);
  return fecha.getUTCMonth() + 1 === Number(m) && fecha.getUTCDate() === Number(d);
}

export const HORA = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,6})?)?$/;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function ipv6Valida(texto: string): boolean {
  // El navegador también comprueba así la dirección de una página.
  return /^[0-9a-f:.]+$/i.test(texto) && URL.canParse(`http://[${texto}]`);
}

export type Defecto = { sql: string } | { error: string };

/** Convierte lo que la persona escribió como valor por defecto en su cláusula SQL. */
export function defectoSql(campo: Campo): Defecto {
  const { tipo } = campo;
  const escrito = campo.porDefecto?.trim() ?? '';
  if (campo.porDefecto === null || campo.autoincremento) return { sql: '' };
  if (/^null$/i.test(escrito)) {
    return campo.nulo ? { sql: 'DEFAULT NULL' } : { error: tr('el campo no acepta NULL') };
  }
  if (escrito.startsWith('(') && escrito.endsWith(')')) {
    return expresionCerrada(escrito.slice(1, -1))
      ? { sql: `DEFAULT ${escrito}` }
      : { error: tr('la expresión no está bien cerrada') };
  }
  const conValor = (sql: string): Defecto => ({ sql: `DEFAULT ${sql}` });
  // Quien ya conoce SQL suele escribir las comillas.
  const entreComillas = /^'(.*)'$/s.exec(escrito);
  const texto = entreComillas ? (entreComillas[1] ?? '').replaceAll("''", "'") : campo.porDefecto;

  const bits = RANGOS[tipo];
  if (bits) {
    if (!/^[+-]?\d{1,30}$/.test(escrito)) return { error: tr('debe ser un número entero') };
    const valor = BigInt(escrito.replace('+', ''));
    const tope = 2n ** BigInt(campo.sinSigno ? bits : bits - 1);
    return valor >= tope || valor < (campo.sinSigno ? 0n : -tope)
      ? {
          error: tr('no cabe en {tipo}{resto}', { tipo, resto: campo.sinSigno ? ' UNSIGNED' : '' }),
        }
      : conValor(String(valor));
  }
  switch (tipo) {
    case 'DECIMAL': {
      const [, enteros] = /^[+-]?(\d+)(?:\.\d+)?$/.exec(escrito) ?? [];
      if (!enteros) return { error: tr('debe ser un número') };
      const [precision = 10, escala = 0] = campo.parametros
        ? campo.parametros.split(',').map(Number)
        : [];
      return enteros.replace(/^0+/, '').length > precision - escala
        ? { error: tr('no cabe en {tipoSql}', { tipoSql: tipoSql(campo) }) }
        : conValor(escrito);
    }
    case 'FLOAT':
    case 'DOUBLE':
      return /^[+-]?\d+(\.\d+)?(e[+-]?\d{1,2})?$/i.test(escrito)
        ? conValor(escrito)
        : { error: tr('debe ser un número') };
    case 'BOOLEAN':
      return /^(true|false|0|1)$/i.test(escrito)
        ? conValor(escrito.toUpperCase())
        : { error: tr('debe ser TRUE o FALSE') };
    case 'BIT': {
      const [, digitos] = /^b?'?([01]+)'?$/i.exec(escrito) ?? [];
      if (!digitos) return { error: tr('debe tener solo ceros y unos') };
      return digitos.replace(/^0+/, '').length > Number(campo.parametros || 1)
        ? { error: tr('no cabe en {tipoSql}', { tipoSql: tipoSql(campo) }) }
        : conValor(`b'${digitos}'`);
    }
    case 'YEAR':
      return /^\d{4}$/.test(escrito) && Number(escrito) >= 1901 && Number(escrito) <= 2155
        ? conValor(escrito)
        : { error: tr('debe ser un año entre 1901 y 2155') };
    case 'DATE':
      if (/^(CURRENT_DATE|CURDATE)(\s*\(\s*\))?$/i.test(escrito)) return conValor('(CURRENT_DATE)');
      return fechaValida(texto)
        ? conValor(textoMysql(texto))
        : { error: tr('debe ser una fecha como 2026-01-31, o CURRENT_DATE') };
    case 'TIME':
      if (/^(CURRENT_TIME|CURTIME)(\s*\(\s*\))?$/i.test(escrito)) return conValor('(CURRENT_TIME)');
      return HORA.test(texto)
        ? conValor(textoMysql(texto))
        : { error: tr('debe ser una hora como 08:30:00, o CURRENT_TIME') };
    case 'DATETIME':
    case 'TIMESTAMP': {
      const marca = MARCA_DE_TIEMPO.exec(escrito);
      if (marca && escrito) {
        // MySQL exige los mismos decimales de segundo que tiene el campo.
        const decimales = Number(campo.parametros) ? `(${campo.parametros})` : '';
        const ahora = `CURRENT_TIMESTAMP${decimales}`;
        const partes = [marca[1] && `DEFAULT ${ahora}`, marca[2] && `ON UPDATE ${ahora}`];
        return { sql: partes.filter(Boolean).join(' ') };
      }
      const [fecha = '', hora] = texto.split(/[ T]/);
      const enRango =
        tipo === 'DATETIME' || (texto >= '1970-01-02' && texto.slice(0, 10) <= '2038-01-18');
      return fechaValida(fecha) && (hora === undefined || HORA.test(hora)) && enRango
        ? conValor(textoMysql(texto))
        : { error: tr('debe ser CURRENT_TIMESTAMP o una fecha como 2026-01-31 08:30:00') };
    }
    case 'UUID':
      if (/^uuid\s*\(\s*\)$/i.test(escrito)) return conValor('(UUID())');
      return UUID.test(texto)
        ? conValor(textoMysql(texto))
        : { error: tr('debe ser UUID(), o un UUID escrito completo') };
    case 'INET6':
      return ipv6Valida(texto)
        ? conValor(textoMysql(texto))
        : { error: tr('debe ser una dirección como 2001:db8::1 o ::ffff:10.0.0.1') };
    case 'JSON':
      try {
        JSON.parse(texto);
        return conValor(`(${textoMysql(texto)})`);
      } catch {
        return { error: tr('no es un JSON válido') };
      }
    case 'ENUM':
      return campo.valores.includes(texto)
        ? conValor(textoMysql(texto))
        : { error: tr('debe ser uno de los valores permitidos') };
    case 'SET':
      return texto === '' || texto.split(',').every((x) => campo.valores.includes(x))
        ? conValor(textoMysql(texto))
        : { error: tr('debe usar los valores permitidos, separados por comas') };
    case 'CHAR':
    case 'VARCHAR':
      return [...texto].length > Number(campo.parametros || 1)
        ? { error: tr('no cabe en {tipoSql}', { tipoSql: tipoSql(campo) }) }
        : conValor(textoMysql(texto));
    case 'BINARY':
    case 'VARBINARY':
      return new TextEncoder().encode(texto).length > Number(campo.parametros || 1)
        ? { error: tr('no cabe en {tipoSql}', { tipoSql: tipoSql(campo) }) }
        : conValor(textoMysql(texto));
  }
  if (tipoMysql(tipo)?.grupo === 'Otros') {
    return { error: tr('este tipo solo admite una expresión entre paréntesis') };
  }
  // TEXT y BLOB no admiten un valor directo, pero sí una expresión.
  return conValor(`(${textoMysql(texto)})`);
}

/** Pares en el orden de la clave a la que apuntan, que es el que exige MySQL. */
export function paresOrdenados(relacion: Relacion, destino: Tabla): Relacion['pares'] {
  const ids = relacion.pares.map((p) => p.destino);
  const contiene = (campos: string[]) =>
    campos.length === ids.length && ids.every((id) => campos.includes(id));
  const claves = [
    destino.campos.filter((c) => c.pk).map((c) => c.id),
    ...destino.indices.filter((i) => i.unico).map((i) => i.campos),
  ];
  const orden = claves.find(contiene);
  if (!orden) return relacion.pares;
  return [...relacion.pares].sort((a, b) => orden.indexOf(a.destino) - orden.indexOf(b.destino));
}

/**
 * La inicial no se escribe: MySQL la usa igual, y las versiones que no la tienen (y MariaDB) la
 * cambian por la suya en vez de rechazar el script.
 */
const collate = (intercalacion: Intercalacion) =>
  intercalacion === INTERCALACION_INICIAL ? '' : ` COLLATE ${intercalacion}`;

/** Un campo como va en CREATE TABLE. `tipo` es otra forma de escribir el suyo. */
export function campoMysql(c: Campo, tipo = tipoSql(c)): string {
  const defecto = defectoSql(c);
  return [
    nombreMysql(c.nombre),
    tipo,
    // Sin decirlo, MySQL 5.7 y MariaDB 10.6 vuelven obligatorio un TIMESTAMP.
    c.nulo ? c.tipo === 'TIMESTAMP' && 'NULL' : 'NOT NULL',
    // El revisor ya marca los que no sirven; aquí se ven tal como se escribieron.
    'sql' in defecto ? defecto.sql : `DEFAULT ${textoMysql(c.porDefecto ?? '')}`,
    c.autoincremento && 'AUTO_INCREMENT',
    c.comentario && `COMMENT ${textoMysql(c.comentario)}`,
  ]
    .filter(Boolean)
    .join(' ');
}

export function tablaMysql(contenido: ContenidoDiagrama, t: Tabla): string {
  const nombres = new Map(t.campos.map((c) => [c.id, c.nombre]));
  const deIds = (ids: string[]) => ids.map((id) => nombres.get(id) ?? '');
  const pk = t.campos.filter((c) => c.pk);
  const lineas = t.campos.map((c) => campoMysql(c));
  if (pk.length) lineas.push(`PRIMARY KEY ${lista(pk.map((c) => c.nombre))}`);

  const usados = t.indices.map((i) => i.nombre);
  const generar = (prefijo: string, campos: string[]) => {
    const nombre = nombreGenerado([prefijo, t.nombre, ...campos].join('_'), usados);
    usados.push(nombre);
    return nombreMysql(nombre);
  };
  const cubiertos = [pk.map((c) => c.id)];
  for (const c of t.campos.filter((c) => c.unico)) {
    lineas.push(`UNIQUE KEY ${generar('uq', [c.nombre])} ${lista([c.nombre])}`);
    cubiertos.push([c.id]);
  }
  for (const i of t.indices) {
    lineas.push(
      `${i.unico ? 'UNIQUE KEY' : 'KEY'} ${nombreMysql(i.nombre)} ${lista(deIds(i.campos))}`,
    );
    cubiertos.push(i.campos);
  }
  // MySQL crearía estos índices por su cuenta; así tienen un nombre reconocible.
  for (const r of contenido.relaciones.filter((r) => r.origen === t.id)) {
    const destino = contenido.tablas.find((x) => x.id === r.destino);
    if (!destino) continue;
    const ids = paresOrdenados(r, destino).map((p) => p.origen);
    if (cubiertos.some((campos) => ids.every((id, i) => campos[i] === id))) continue;
    lineas.push(`KEY ${generar('ix', deIds(ids))} ${lista(deIds(ids))}`);
    cubiertos.push(ids);
  }
  for (const r of t.restricciones) {
    const nombre = r.nombre && `CONSTRAINT ${nombreMysql(r.nombre)} `;
    lineas.push(`${nombre}CHECK (${r.expresion.trim()})`);
  }
  const { intercalacion } = opcionesBase(contenido);
  const comentario = t.comentario && ` COMMENT=${textoMysql(t.comentario)}`;
  return `CREATE TABLE ${nombreMysql(t.nombre)} (\n  ${lineas.join(',\n  ')}\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4${collate(intercalacion)}${comentario};`;
}

const nombreGenerado = (base: string, usados: string[], clave?: (n: string) => string) =>
  // Deja sitio para el número que evita repetirlo, y no termina con un espacio, que MySQL no admite.
  nombreLibre(
    [...base]
      .slice(0, LARGO_NOMBRE - 5)
      .join('')
      .trimEnd(),
    usados,
    clave,
  );

/** Script completo. Solo es ejecutable si `revisarMysql` no encuentra errores. */
export function generarMysql(contenido: ContenidoDiagrama): string {
  const partes: string[] = [];
  const base = opcionesBase(contenido);
  if (base.crear) {
    const nombre = nombreMysql(base.nombre);
    partes.push(
      `CREATE DATABASE IF NOT EXISTS ${nombre}\n  DEFAULT CHARACTER SET utf8mb4${collate(base.intercalacion)};\nUSE ${nombre};`,
    );
  }
  partes.push(...contenido.tablas.map((t) => tablaMysql(contenido, t)));

  // Las claves foráneas van al final para que el orden de las tablas no importe.
  const tablas = new Map(contenido.tablas.map((t) => [t.id, t]));
  const usados: string[] = [];
  for (const r of contenido.relaciones) {
    const origen = tablas.get(r.origen);
    const destino = tablas.get(r.destino);
    if (!origen || !destino) continue;
    // A diferencia de los demás nombres, aquí MySQL tampoco distingue los acentos.
    const nombre = nombreGenerado(`fk_${origen.nombre}_${destino.nombre}`, usados, sinAcentos);
    usados.push(nombre);
    const pares = paresOrdenados(r, destino);
    const campos = (t: Tabla, ids: string[]) =>
      lista(ids.map((id) => t.campos.find((c) => c.id === id)?.nombre ?? ''));
    const propios = campos(
      origen,
      pares.map((p) => p.origen),
    );
    const ajenos = campos(
      destino,
      pares.map((p) => p.destino),
    );
    partes.push(
      `ALTER TABLE ${nombreMysql(origen.nombre)}\n  ADD CONSTRAINT ${nombreMysql(nombre)} FOREIGN KEY ${propios}\n  REFERENCES ${nombreMysql(destino.nombre)} ${ajenos} ON DELETE ${r.alBorrar} ON UPDATE ${r.alActualizar};`,
    );
  }
  partes.push(...objetosSql(contenido.motor ?? 'mysql', contenido));
  return partes.length ? `${partes.join('\n\n')}\n` : '';
}
