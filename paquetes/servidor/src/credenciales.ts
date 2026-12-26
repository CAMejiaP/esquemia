import { tr } from '@esquemia/nucleo';
import type { FastifyBaseLogger } from 'fastify';
import type { Base } from './base.ts';
import type { Persona } from './directorio.ts';
import { ErrorApi } from './errores.ts';
import { contrasenaCorrecta, Limitador, MINUTO, red } from './seguridad.ts';
import type { Servicios } from './servicios.ts';

const DEMASIADOS = 'Demasiados intentos. Espera unos minutos y vuelve a probar.';

/** Comprueba contraseñas, de Esquemia y del directorio, y cuenta los intentos. */
export class Credenciales {
  readonly limitador = new Limitador();
  readonly #base: Base;
  readonly #servicios: Servicios;
  readonly #log: FastifyBaseLogger;

  constructor(base: Base, servicios: Servicios, log: FastifyBaseLogger) {
    this.#base = base;
    this.#servicios = servicios;
    this.#log = log;
  }

  limitar(clave: string, maximo: number, ventana: number) {
    if (!this.limitador.intentar(clave, maximo, ventana)) throw new ErrorApi(429, tr(DEMASIADOS));
  }

  async #preguntar<T>(consulta: Promise<T>): Promise<T> {
    try {
      return await consulta;
    } catch (error) {
      this.#log.error(error, tr('No se pudo consultar el directorio'));
      throw new ErrorApi(
        503,
        tr(
          'No se pudo consultar el directorio de tu organización. Mientras tanto solo entran las cuentas con contraseña de Esquemia.',
        ),
      );
    }
  }

  /** Comprueba las credenciales en el directorio. `null` si no hay directorio o no son correctas. */
  async identificar(
    ip: string,
    buscada: { nombre: string } | { id: string },
    contrasena: string,
  ): Promise<Persona | null> {
    // El mismo de principio a fin, aunque mientras tanto se configure otro.
    const { directorio } = this.#servicios;
    if (!directorio) return null;
    const persona = await this.#preguntar(
      'id' in buscada ? directorio.buscarPorId(buscada.id) : directorio.buscar(buscada.nombre),
    );
    // Una persona tiene varios nombres (usuario, correo…): se cuentan juntos, para no bloquearle la
    // cuenta en el directorio.
    const clave = `directorio|${red(ip)}|${persona?.id}`;
    if (persona) this.limitar(clave, 5, 15 * MINUTO);
    if (!(await this.#preguntar(directorio.comprobar(persona, contrasena)))) return null;
    this.limitador.olvidar(clave);
    return persona;
  }

  /** Vuelve a pedir la contraseña a quien ya entró. */
  async exigir(ip: string, usuarioId: number, contrasena: string, campo: string) {
    const clave = `confirmar|${usuarioId}`;
    this.limitar(clave, 10, 15 * MINUTO);
    const fila = await this.#base
      .selectFrom('usuario')
      .select(['hash_contrasena', 'ldap_id'])
      .where('id', '=', usuarioId)
      .executeTakeFirst();
    const correcta =
      fila?.hash_contrasena === null && fila.ldap_id
        ? await this.identificar(ip, { id: fila.ldap_id }, contrasena)
        : await contrasenaCorrecta(fila?.hash_contrasena, contrasena);
    if (!correcta) {
      throw new ErrorApi(400, tr('La contraseña no es correcta.'), campo);
    }
    this.limitador.olvidar(clave);
  }
}
