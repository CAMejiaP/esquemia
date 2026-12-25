import { createHash, randomBytes } from 'node:crypto';
import argon2 from 'argon2';

// Configuración mínima que recomienda OWASP para Argon2id, la variante que usa la librería.
const OPCIONES = { memoryCost: 19456, timeCost: 2, parallelism: 1 };

export const crearHashContrasena = (contrasena: string) => argon2.hash(contrasena, OPCIONES);

const hashFalso = crearHashContrasena(randomBytes(16).toString('hex'));

/** Sin cuenta también calcula un hash, para que la demora no revele si el correo existe. */
export async function contrasenaCorrecta(hash: string | null | undefined, contrasena: string) {
  const coincide = await argon2.verify(hash ?? (await hashFalso), contrasena);
  return typeof hash === 'string' && coincide;
}

export const crearToken = () => randomBytes(32).toString('base64url');
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export const MINUTO = 60_000;
export const HORA = 60 * MINUTO;
export const DIA = 24 * HORA;
export const dentroDe = (ms: number) => new Date(Date.now() + ms).toISOString();

/** Quien tiene IPv6 dispone de un bloque /64 entero, así que sus direcciones cuentan como una. */
export function red(ip: string): string {
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [inicio = '', fin] = ip.split('%')[0]?.split('::') ?? [];
  const grupos = (texto: string) => (texto ? texto.split(':') : []);
  const antes = grupos(inicio);
  const despues = grupos(fin ?? '');
  const ceros = Array<string>(Math.max(0, 8 - antes.length - despues.length)).fill('0');
  return [...antes, ...ceros, ...despues]
    .slice(0, 4)
    .map((g) => Number.parseInt(g, 16).toString(16))
    .join(':');
}

/** Cuenta intentos por clave en memoria. Se reinicia con el servidor. */
export class Limitador {
  readonly #cuentas = new Map<string, { usados: number; vence: number }>();

  /** Anota un intento y dice si está permitido. */
  intentar(clave: string, maximo: number, ventana: number): boolean {
    const ahora = Date.now();
    if (this.#cuentas.size > 10_000) {
      for (const [k, v] of this.#cuentas) if (v.vence <= ahora) this.#cuentas.delete(k);
    }
    let cuenta = this.#cuentas.get(clave);
    if (!cuenta || cuenta.vence <= ahora) {
      cuenta = { usados: 0, vence: ahora + ventana };
      this.#cuentas.set(clave, cuenta);
    }
    cuenta.usados += 1;
    return cuenta.usados <= maximo;
  }

  olvidar(clave: string) {
    this.#cuentas.delete(clave);
  }
}
