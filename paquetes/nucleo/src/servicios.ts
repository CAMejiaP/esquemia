import { z } from 'zod';
import { correo } from './cuenta.ts';
import { mensaje } from './idioma.ts';

/** El directorio y el correo, que se configuran al empezar o en Administración. */

const FALTA = mensaje('Falta este dato.');
const opcional = (maximo: number) =>
  z
    .string()
    .trim()
    .max(maximo, mensaje('Usa como máximo {maximo} caracteres.', { maximo }))
    .default('');
const obligatorio = (maximo: number) =>
  z
    .string(FALTA)
    .trim()
    .min(1, FALTA)
    .max(maximo, mensaje('Usa como máximo {maximo} caracteres.', { maximo }));
/** Vacía conserva la que ya está guardada. No se recorta: un espacio puede ser parte de ella. */
const clave = z
  .string()
  .max(500, mensaje('Usa como máximo {maximo} caracteres.', { maximo: 500 }))
  .default('');

/** Solo el servidor y su puerto: ni ruta ni credenciales. */
function esDireccion(texto: string, protocolos: string[]) {
  if (!URL.canParse(texto)) return false;
  const u = new URL(texto);
  return (
    protocolos.includes(u.protocol) &&
    u.hostname !== '' &&
    !(u.username || u.password || u.search || u.hash) &&
    /^\/?$/.test(u.pathname)
  );
}

export const TIPOS_DIRECTORIO = ['ad', 'openldap'] as const;
export type TipoDirectorio = (typeof TIPOS_DIRECTORIO)[number];

export const datosDirectorio = z.object({
  tipo: z.enum(TIPOS_DIRECTORIO),
  url: obligatorio(300).refine(
    (x) => esDireccion(x, ['ldaps:', 'ldap:']),
    mensaje('Escribe una dirección como ldaps://dc.ejemplo.com.'),
  ),
  base: obligatorio(500),
  usuario: obligatorio(500),
  clave,
  grupoAdmin: opcional(500),
  grupoConexiones: opcional(500),
  filtro: opcional(2000),
  ca: opcional(50_000).refine(
    (x) => !x || x.includes('-----BEGIN CERTIFICATE-----'),
    mensaje('Pega el certificado completo, desde -----BEGIN CERTIFICATE-----.'),
  ),
});
export type DatosDirectorio = z.infer<typeof datosDirectorio>;

export const datosCorreo = z.object({
  servidor: obligatorio(253).regex(
    /^[\w-]+(\.[\w-]+)*\.?$|^[\da-f:]+$/i,
    mensaje('Escribe solo el nombre del servidor, como smtp.ejemplo.com.'),
  ),
  puerto: z.coerce
    .number(mensaje('Escribe un puerto, como 587.'))
    .int(mensaje('Escribe un puerto, como 587.'))
    .min(1, mensaje('Escribe un puerto, como 587.'))
    .max(65535, mensaje('Escribe un puerto, como 587.')),
  usuario: opcional(300),
  clave,
  remitente: correo,
  /** La que llevan los enlaces de los correos. */
  direccion: obligatorio(300)
    .refine(
      (x) => esDireccion(x, ['https:', 'http:']),
      mensaje('Escribe una dirección como https://esquemia.ejemplo.com.'),
    )
    .transform((x) => new URL(x).origin),
});
export type DatosCorreo = z.infer<typeof datosCorreo>;

/** La contraseña de quien administra. No se pide mientras se prepara una instalación nueva. */
const confirmacion = { contrasena: z.string().max(200).default('') };
export const guardarDirectorio = datosDirectorio.extend(confirmacion);
export const guardarCorreo = datosCorreo.extend({ ...confirmacion, verificarCorreo: z.boolean() });
export const quitarServicio = z.object(confirmacion);
export const probarDirectorio = datosDirectorio.extend({ persona: opcional(254) });

export interface EstadoServicio<T> {
  /** `entorno` si está en `.env`: manda sobre lo guardado y no se cambia desde aquí. */
  origen: 'entorno' | 'guardado' | null;
  /** Lo guardado, sin la contraseña. */
  datos: Omit<T, 'clave'> | null;
  /** Hay una contraseña guardada y se puede usar. */
  conClave: boolean;
}

export interface EstadoServicios {
  directorio: EstadoServicio<DatosDirectorio>;
  correo: EstadoServicio<DatosCorreo>;
  /** La de `URL_PUBLICA`, si está: los enlaces usan esa. */
  urlPublica: string | null;
}

/** A quién encontró la prueba, o `null` si se conectó pero no había una sola persona así. */
export interface PruebaDirectorio {
  persona: { nombre: string; correo: string | null; administra: boolean; conecta: boolean } | null;
}
