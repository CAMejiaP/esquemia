import { lookup } from 'node:dns/promises';
import type { MesaEnsayo, MotorConConexion, PlanDePrueba, Resultado } from '@esquemia/nucleo';
import { LECTORES } from '../lectores/index.ts';

/** Los motores que se prueban en un contenedor aparte. Los demás corren en el navegador. */
export type MotorDePrueba = Exclude<MotorConConexion, 'postgresql'>;

/** Un motor que solo sirve para probar: la cuenta puede crear y borrar bases y otras cuentas. */
export interface DestinoPrueba {
  servidor: string;
  puerto: number;
  usuario: string;
  contrasena: string;
  /** Oracle: el servicio. */
  base?: string;
}

/** Con qué empieza todo lo que crea Esquemia. Lo que no empieza así no es suyo, y no lo toca. */
export const PREFIJO = 'esquemia_prueba_';

/** Lo que la prueba puede traer. Con más, no cabe en la pantalla ni conviene en la memoria. */
export const MAXIMO_LEIDO = 32 * 1024 * 1024;
export const MAXIMO_LEIDAS = 20_000;
/** Un ciclo puede decir lo mismo un millón de veces. */
export const MAXIMO_AVISOS = 1000;
export const ESPERA_CONEXION = 10_000;

export class DemasiadasFilas extends Error {}

/** Una conexión a la base de una prueba, con la cuenta que solo llega a ella. */
export interface Puesto {
  correr(plan: PlanDePrueba): Promise<Resultado>;
  /** Para ensayar un script: ejecuta una cosa cada vez, y lee cómo quedó la base. */
  mesa: MesaEnsayo;
  /** Cuánto ha mandado la base, si se puede saber. */
  leido(): number;
  /** Suelta la conexión sin esperar a nadie. */
  soltar(): void;
}

/** La conexión con la que se preparan y se borran las bases de prueba de un motor. */
export interface Taller {
  /** Las bases que tiene el motor, sin las propias. */
  bases(): Promise<string[]>;
  crear(nombre: string, clave: string): Promise<void>;
  abrir(nombre: string, clave: string): Promise<Puesto>;
  /** Corta lo que siga corriendo ahí, y borra la base y su cuenta. */
  borrar(nombre: string): Promise<void>;
  cerrar(): Promise<unknown>;
}

export type AbrirTaller = (d: DestinoPrueba) => Promise<Taller>;

/** Lee la base de una prueba igual que una real, con la cuenta que solo llega a ella. */
export function lectorDe(motor: MotorDePrueba, d: DestinoPrueba, nombre: string, clave: string) {
  let cortar: () => unknown = () => {};
  return {
    async leer() {
      const [{ address }, lector] = await Promise.all([lookup(d.servidor), LECTORES[motor]()]);
      return lector(
        {
          motor,
          servidor: d.servidor,
          ip: address,
          puerto: d.puerto,
          base: motor === 'oracle' ? (d.base ?? 'FREEPDB1') : nombre,
          // En MongoDB, la base donde vive la cuenta.
          esquema: motor === 'mongodb' ? nombre : '',
          usuario: nombre,
          contrasena: clave,
          // El certificado lo inventó el contenedor, y MySQL no recibe la contraseña sin cifrar.
          cifrado: motor === 'mysql' || motor === 'sqlserver' ? 'sin verificar' : 'no',
          ca: null,
        },
        (x) => {
          cortar = x;
        },
      );
    },
    cortar: () => {
      cortar();
    },
  };
}
