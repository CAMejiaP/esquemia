import { z } from 'zod';
import { mensaje } from './idioma.ts';
import type { Motor } from './motor.ts';

/** Conexiones a bases reales. SQLite no lleva: es un archivo, y se lee en el navegador. */

export const MOTORES_CON_CONEXION = [
  'mysql',
  'mariadb',
  'postgresql',
  'sqlserver',
  'oracle',
  'mongodb',
] as const;
export type MotorConConexion = (typeof MOTORES_CON_CONEXION)[number];

export const seConecta = (motor: Motor): motor is MotorConConexion =>
  MOTORES_CON_CONEXION.some((m) => m === motor);

export const PUERTOS: Record<MotorConConexion, number> = {
  mysql: 3306,
  mariadb: 3306,
  postgresql: 5432,
  sqlserver: 1433,
  oracle: 1521,
  mongodb: 27017,
};

export const CIFRADOS = ['verificar', 'sin verificar', 'no'] as const;
export type Cifrado = (typeof CIFRADOS)[number];

/** Solo un nombre o una dirección IP: ni puertos, ni barras, ni opciones escondidas. */
const SERVIDOR =
  /^(?=.{1,253}$)(?:[a-z0-9_](?:[a-z0-9_-]{0,62})(?:\.[a-z0-9_-]{1,63})*\.?|[0-9a-f:.]{2,45})$/i;
// biome-ignore lint/suspicious/noControlCharactersInRegex: son justo lo que no se admite.
const sinControl = (texto: string) => !/[\u0000-\u001f\u007f]/.test(texto);

const linea = (maximo: number) =>
  z.string().trim().max(maximo).refine(sinControl, mensaje('Hay caracteres que no se admiten.'));

export const datosConexion = z.object({
  nombre: linea(100).min(1, mensaje('Escribe un nombre para la conexión.')),
  motor: z.enum(MOTORES_CON_CONEXION),
  servidor: z
    .string()
    .trim()
    .regex(SERVIDOR, mensaje('Escribe solo el nombre o la dirección del servidor.')),
  puerto: z
    .number(mensaje('El puerto va de 1 a 65535.'))
    .int(mensaje('El puerto va de 1 a 65535.'))
    .min(1, mensaje('El puerto va de 1 a 65535.'))
    .max(65535, mensaje('El puerto va de 1 a 65535.')),
  /** En Oracle, el nombre del servicio. */
  base: linea(128)
    .min(1, mensaje('Escribe el nombre de la base.'))
    // En Oracle va dentro de la dirección, donde estos signos agregan opciones.
    .regex(/^[^/?()@"\\]+$/, mensaje('Hay caracteres que no se admiten.')),
  /** Vacío usa el de siempre. En MongoDB, la base donde está la cuenta. */
  esquema: linea(128),
  usuario: linea(128),
  cifrado: z.enum(CIFRADOS),
  /** Certificado de quien firma el del servidor, si no es uno conocido. */
  ca: z
    .string()
    .trim()
    .max(20_000)
    .refine(
      (x) => !x || /^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----$/.test(x),
      mensaje('El certificado debe estar en formato PEM.'),
    ),
});
export type DatosConexion = z.infer<typeof datosConexion>;

const contrasena = z.string().max(1000);

/** `contrasena` solo llega para guardarla. Sin ella, la que estuviera guardada se queda. */
export const conexionNueva = datosConexion.extend({ contrasena: contrasena.nullable() });
export type ConexionNueva = z.infer<typeof conexionNueva>;

/** Lo que el servidor cuenta de una conexión: si hay contraseña guardada, y nunca cuál es. */
export interface Conexion extends DatosConexion {
  id: number;
  guardada: boolean;
}

export interface ListaConexiones {
  /** Quien administra tiene que activarlas, y decir a qué servidores. */
  activas: boolean;
  conexiones: Conexion[];
}

/** Sin contraseña usa la guardada. */
export const pedidoLectura = z.object({
  conexion: z.number().int(),
  contrasena: contrasena.nullable(),
});

/** Una entrada de la lista de servidores permitidos: `db.local`, `*.local:5432` o `10.0.0.0/8`. */
const PERMITIDO =
  /^(?:(?:\*\.)?[a-z0-9_](?:[a-z0-9_-]*)(?:\.[a-z0-9_-]+)*|\[[0-9a-f:.]+\]|(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?|[0-9a-f:]*:[0-9a-f:.]*(?:\/\d{1,3})?)(?::\d{1,5})?$/i;

export const ajustesConexiones = z.object({
  activas: z.boolean(),
  servidores: z
    .array(
      z
        .string()
        .trim()
        .max(300)
        .regex(
          PERMITIDO,
          mensaje('Cada línea debe ser un servidor, como db.ejemplo.com o 10.0.0.0/24.'),
        ),
    )
    .max(500),
});
export type AjustesConexiones = z.infer<typeof ajustesConexiones>;

/** Una colección como la describe MongoDB. */
export interface ColeccionLeida {
  nombre: string;
  opciones: Record<string, unknown>;
  indices: (Record<string, unknown> & { key: [string, unknown][] })[];
}

/** Una fila de `sqlite_master`. */
export interface PiezaSqlite {
  type: string;
  name: string;
  tbl_name: string;
  sql: string | null;
}

/** Una vista de MongoDB. Los pasos vienen como JSON, con los tipos propios dichos aparte. */
export interface VistaLeida {
  nombre: string;
  coleccion: string;
  pasos: unknown[];
}

/** Lo que se lee de una base: un script que la describe, o sus colecciones. */
export type Lectura = {
  base: string;
  esquema: string;
  tablasEnMinusculas?: boolean;
  /** Es un MySQL viejo, que acepta las condiciones (CHECK) y no las guarda. */
  sinCondiciones?: boolean;
} & (
  | { script: string }
  | { piezas: PiezaSqlite[] }
  | { colecciones: ColeccionLeida[]; vistas: VistaLeida[] }
);
