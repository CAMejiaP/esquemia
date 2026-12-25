import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { linkSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const ARCHIVO_CLAVE = 'esquemia.clave';
const VERSION = 'v1.';
const LARGO_IV = 12;
const LARGO_SELLO = 16;

/**
 * Cifra las contraseñas de las conexiones. La clave se crea sola y va en un archivo aparte de la
 * base, así que una copia de los datos no alcanza para leerlas.
 */
export class Llavero {
  readonly #archivo: string;

  constructor(carpetaDatos: string) {
    this.#archivo = join(carpetaDatos, ARCHIVO_CLAVE);
  }

  /** `para` ata lo cifrado a un uso: en otro no se puede descifrar. */
  cifrar(texto: string, para: string): string {
    const iv = randomBytes(LARGO_IV);
    const cifrador = createCipheriv('aes-256-gcm', this.#leer() ?? this.#crear(), iv);
    cifrador.setAAD(Buffer.from(para));
    const cifrado = Buffer.concat([cifrador.update(texto, 'utf8'), cifrador.final()]);
    return VERSION + Buffer.concat([iv, cifrador.getAuthTag(), cifrado]).toString('base64url');
  }

  /** `null` si se cifró con otra clave, como pasa al restaurar una copia en otro servidor. */
  descifrar(guardado: string, para: string): string | null {
    const clave = this.#leer();
    if (!clave || !guardado.startsWith(VERSION)) return null;
    const datos = Buffer.from(guardado.slice(VERSION.length), 'base64url');
    try {
      const descifrador = createDecipheriv('aes-256-gcm', clave, datos.subarray(0, LARGO_IV), {
        authTagLength: LARGO_SELLO,
      });
      descifrador.setAAD(Buffer.from(para));
      descifrador.setAuthTag(datos.subarray(LARGO_IV, LARGO_IV + LARGO_SELLO));
      const abierto = descifrador.update(datos.subarray(LARGO_IV + LARGO_SELLO));
      return Buffer.concat([abierto, descifrador.final()]).toString('utf8');
    } catch {
      return null;
    }
  }

  #leer(): Buffer | null {
    try {
      const clave = Buffer.from(readFileSync(this.#archivo, 'utf8').trim(), 'base64url');
      if (clave.length !== 32) throw new Error(`${ARCHIVO_CLAVE}: ${clave.length} bytes`);
      return clave;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  #crear(): Buffer {
    const clave = randomBytes(32);
    // Aparece completa o no aparece, y nunca encima de otra.
    const parcial = `${this.#archivo}.${randomBytes(6).toString('hex')}`;
    writeFileSync(parcial, `${clave.toString('base64url')}\n`, { mode: 0o600, flush: true });
    try {
      linkSync(parcial, this.#archivo);
      return clave;
    } catch (error) {
      const otra = (error as NodeJS.ErrnoException).code === 'EEXIST' && this.#leer();
      if (otra) return otra;
      throw error;
    } finally {
      rmSync(parcial, { force: true });
    }
  }
}
