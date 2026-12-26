import { Socket } from 'node:net';
import { DemasiadoGrande, type Lectura, type MotorConConexion } from '@esquemia/nucleo';

export { DemasiadoGrande, MAXIMO_SCRIPT, porTabla, Redactor } from '@esquemia/nucleo';

/** A qué base conectarse, con la dirección ya resuelta y permitida. */
export interface Destino {
  motor: MotorConConexion;
  /** El nombre que escribió la persona: con él se comprueba el certificado. */
  servidor: string;
  ip: string;
  puerto: number;
  base: string;
  esquema: string;
  usuario: string;
  contrasena: string;
  cifrado: 'verificar' | 'sin verificar' | 'no';
  ca: string | null;
}

/**
 * Lee la estructura de una base. Solo ejecuta consultas propias que leen el catálogo, y deja en
 * `alCerrar` cómo cortar la conexión si tarda demasiado.
 */
export type Lector = (d: Destino, alCerrar: (cerrar: () => unknown) => void) => Promise<Lectura>;

/** Lo que se puede contar a la persona de por qué no se pudo leer. */
export class ErrorBase extends Error {}

export const MAXIMO_TABLAS = 1000;
export const ESPERA_CONEXION = 10_000;
/** Lo que puede tardar una sola consulta en el servidor de la base. */
export const ESPERA_CONSULTA = 30_000;

/** El certificado se comprueba con el nombre, aunque se conecte a la dirección ya resuelta. */
export const opcionesTls = (d: Destino) =>
  d.cifrado === 'no'
    ? undefined
    : { rejectUnauthorized: d.cifrado === 'verificar', ...(d.ca && { ca: d.ca }) };

/** Conecta siempre a la dirección comprobada, pida lo que pida el driver. */
export class EnchufeFijo extends Socket {
  private readonly destino: Destino;
  constructor(destino: Destino) {
    super();
    this.destino = destino;
  }
  override connect(..._: unknown[]): this {
    const { ip, puerto } = this.destino;
    return super.connect({ host: ip, port: puerto });
  }
}

export function limitarTablas(cuantas: number) {
  if (cuantas > MAXIMO_TABLAS) throw new DemasiadoGrande();
}
