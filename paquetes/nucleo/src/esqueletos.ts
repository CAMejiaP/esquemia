import type { ClaseObjeto, ContenidoDiagrama, Objeto } from './diagrama.ts';
import { tr, trNombre } from './idioma.ts';
import type { Motor } from './motor.ts';
import { crearId, nombreLibre } from './operaciones.ts';
import { NOMBRAR } from './renombrar.ts';
import type { MotorSql } from './tipos.ts';
import { armadoInicial } from './vistas.ts';

/** Lo que se pregunta antes de escribir una función, un procedimiento o un trigger. */
export interface DatosObjeto {
  nombre: string;
  parametros: { id: string; nombre: string; tipo: string }[];
  /** Lo que devuelve una función. */
  devuelve: string;
  /** Lo que vigila un trigger. */
  tabla: string;
  momento: Momento;
  evento: Evento;
}
export type Momento = 'BEFORE' | 'AFTER';
export type Evento = 'INSERT' | 'UPDATE' | 'DELETE';
export const EVENTOS: readonly Evento[] = ['INSERT', 'UPDATE', 'DELETE'];

/** SQL Server solo avisa después de guardar. */
export const momentosDe = (motor: Motor): readonly Momento[] =>
  motor === 'sqlserver' ? ['AFTER'] : ['BEFORE', 'AFTER'];

/** Los tipos que más se usan en un parámetro. Se puede escribir otro. */
const TIPOS: Record<MotorSql, readonly [string, ...string[]]> = {
  mysql: ['INT', 'BIGINT', 'DECIMAL(10,2)', 'VARCHAR(255)', 'TEXT', 'DATE', 'DATETIME', 'BOOLEAN'],
  mariadb: [
    'INT',
    'BIGINT',
    'DECIMAL(10,2)',
    'VARCHAR(255)',
    'TEXT',
    'DATE',
    'DATETIME',
    'BOOLEAN',
  ],
  postgresql: ['bigint', 'integer', 'numeric', 'text', 'date', 'timestamptz', 'boolean', 'uuid'],
  sqlserver: ['int', 'bigint', 'decimal(10,2)', 'nvarchar(255)', 'date', 'datetime2', 'bit'],
  oracle: ['NUMBER', 'VARCHAR2', 'DATE', 'TIMESTAMP', 'CLOB'],
  sqlite: ['INTEGER'],
};
export const tiposDeParametro = (motor: Motor): readonly string[] =>
  motor === 'mongodb' ? [] : TIPOS[motor];
export const tipoDeParametro = (motor: Motor): string => tiposDeParametro(motor)[0] ?? '';

