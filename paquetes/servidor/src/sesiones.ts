import type { Usuario } from '@esquemia/nucleo';
import { tr } from '@esquemia/nucleo';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Base } from './base.ts';
import { ErrorApi } from './errores.ts';
import { crearToken, DIA, dentroDe, hashToken } from './seguridad.ts';

const COOKIE = 'esquemia_sesion';
const DURACION = 30 * DIA;

export class Sesiones {
  readonly #base: Base;
  readonly #segura: boolean;

  constructor(base: Base, segura: boolean) {
    this.#base = base;
    this.#segura = segura;
  }

  async usuario(peticion: FastifyRequest): Promise<Usuario | null> {
    const token = peticion.cookies[COOKIE];
    if (!token) return null;
    const fila = await this.#base
      .selectFrom('sesion')
      .innerJoin('usuario', 'usuario.id', 'sesion.usuario_id')
      .select([
        'usuario.id',
        'usuario.nombre',
        'usuario.correo',
        'usuario.es_administrador',
        'usuario.conecta_bases',
        'usuario.hash_contrasena',
        'usuario.ldap_id',
      ])
      .where('sesion.hash_token', '=', hashToken(token))
      .where('sesion.fecha_expiracion', '>', new Date().toISOString())
      .executeTakeFirst();
    return fila ? aUsuario(fila) : null;
  }

  async exigir(peticion: FastifyRequest): Promise<Usuario> {
    const usuario = await this.usuario(peticion);
    if (!usuario) throw new ErrorApi(401, tr('Entra a tu cuenta para continuar.'));
    return usuario;
  }

  async exigirAdministrador(peticion: FastifyRequest): Promise<Usuario> {
    const usuario = await this.exigir(peticion);
    if (!usuario.esAdministrador) {
      throw new ErrorApi(403, tr('Solo una cuenta administradora puede hacer esto.'));
    }
    return usuario;
  }

  async abrir(respuesta: FastifyReply, usuarioId: number) {
    const token = crearToken();
    await this.#base
      .insertInto('sesion')
      .values({
        usuario_id: usuarioId,
        hash_token: hashToken(token),
        fecha_expiracion: dentroDe(DURACION),
      })
      .execute();
    respuesta.setCookie(COOKIE, token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: this.#segura,
      maxAge: DURACION / 1000,
    });
  }

  async cerrar(peticion: FastifyRequest, respuesta: FastifyReply) {
    const token = peticion.cookies[COOKIE];
    if (token) {
      await this.#base.deleteFrom('sesion').where('hash_token', '=', hashToken(token)).execute();
    }
    respuesta.clearCookie(COOKIE, { path: '/' });
  }

  async cerrarTodas(usuarioId: number) {
    await dejarFuera(this.#base, usuarioId);
  }
}

/** Cierra las sesiones de una cuenta, y borra las claves con las que otros programas entran como ella. */
export async function dejarFuera(base: Base, usuarioId: number) {
  await base.deleteFrom('sesion').where('usuario_id', '=', usuarioId).execute();
  await base.deleteFrom('clave_mcp').where('usuario_id', '=', usuarioId).execute();
}

export function aUsuario(fila: {
  id: number;
  nombre: string;
  correo: string;
  es_administrador: number;
  conecta_bases: number;
  hash_contrasena: string | null;
  ldap_id: string | null;
}): Usuario {
  return {
    id: fila.id,
    nombre: fila.nombre,
    correo: fila.correo,
    esAdministrador: fila.es_administrador === 1,
    conectaBases: fila.es_administrador === 1 || fila.conecta_bases === 1,
    conContrasena: fila.hash_contrasena !== null,
    enDirectorio: fila.ldap_id !== null,
  };
}
