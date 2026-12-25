import type { Campo, Indice } from './diagrama.ts';
import type { Parametros } from './tipos-mysql.ts';

export type MetodoIndice = NonNullable<Indice['postgres']>['metodo'];

export interface TipoPostgres {
  /** En minúsculas, que es como los escribe PostgreSQL. Así no se confunden con los de MySQL. */
  nombre: string;
  grupo:
    | 'Números'
    | 'Texto'
    | 'Fecha y hora'
    | 'Booleano y UUID'
    | 'JSON'
    | 'Rangos'
    | 'Red'
    | 'Otros';
  parametros: Parametros;
  /** Valor que se propone al elegir el tipo. */
  inicial?: string;
  entero?: boolean;
  /** Puede guardar cuándo cambió la fila por última vez. */
  fecha?: boolean;
  /** No se puede comparar ni ordenar, así que no admite claves ni índices B-tree. */
  sinOrden?: boolean;
  /** Índices especiales que admite, además de B-tree. */
  indices?: readonly MetodoIndice[];
}

const varios = (
  grupo: TipoPostgres['grupo'],
  nombres: string[],
  datos: Partial<TipoPostgres> = {},
): TipoPostgres[] => nombres.map((nombre) => ({ nombre, grupo, parametros: 'ninguno', ...datos }));

export const TIPOS_POSTGRES: readonly TipoPostgres[] = [
  ...varios('Números', ['integer', 'bigint', 'smallint'], { entero: true }),
  { nombre: 'numeric', grupo: 'Números', parametros: 'precision', inicial: '10,2' },
  ...varios('Números', ['real', 'double precision']),
  ...varios('Texto', ['text']),
  { nombre: 'varchar', grupo: 'Texto', parametros: 'longitud', inicial: '255' },
  { nombre: 'char', grupo: 'Texto', parametros: 'longitud', inicial: '1' },
  { nombre: 'enum', grupo: 'Texto', parametros: 'valores' },
  ...varios('Fecha y hora', ['timestamptz', 'timestamp'], { parametros: 'longitud', fecha: true }),
  ...varios('Fecha y hora', ['date'], { fecha: true }),
  ...varios('Fecha y hora', ['time'], { parametros: 'longitud', fecha: true }),
  ...varios('Fecha y hora', ['interval']),
  ...varios('Booleano y UUID', ['boolean', 'uuid']),
  ...varios('JSON', ['jsonb'], { indices: ['gin'] }),
  ...varios('JSON', ['json'], { sinOrden: true }),
  ...varios('Rangos', ['int4range', 'int8range', 'numrange', 'daterange', 'tstzrange', 'tsrange'], {
    indices: ['gist'],
  }),
  ...varios('Red', ['inet', 'cidr', 'macaddr']),
  ...varios('Otros', ['bytea']),
  { nombre: 'bit', grupo: 'Otros', parametros: 'longitud', inicial: '1' },
  { nombre: 'varbit', grupo: 'Otros', parametros: 'longitud' },
  ...varios('Otros', ['tsvector'], { indices: ['gin', 'gist'] }),
  ...varios('Otros', ['point'], { sinOrden: true, indices: ['gist'] }),
];

const porNombre = new Map(TIPOS_POSTGRES.map((t) => [t.nombre, t]));

export const tipoPostgres = (nombre: string): TipoPostgres | undefined => porNombre.get(nombre);

export const campoPostgres = (c: Campo): NonNullable<Campo['postgres']> =>
  c.postgres ?? { lista: false, actualizar: false };

export const indicePostgres = (i: Indice): NonNullable<Indice['postgres']> =>
  i.postgres ?? { metodo: 'btree', donde: '' };

/** Si el campo puede estar en un índice de esa clase. */
export function admiteIndice(c: Campo, metodo: MetodoIndice): boolean {
  const tipo = tipoPostgres(c.tipo);
  if (!tipo) return false;
  const { lista } = campoPostgres(c);
  if (metodo === 'btree') return !tipo.sinOrden;
  if (lista) return metodo === 'gin' && !tipo.sinOrden;
  return !!tipo.indices?.includes(metodo);
}