/** Un objeto vacío que el motor ya acepta: solo falta escribir lo que hace. */
export function esqueleto(motor: MotorSql, clase: Exclude<ClaseObjeto, 'vista'>, d: DatosObjeto) {
  const nombrar = NOMBRAR[motor];
  const nombre = nombrar(d.nombre);
  const tabla = nombrar(d.tabla);
  const parametro = (n: string) =>
    motor === 'sqlserver' ? `@${n.replace(/^@/, '').replace(/[^\p{L}\p{N}_]/gu, '_')}` : nombrar(n);
  const lista = d.parametros
    .filter((p) => p.nombre.trim())
    .map((p) => `${parametro(p.nombre.trim())} ${p.tipo.trim() || tipoDeParametro(motor)}`)
    .join(', ');
  const devuelve = d.devuelve.trim() || tipoDeParametro(motor);
  const nota = `-- ${tr('Escribe aquí lo que hace.')}`;
  const cuando = `${d.momento} ${d.evento} ON ${tabla}`;

  if (motor === 'mysql' || motor === 'mariadb') {
    const cuerpo = (linea = '') => `BEGIN\n  ${nota}${linea && `\n  ${linea}`}\nEND`;
    if (clase === 'funcion') {
      return `CREATE FUNCTION ${nombre}(${lista})\nRETURNS ${devuelve}\nREADS SQL DATA\n${cuerpo('RETURN NULL;')}`;
    }
    return clase === 'procedimiento'
      ? `CREATE PROCEDURE ${nombre}(${lista})\n${cuerpo()}`
      : `CREATE TRIGGER ${nombre}\n${cuando}\nFOR EACH ROW\n${cuerpo()}`;
  }
  if (motor === 'postgresql') {
    const cuerpo = (linea = '') =>
      `LANGUAGE plpgsql AS $$\nBEGIN\n  ${nota}${linea && `\n  ${linea}`}\nEND\n$$`;
    if (clase === 'funcion') {
      return `CREATE FUNCTION ${nombre}(${lista})\nRETURNS ${devuelve}\n${cuerpo('RETURN NULL;')}`;
    }
    if (clase === 'procedimiento') return `CREATE PROCEDURE ${nombre}(${lista})\n${cuerpo()}`;
    // Al borrar no hay fila nueva, y devolver un valor vacío antes de borrar lo cancelaría.
    const fila = d.evento === 'DELETE' ? 'OLD' : 'NEW';
    return `CREATE FUNCTION ${nombre}()\nRETURNS trigger\n${cuerpo(`RETURN ${fila};`)};\n\nCREATE TRIGGER ${nombre}\n${cuando}\nFOR EACH ROW EXECUTE FUNCTION ${nombre}()`;
  }
  if (motor === 'sqlserver') {
    if (clase === 'funcion') {
      return `CREATE FUNCTION ${nombre}(${lista})\nRETURNS ${devuelve}\nAS\nBEGIN\n  ${nota}\n  RETURN NULL;\nEND`;
    }
    const cuerpo = `AS\nBEGIN\n  SET NOCOUNT ON;\n  ${nota}\nEND`;
    return clase === 'procedimiento'
      ? `CREATE PROCEDURE ${nombre}${lista && `\n  ${lista}`}\n${cuerpo}`
      : `CREATE TRIGGER ${nombre} ON ${tabla}\nAFTER ${d.evento}\n${cuerpo}`;
  }
  if (motor === 'oracle') {
    const parentesis = lista && `(${lista})`;
    if (clase === 'funcion') {
      return `CREATE OR REPLACE FUNCTION ${nombre}${parentesis}\nRETURN ${devuelve}\nIS\nBEGIN\n  ${nota}\n  RETURN NULL;\nEND;`;
    }
    return clase === 'procedimiento'
      ? `CREATE OR REPLACE PROCEDURE ${nombre}${parentesis}\nIS\nBEGIN\n  ${nota}\n  NULL;\nEND;`
      : `CREATE OR REPLACE TRIGGER ${nombre}\n${cuando}\nFOR EACH ROW\nBEGIN\n  ${nota}\n  NULL;\nEND;`;
  }
  return `CREATE TRIGGER ${nombre}\n${cuando}\nFOR EACH ROW\nBEGIN\n  ${nota}\n  SELECT 1;\nEND;`;
}

/** Los nombres que ya no se pueden usar. */
const ocupados = (c: ContenidoDiagrama) => [
  ...c.tablas.map((t) => t.nombre),
  ...(c.objetos ?? []).map((o) => o.nombre),
];

export const nombreDeObjeto = (c: ContenidoDiagrama, base: string) =>
  nombreLibre(base, ocupados(c));

/** Una vista nueva, armada sobre una tabla. */
export function vistaNueva(
  c: ContenidoDiagrama,
  tabla: string,
  sitio: { x: number; y: number },
): Objeto {
  const suya = c.tablas.find((t) => t.id === tabla);
  return {
    id: crearId(),
    clase: 'vista',
    nombre: nombreDeObjeto(c, `${trNombre('vista')}_${suya?.nombre ?? ''}`.replace(/_$/, '')),
    sql: '',
    armado: armadoInicial(c, tabla),
    ...sitio,
  };
}
