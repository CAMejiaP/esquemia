export type Parametros = 'ninguno' | 'longitud' | 'precision' | 'valores';

export interface TipoMysql {
  nombre: string;
  grupo: 'Números' | 'Texto' | 'Fecha y hora' | 'Binarios' | 'UUID y red' | 'Otros';
  parametros: Parametros;
  /** Valor que se propone al elegir el tipo. */
  inicial?: string;
  /** Sin longitud, MySQL rechaza el tipo. */
  obligatorio?: boolean;
  sinSigno?: boolean;
  entero?: boolean;
}

const entero = (nombre: string): TipoMysql => ({
  nombre,
  grupo: 'Números',
  parametros: 'ninguno',
  sinSigno: true,
  entero: true,
});
const simple = (grupo: TipoMysql['grupo'], ...nombres: string[]): TipoMysql[] =>
  nombres.map((nombre) => ({ nombre, grupo, parametros: 'ninguno' }));

export const TIPOS_MYSQL: readonly TipoMysql[] = [
  entero('INT'),
  entero('BIGINT'),
  entero('SMALLINT'),
  entero('TINYINT'),
  entero('MEDIUMINT'),
  // MySQL marca como obsoleto UNSIGNED fuera de los enteros, así que no se ofrece.
  { nombre: 'DECIMAL', grupo: 'Números', parametros: 'precision', inicial: '10,2' },
  ...simple('Números', 'FLOAT', 'DOUBLE', 'BOOLEAN'),
  { nombre: 'BIT', grupo: 'Números', parametros: 'longitud', inicial: '1' },
  {
    nombre: 'VARCHAR',
    grupo: 'Texto',
    parametros: 'longitud',
    inicial: '255',
    obligatorio: true,
  },
  { nombre: 'CHAR', grupo: 'Texto', parametros: 'longitud', inicial: '1' },
  ...simple('Texto', 'TEXT', 'TINYTEXT', 'MEDIUMTEXT', 'LONGTEXT'),
  { nombre: 'ENUM', grupo: 'Texto', parametros: 'valores', obligatorio: true },
  { nombre: 'SET', grupo: 'Texto', parametros: 'valores', obligatorio: true },
  ...simple('Fecha y hora', 'DATE'),
  { nombre: 'DATETIME', grupo: 'Fecha y hora', parametros: 'longitud' },
  { nombre: 'TIMESTAMP', grupo: 'Fecha y hora', parametros: 'longitud' },
  { nombre: 'TIME', grupo: 'Fecha y hora', parametros: 'longitud' },
  ...simple('Fecha y hora', 'YEAR'),
  { nombre: 'BINARY', grupo: 'Binarios', parametros: 'longitud', inicial: '16' },
  {
    nombre: 'VARBINARY',
    grupo: 'Binarios',
    parametros: 'longitud',
    inicial: '255',
    obligatorio: true,
  },
  ...simple('Binarios', 'BLOB', 'TINYBLOB', 'MEDIUMBLOB', 'LONGBLOB'),
  ...simple('Otros', 'JSON', 'GEOMETRY', 'POINT', 'LINESTRING', 'POLYGON'),
];

/** MariaDB tiene los de MySQL y dos propios. */
export const TIPOS_MARIADB: readonly TipoMysql[] = [
  ...TIPOS_MYSQL,
  ...simple('UUID y red', 'UUID', 'INET6'),
];

const porNombre = new Map(TIPOS_MARIADB.map((t) => [t.nombre, t]));

/** El tipo con ese nombre en MySQL o en MariaDB. */
export const tipoMysql = (nombre: string): TipoMysql | undefined => porNombre.get(nombre);
