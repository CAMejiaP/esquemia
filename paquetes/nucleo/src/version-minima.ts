import {
  type Campo,
  type ContenidoDiagrama,
  INTERCALACION_INICIAL,
  opcionesBase,
  type Tabla,
} from './diagrama.ts';
import { tr } from './idioma.ts';
import { type Motor, nombreMotor } from './motor.ts';
import { defectoSql } from './mysql.ts';

export interface VersionMinima {
  /** Desde qué versión del motor funciona lo que dice el mensaje. */
  version: string;
  mensaje: string;
  /** En una versión anterior el script corre, pero hace otra cosa. */
  enSilencio?: true;
}

const MAXIMO_CAMPOS = 3;

function camposCon(c: ContenidoDiagrama, cumple: (campo: Campo, tabla: Tabla) => boolean): string {
  const lugares = c.tablas.flatMap((t) =>
    t.campos.filter((x) => cumple(x, t)).map((x) => `${t.nombre}.${x.nombre}`),
  );
  const mas = lugares.length - MAXIMO_CAMPOS;
  return lugares.slice(0, MAXIMO_CAMPOS).join(', ') + (mas > 0 ? tr(' y {mas} más', { mas }) : '');
}

/** Antes, una fecha obligatoria sin valor se llenaba sola con la de ese momento. */
export function timestampObligatorio(c: ContenidoDiagrama, version: string): VersionMinima[] {
  const sinValor = (x: Campo) =>
    x.tipo === 'TIMESTAMP' && !x.nulo && /^\s*(on\s+update\b.*)?$/i.test(x.porDefecto ?? '');
  // Eso solo pasaba con el primer TIMESTAMP de la tabla: los demás hacen fallar el script.
  const otros = camposCon(
    c,
    (x, t) => sinValor(x) && x !== t.campos.find((y) => y.tipo === 'TIMESTAMP' && !y.nulo),
  );
  if (otros) {
    return [
      {
        version,
        mensaje: tr(
          'Antes de {motor} {version}, solo el primer TIMESTAMP obligatorio de una tabla puede ir sin valor por defecto: {campos}.',
          { motor: nombreMotor(c.motor), version, campos: otros },
        ),
      },
    ];
  }
  const campos = camposCon(c, sinValor);
  return campos
    ? [
        {
          version,
          enSilencio: true,
          mensaje: tr(
            'Antes de {motor} {version}, estos TIMESTAMP obligatorios toman la fecha actual si no se les da una: {campos}.',
            { motor: nombreMotor(c.motor), version, campos },
          ),
        },
      ]
    : [];
}

function deMysql(c: ContenidoDiagrama): VersionMinima[] {
  const minimas = timestampObligatorio(c, '8.0');
  if (opcionesBase(c).intercalacion.includes('_0900_') && !esInicial(c)) {
    minimas.push({
      version: '8.0',
      mensaje: tr('La forma de comparar textos que elegiste necesita MySQL 8.0 o posterior.'),
    });
  }
  const campos = camposCon(c, (x) => {
    const defecto = defectoSql(x);
    return 'sql' in defecto && defecto.sql.startsWith('DEFAULT (');
  });
  if (campos) {
    minimas.push({
      version: '8.0.13',
      mensaje: tr('Estos valores por defecto necesitan MySQL 8.0.13 o posterior: {campos}.', {
        campos,
      }),
    });
  }
  if (c.tablas.some((t) => t.restricciones.length)) {
    minimas.push({
      version: '8.0.16',
      enSilencio: true,
      mensaje: tr(
        'Las condiciones CHECK necesitan MySQL 8.0.16 o posterior. Las versiones anteriores las aceptan, pero no las comprueban.',
      ),
    });
  }
  return minimas;
}

const esInicial = (c: ContenidoDiagrama) => opcionesBase(c).intercalacion === INTERCALACION_INICIAL;

function deMariadb(c: ContenidoDiagrama): VersionMinima[] {
  const minimas = timestampObligatorio(c, '10.10');
  const uuid = camposCon(c, (x) => x.tipo === 'UUID');
  if (uuid) {
    minimas.push({
      version: '10.7',
      mensaje: tr('El tipo UUID necesita MariaDB 10.7 o posterior: {campos}.', { campos: uuid }),
    });
  }
  if (opcionesBase(c).intercalacion === 'utf8mb4_uca1400_ai_ci') {
    minimas.push({
      version: '10.10',
      mensaje: tr('La forma de comparar textos que elegiste necesita MariaDB 10.10 o posterior.'),
    });
  }
  return minimas;
}

function dePostgres(c: ContenidoDiagrama): VersionMinima[] {
  const campos = camposCon(c, (x) => /\buuidv7\s*\(/i.test(x.porDefecto ?? ''));
  return campos
    ? [
        {
          version: '18',
          mensaje: tr('Estos valores por defecto necesitan PostgreSQL 18 o posterior: {campos}.', {
            campos,
          }),
        },
      ]
    : [];
}

const MINIMAS: Partial<Record<Motor, (c: ContenidoDiagrama) => VersionMinima[]>> = {
  mysql: deMysql,
  mariadb: deMariadb,
  postgresql: dePostgres,
};

/**
 * Lo que usa el diagrama y no tienen todas las versiones que Esquemia admite. No son problemas: el
 * script sirve, y solo importa a quien tenga una versión anterior.
 */
export const versionesMinimas = (motor: Motor, c: ContenidoDiagrama): VersionMinima[] =>
  MINIMAS[motor]?.(c) ?? [];
