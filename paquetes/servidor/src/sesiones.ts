import type { Usuario } from '@esquemia/nucleo';
import { COOKIE_AVISO, dominioComun, tr } from '@esquemia/nucleo';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Base } from './base.ts';
import { ErrorApi } from './errores.ts';
import { crearToken, DIA, dentroDe, hashToken } from './seguridad.ts';

const COOKIE = 'esquemia_sesion';
const DURACION = 30 * DIA;

export interface Reglas {
  /** Si llegó por la dirección pública de una instalación con la administración aparte. */
  esPublica: (peticion: FastifyRequest) => boolean;
  conexiones: boolean;
  /** Dónde vale la cookie de aviso, o nulo si no hay a quién avisar. */
  aviso: { domain?: string } | null;
}

/** Nulo si la versión sin cuenta está en otro dominio: el navegador no deja unirlas. */
export function dondeAvisar(urlPublica: string | null, sinCuenta: string | null): Reglas['aviso'] {
  if (!urlPublica || !sinCuenta) return null;
  return dominioComun(new URL(urlPublica).hostname, new URL(sinCuenta).hostname);
}

export class Sesiones {
  readonly #base: Base;
  readonly #segura: boolean;
  readonly #reglas: Reglas;

  constructor(base: Base, segura: boolean, reglas: Partial<Reglas> = {}) {
    this.#base = base;
    this.#segura = segura;
    this.#reglas = { esPublica: () => false, conexiones: true, aviso: null, ...reglas };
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
    return fila ? this.aUsuario(peticion, fila) : null;
  }

  /** Con la administración aparte, por la dirección pública la cuenta que administra es una más. */
  aUsuario(peticion: FastifyRequest, fila: Parameters<typeof aUsuario>[0]): Usuario {
    const publica = this.#reglas.esPublica(peticion);
    const usuario = aUsuario(publica ? { ...fila, es_administrador: 0 } : fila);
    return { ...usuario, conectaBases: this.#reglas.conexiones && usuario.conectaBases };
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
    this.#avisar(respuesta);
  }

  /** Sin nada de la sesión: la lee JavaScript en otra página. */
  #avisar(respuesta: FastifyReply) {
    const { aviso } = this.#reglas;
    if (!aviso) return;
    respuesta.setCookie(COOKIE_AVISO, '1', {
      path: '/',
      sameSite: 'lax',
      secure: this.#segura,
      maxAge: DURACION / 1000,
      ...aviso,
    });
  }

  #sinAviso(respuesta: FastifyReply) {
    const { aviso } = this.#reglas;
    if (aviso) respuesta.clearCookie(COOKIE_AVISO, { path: '/', ...aviso });
  }

  /** El aviso dice lo que hay: una sesión se puede cerrar desde otro equipo, o ser de antes de avisar. */
  ajustarAviso(peticion: FastifyRequest, respuesta: FastifyReply, haySesion: boolean) {
    const avisado = peticion.cookies[COOKIE_AVISO] !== undefined;
    if (haySesion && !avisado) this.#avisar(respuesta);
    if (!haySesion && avisado) this.#sinAviso(respuesta);
  }

  async cerrar(peticion: FastifyRequest, respuesta: FastifyReply) {
    const token = peticion.cookies[COOKIE];
    if (token) {
      await this.#base.deleteFrom('sesion').where('hash_token', '=', hashToken(token)).execute();
    }
    respuesta.clearCookie(COOKIE, { path: '/' });
    this.#sinAviso(respuesta);
  }

  async cerrarTodas(usuarioId: number) {
    await this.#base.deleteFrom('sesion').where('usuario_id', '=', usuarioId).execute();
  }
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
