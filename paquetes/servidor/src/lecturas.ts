import { type Lectura, tr } from '@esquemia/nucleo';
import type { Selectable } from 'kysely';
import type { Tablas } from './base.ts';
import { ErrorApi } from './errores.ts';
import type { Destino } from './lectores/comun.ts';
import { LECTORES } from './lectores/index.ts';
import { motivo } from './lectores/motivos.ts';
import type { Llavero } from './llavero.ts';
import { direccionPermitida } from './permitidos.ts';
import { Limitador, MINUTO } from './seguridad.ts';

export type FilaConexion = Selectable<Tablas['conexion']>;
type Datos = Pick<
  FilaConexion,
  'motor' | 'servidor' | 'puerto' | 'usuario' | 'cifrado' | 'ca' | 'proyecto_id' | 'usuario_id'
>;

/** Lo que puede tardar una lectura entera. */
const ESPERA_LECTURA = MINUTO;
/** Una base grande ocupa bastante memoria mientras se lee. */
const LECTURAS_A_LA_VEZ = 4;

/**
 * La contraseña queda atada a su proyecto y a su servidor. Si alguien cambia la conexión para
 * enviarla a otro lado, ya no se puede descifrar.
 */
export const atadura = (c: Datos) =>
  JSON.stringify([
    // Las que no tienen proyecto están atadas a su cuenta, igual que en la 1.4.0.
    c.proyecto_id === null ? c.usuario_id : `proyecto ${c.proyecto_id}`,
    c.motor,
    c.servidor.toLowerCase(),
    c.puerto,
    c.usuario,
    c.cifrado,
    c.ca,
  ]);

/** Lee la estructura de las bases reales. */
export class Lecturas {
  readonly #limitador = new Limitador();
  readonly #leyendo = new Set<number>();
  readonly #llavero: Llavero;
  readonly #permitidos: string[];
  readonly #encendidas: boolean;

  constructor(llavero: Llavero, permitidos: string[], encendidas = true) {
    this.#llavero = llavero;
    this.#permitidos = permitidos;
    this.#encendidas = encendidas;
  }

  /** La contraseña guardada, o `null` si no hay o ya no se puede usar. */
  abrir(c: FilaConexion): string | null {
    return c.contrasena && this.#llavero.descifrar(c.contrasena, atadura(c));
  }

  /** La que pide una persona: cada una lee de a una base. Sin contraseña usa la guardada. */
  async pedir(
    usuario: number,
    c: FilaConexion,
    escrita: string | null,
    alIrse: (cortar: () => void) => void,
  ): Promise<Lectura> {
    const contrasena = escrita ?? this.abrir(c);
    if (contrasena === null) {
      throw new ErrorApi(400, tr('Escribe la contraseña de la base.'), 'contrasena');
    }
    if (!this.#limitador.intentar(String(usuario), 30, 10 * MINUTO)) {
      throw new ErrorApi(429, tr('Demasiados intentos. Espera unos minutos y vuelve a probar.'));
    }
    if (this.#leyendo.has(usuario)) {
      throw new ErrorApi(409, tr('Ya se está leyendo una base. Espera a que termine.'));
    }
    if (this.#leyendo.size >= LECTURAS_A_LA_VEZ) {
      throw new ErrorApi(503, tr('Hay varias bases leyéndose. Vuelve a intentarlo en un momento.'));
    }
    this.#leyendo.add(usuario);
    try {
      return await this.leer(c, contrasena, alIrse);
    } finally {
      this.#leyendo.delete(usuario);
    }
  }

  async leer(
    c: FilaConexion,
    contrasena: string,
    alIrse: (cortar: () => void) => void,
  ): Promise<Lectura> {
    if (!this.#encendidas) {
      throw new ErrorApi(403, tr('Esta instalación no se conecta a bases.'));
    }
    const ip = await direccionPermitida(c.servidor, c.puerto, this.#permitidos);
    return conLimite({ ...c, ip, contrasena, ca: c.ca || null }, alIrse);
  }
}

/** Lee la base, y corta la conexión si tarda demasiado o si quien la pidió se fue. */
async function conLimite(d: Destino, alIrse: (cortar: () => void) => void): Promise<Lectura> {
  let cerrar: () => unknown = () => {};
  let cortada = false;
  const cortes = Promise.withResolvers<never>();
  const cortar = () => {
    cortada = true;
    cortes.reject(
      new ErrorApi(504, tr('La base tardó demasiado en contestar. Vuelve a intentarlo.')),
    );
    Promise.resolve()
      .then(() => cerrar())
      .catch(() => {});
  };
  const reloj = setTimeout(cortar, ESPERA_LECTURA);
  alIrse(cortar);
  cortes.promise.catch(() => {});
  try {
    const leer = await LECTORES[d.motor]();
    const lectura = leer(d, (c) => {
      cerrar = c;
      // Algunos drivers solo se pueden cerrar cuando terminan de conectarse.
      if (cortada) c();
    });
    return await Promise.race([lectura, cortes.promise]);
  } catch (error) {
    // Un intento que falló a medias podría dejar la conexión abierta.
    Promise.resolve()
      .then(() => cerrar())
      .catch(() => {});
    if (error instanceof ErrorApi) throw error;
    throw new ErrorApi(422, motivo(error, d));
  } finally {
    clearTimeout(reloj);
  }
}
