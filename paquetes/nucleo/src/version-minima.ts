import { type ContenidoDiagrama, INTERCALACION_INICIAL, opcionesBase } from './diagrama.ts';
import { tr } from './idioma.ts';
import type { Motor } from './motor.ts';
import { defectoSql } from './mysql.ts';

export interface VersionMinima {
  /** Desde qué versión del motor funciona lo que dice el mensaje. */
  version: string;
  mensaje: string;
}

const MAXIMO_CAMPOS = 3;

function camposCon(
  c: ContenidoDiagrama,
  cumple: (campo: ContenidoDiagrama['tablas'][number]['campos'][number]) => boolean,
): string {
  const lugares = c.tablas.flatMap((t) =>
    t.campos.filter(cumple).map((x) => `${t.nombre}.${x.nombre}`),
  );
  const mas = lugares.length - MAXIMO_CAMPOS;
  return lugares.slice(0, MAXIMO_CAMPOS).join(', ') + (mas > 0 ? tr(' y {mas} más', { mas }) : '');
}

function deMysql(c: ContenidoDiagrama): VersionMinima[] {
  const minimas: VersionMinima[] = [];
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
      mensaje: tr(
        'Las condiciones CHECK necesitan MySQL 8.0.16 o posterior. Las versiones anteriores las aceptan, pero no las comprueban.',
      ),
    });
  }
  return minimas;
}

const esInicial = (c: ContenidoDiagrama) => opcionesBase(c).intercalacion === INTERCALACION_INICIAL;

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
  postgresql: dePostgres,
};

/**
 * Lo que usa el diagrama y no tienen todas las versiones que Esquemia admite. No son problemas: el
 * script sirve, y solo importa a quien tenga una versión anterior.
 */
export const versionesMinimas = (motor: Motor, c: ContenidoDiagrama): VersionMinima[] =>
  MINIMAS[motor]?.(c) ?? [];
