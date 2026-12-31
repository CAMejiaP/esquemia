import {
  type DatosCorreo,
  type DatosDirectorio,
  type datosCorreo,
  type datosDirectorio,
  type EstadoServicio,
  type EstadoServicios,
  type PruebaDirectorio,
  tr,
} from '@esquemia/nucleo';
import {
  FilterParser,
  InvalidCredentialsError,
  InvalidDNSyntaxError,
  NoSuchObjectError,
} from 'ldapts';
import type { z } from 'zod';
import { leerAjustes } from './ajustes.ts';
import type { Base } from './base.ts';
import { type ConfigSmtp, crearEnvio, type Enviar, type Envio, type Mensaje } from './correo.ts';
import { type ConfigLdap, crearDirectorio, type Directorio } from './directorio.ts';
import { ErrorApi } from './errores.ts';
import type { Llavero } from './llavero.ts';
import { direccionPermitida } from './permitidos.ts';

type Cual = 'directorio' | 'correo';
/** En la tabla `ajuste`. */
const CLAVES = { directorio: 'servicio_directorio', correo: 'servicio_correo' };
const PREPARAR = 'preparar';

/**
 * La contraseña queda atada a su servidor. Si alguien cambia los datos para enviarla a otro lado,
 * ya no se puede descifrar.
 */
const atadura = {
  directorio: (d: Omit<DatosDirectorio, 'clave'>) =>
    JSON.stringify(['directorio', d.url.toLowerCase(), d.usuario, d.ca]),
  correo: (d: Omit<DatosCorreo, 'clave'>) =>
    JSON.stringify(['correo', d.servidor.toLowerCase(), d.puerto, d.usuario]),
};

interface Opciones {
  base: Base;
  llavero: Llavero;
  /** Lo que está en `.env`, que manda sobre lo guardado. */
  directorio?: Directorio | null;
  enviar?: Enviar | null;
  urlPublica?: string | null;
  /** Las pruebas ponen los suyos. */
  crear?: {
    directorio: (config: ConfigLdap) => Directorio;
    envio: (config: ConfigSmtp) => Envio;
  };
}

/** El directorio y el correo que se están usando. Al guardar otros, se usan desde ese momento. */
export class Servicios {
  readonly #o: Opciones;
  readonly #crear: NonNullable<Opciones['crear']>;
  #directorio: Directorio | null = null;
  #enviar: Enviar | null = null;
  #direccion: string | null = null;

  constructor(opciones: Opciones) {
    this.#o = opciones;
    this.#crear = opciones.crear ?? { directorio: crearDirectorio, envio: crearEnvio };
  }

  /** `null` cuando la instalación no usa Active Directory ni OpenLDAP. */
  get directorio(): Directorio | null {
    return this.#o.directorio ?? this.#directorio;
  }

  /** `null` cuando la instalación no tiene servidor de correo. */
  get enviar(): Enviar | null {
    return this.#o.enviar ?? this.#enviar;
  }

  /** Con la que empiezan los enlaces de los correos. */
  get direccion(): string | null {
    return this.#o.urlPublica ?? this.#direccion;
  }

  /** Si las cuentas nuevas tienen que confirmar su correo. Se pregunta fuera de una transacción. */
  async seVerifica(): Promise<boolean> {
    return this.enviar !== null && (await leerAjustes(this.#o.base)).verificarCorreo;
  }

  /** Devuelve los que están guardados pero no se pueden usar, por falta de la contraseña. */
  async cargar(): Promise<Cual[]> {
    const perdidos: Cual[] = [];
    const directorio = await this.#leer('directorio');
    const clave = directorio && this.#abrir('directorio', directorio);
    this.#directorio =
      directorio && clave ? this.#crear.directorio(aLdap(directorio, clave)) : null;
    if (directorio && !clave) perdidos.push('directorio');

    const correo = await this.#leer('correo');
    const claveCorreo = correo && this.#abrir('correo', correo);
    const sirve = correo && (!correo.usuario || claveCorreo);
    this.#enviar = sirve ? this.#crear.envio(aSmtp(correo, claveCorreo ?? '')) : null;
    this.#direccion = correo?.direccion ?? null;
    if (correo && !sirve) perdidos.push('correo');
    return perdidos;
  }

  async estado(): Promise<EstadoServicios> {
    const de = async <C extends Cual>(cual: C, fijo: unknown) => {
      if (fijo) return { origen: 'entorno' as const, datos: null, conClave: false };
      const guardado = await this.#leer(cual);
      if (!guardado) return { origen: null, datos: null, conClave: false };
      const { clave: _, ...datos } = guardado;
      return {
        origen: 'guardado' as const,
        datos,
        conClave: this.#abrir(cual, guardado) !== null,
      };
    };
    return {
      directorio: (await de('directorio', this.#o.directorio)) as EstadoServicio<DatosDirectorio>,
      correo: (await de('correo', this.#o.enviar)) as EstadoServicio<DatosCorreo>,
      urlPublica: this.#o.urlPublica ?? null,
    };
  }

  /** Se conecta con estos datos y busca a alguien. */
  async probarDirectorio(
    datos: DatosDirectorio,
    nombre: string,
  ): Promise<PruebaDirectorio['persona']> {
    this.#exigirLibre('directorio');
    const completos = await this.#conClave('directorio', datos);
    if (completos.filtro) {
      try {
        FilterParser.parseString(completos.filtro);
      } catch {
        throw new ErrorApi(
          400,
          tr('No es un filtro válido, como (memberOf=CN=Equipo,DC=ejemplo,DC=com).'),
          'filtro',
        );
      }
    }
    const { hostname, port, protocol } = new URL(completos.url);
    await alcanzable(hostname, Number(port) || (protocol === 'ldaps:' ? 636 : 389), 'url');
    try {
      // Sin nadie a quien buscar, igual comprueba la cuenta y dónde se busca.
      const persona = await this.#crear
        .directorio(aLdap(completos, completos.clave))
        .buscar(nombre || 'esquemia');
      if (!persona) return null;
      const { nombre: suNombre, correo, administra, conecta } = persona;
      return { nombre: suNombre, correo, administra, conecta };
    } catch (error) {
      const { campo, mensaje } = motivoDirectorio(error as Error);
      throw new ErrorApi(422, mensaje, campo);
    }
  }

  /** Sin mensaje solo se conecta, sin enviar nada. */
  async probarCorreo(datos: DatosCorreo, mensaje?: Mensaje) {
    this.#exigirLibre('correo');
    const completos = await this.#conClave('correo', datos);
    await alcanzable(completos.servidor, completos.puerto, 'servidor');
    try {
      const envio = this.#crear.envio(aSmtp(completos, completos.clave));
      await (mensaje ? envio(mensaje) : envio.comprobar());
    } catch (error) {
      const { campo, mensaje: texto } = motivoCorreo(error as Error);
      throw new ErrorApi(422, texto, campo);
    }
  }

  async guardarDirectorio(datos: DatosDirectorio) {
    await this.probarDirectorio(datos, '');
    await this.#guardar('directorio', await this.#conClave('directorio', datos));
  }

  async guardarCorreo(datos: DatosCorreo) {
    await this.probarCorreo(datos);
    await this.#guardar('correo', await this.#conClave('correo', datos));
  }

  async quitar(cual: Cual) {
    this.#exigirLibre(cual);
    await this.#o.base.deleteFrom('ajuste').where('clave', '=', CLAVES[cual]).execute();
    await this.cargar();
  }

  #exigirLibre(cual: Cual) {
    if (this.#o[cual === 'correo' ? 'enviar' : 'directorio']) {
      throw new ErrorApi(
        409,
        tr('Está configurado en el archivo .env del servidor. Cámbialo allá.'),
      );
    }
  }

  /** Lo guardado, con la contraseña todavía cifrada. */
  async #leer<C extends Cual>(cual: C): Promise<Datos[C] | null> {
    const fila = await this.#o.base
      .selectFrom('ajuste')
      .select('valor')
      .where('clave', '=', CLAVES[cual])
      .executeTakeFirst();
    return fila ? JSON.parse(fila.valor) : null;
  }

  #abrir<C extends Cual>(cual: C, datos: Datos[C]): string | null {
    const atar = atadura[cual] as (d: Datos[C]) => string;
    return datos.clave ? this.#o.llavero.descifrar(datos.clave, atar(datos)) : null;
  }

  /** Sin escribir la contraseña vale la guardada, si es para el mismo servidor. */
  async #conClave<C extends Cual>(cual: C, datos: Datos[C]): Promise<Datos[C]> {
    if (cual === 'correo' && !datos.usuario) return { ...datos, clave: '' };
    if (datos.clave) return datos;
    const guardado = await this.#leer(cual);
    const clave = guardado && this.#abrir(cual, { ...datos, clave: guardado.clave });
    if (clave) return { ...datos, clave };
    throw new ErrorApi(
      400,
      guardado?.clave
        ? tr('Escribe otra vez la contraseña: la guardada solo sirve con los datos anteriores.')
        : tr('Falta este dato.'),
      'clave',
    );
  }

  async #guardar<C extends Cual>(cual: C, datos: Datos[C]) {
    const atar = atadura[cual] as (d: Datos[C]) => string;
    const clave = datos.clave && this.#o.llavero.cifrar(datos.clave, atar(datos));
    const valor = JSON.stringify({ ...datos, clave });
    await this.#o.base
      .insertInto('ajuste')
      .values({ clave: CLAVES[cual], valor })
      .onConflict((c) => c.column('clave').doUpdateSet({ valor }))
      .execute();
    await this.cargar();
  }
}

interface Datos {
  directorio: z.infer<typeof datosDirectorio>;
  correo: z.infer<typeof datosCorreo>;
}

const aLdap = (d: DatosDirectorio, clave: string): ConfigLdap => ({
  url: d.url,
  tipo: d.tipo,
  base: d.base,
  usuario: d.usuario,
  clave,
  grupoAdmin: d.grupoAdmin || null,
  grupoConexiones: d.grupoConexiones || null,
  filtro: d.filtro || null,
  ca: d.ca || null,
  // Sin cifrar solo se puede desde `.env`, que es para pruebas.
  sinCifrar: false,
});

const aSmtp = (d: DatosCorreo, clave: string): ConfigSmtp => ({
  servidor: d.servidor,
  puerto: d.puerto,
  usuario: d.usuario,
  clave,
  remitente: d.remitente,
});

/** Las direcciones que nunca se alcanzan son las mismas que para leer una base. */
async function alcanzable(servidor: string, puerto: number, campo: string) {
  try {
    await direccionPermitida(servidor.replace(/^\[|\]$/g, ''), puerto, []);
  } catch (error) {
    if (error instanceof ErrorApi) throw new ErrorApi(error.estado, error.message, campo);
    throw error;
  }
}

type Fallo = Error & { code?: unknown };

export function motivoDirectorio(error: Fallo): { campo: string; mensaje: string } {
  if (error instanceof InvalidCredentialsError) {
    return { campo: 'clave', mensaje: tr('La cuenta o su contraseña no son correctas.') };
  }
  if (error instanceof NoSuchObjectError || error instanceof InvalidDNSyntaxError) {
    return { campo: 'base', mensaje: tr('Eso no existe en el directorio.') };
  }
  if (error.code === 'ERR_TLS_CERT_ALTNAME_INVALID') {
    return {
      campo: 'url',
      mensaje: tr('El certificado es de otro nombre. Escribe el nombre del servidor, no su IP.'),
    };
  }
  if (/certificate/i.test(error.message)) {
    return {
      campo: 'ca',
      mensaje: tr('El certificado del servidor no es de confianza. Pega aquí el de tu autoridad.'),
    };
  }
  return {
    campo: 'url',
    mensaje: tr('No se pudo conectar: {mensaje}', { mensaje: error.message }),
  };
}

function motivoCorreo(error: Fallo): { campo: string; mensaje: string } {
  if (error.code === 'EAUTH') {
    return { campo: 'clave', mensaje: tr('La cuenta o su contraseña no son correctas.') };
  }
  if (error.code === 'EENVELOPE') {
    return {
      campo: 'remitente',
      mensaje: tr('El servidor no lo aceptó: {mensaje}', { mensaje: error.message }),
    };
  }
  return {
    campo: 'servidor',
    mensaje: tr('No se pudo conectar: {mensaje}', { mensaje: error.message }),
  };
}

/** Una instalación nueva se prepara una vez, después de crear la primera cuenta. */
export const empezarAPreparar = (base: Base) =>
  base
    .insertInto('ajuste')
    .values([
      { clave: PREPARAR, valor: 'si' },
      // Quien la prepara decide si abre el registro.
      { clave: 'registroAbierto', valor: 'no' },
    ])
    .onConflict((c) => c.doNothing())
    .execute();

export const porPreparar = async (base: Base) =>
  (await base
    .selectFrom('ajuste')
    .select('clave')
    .where('clave', '=', PREPARAR)
    .executeTakeFirst()) !== undefined;

export const terminarDePreparar = (base: Base) =>
  base.deleteFrom('ajuste').where('clave', '=', PREPARAR).execute();
