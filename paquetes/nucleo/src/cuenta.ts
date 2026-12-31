import { z } from 'zod';
import { type Frase, mensaje } from './idioma.ts';
import type { Motor } from './motor.ts';

const texto = (falta: Frase, maximo: number) =>
  z
    .string(mensaje(falta))
    .trim()
    .min(1, mensaje(falta))
    .max(maximo, mensaje('Usa como máximo {maximo} caracteres.', { maximo }));

export const nombreUsuario = texto('Escribe tu nombre.', 100);

/** Se guarda en minúsculas: `Ana@x.com` y `ana@x.com` son la misma cuenta. */
export const correo = z
  .string(mensaje('Escribe tu correo.'))
  .trim()
  .toLowerCase()
  .max(254, mensaje('Ese correo es demasiado largo.'))
  .pipe(z.email(mensaje('Escribe un correo válido, como ana@ejemplo.com.')));

export const CONTRASENA_MINIMA = 10;
export const contrasenaNueva = z
  .string(mensaje('Escribe una contraseña.'))
  .min(
    CONTRASENA_MINIMA,
    mensaje('Usa al menos {minimo} caracteres.', { minimo: CONTRASENA_MINIMA }),
  )
  .max(200, mensaje('Usa como máximo {maximo} caracteres.', { maximo: 200 }));

// Al entrar no se aplica la longitud mínima: solo importa si coincide con la guardada.
const contrasenaActual = z
  .string(mensaje('Escribe tu contraseña.'))
  .min(1, mensaje('Escribe tu contraseña.'))
  .max(200, mensaje('La contraseña no es correcta.'));

const token = z.string(mensaje('El enlace no es válido.')).min(1).max(100);

export const registro = z.object({
  nombre: nombreUsuario,
  correo,
  contrasena: contrasenaNueva,
});
export const entrada = z.object({ correo, contrasena: contrasenaActual });
/** Con un directorio se entra con el correo o con el nombre de usuario. Va en el mismo campo. */
export const entradaDirectorio = z.object({
  correo: texto('Escribe tu usuario o tu correo.', 254).toLowerCase(),
  contrasena: contrasenaActual,
});
export const union = z.object({
  usuario: texto('Escribe tu usuario.', 254),
  contrasenaDirectorio: contrasenaActual,
  contrasena: contrasenaActual,
});
export const soloCorreo = z.object({ correo });
/** Lo que da Turnstile al comprobar que hay una persona. Dura cinco minutos y sirve una vez. */
/**
 * Las páginas que comprueban que quien llena el formulario es una persona. Se abren enteras, no desde
 * otra: son las únicas que pueden cargar algo de Cloudflare.
 */
export const conPruebaRobot = (ruta: string) => /^\/(registro|recuperar)\/?$/.test(ruta);

/** El archivo de la versión sin cuenta que lee lo guardado en el navegador y lo manda a la cuenta. */
export const PUENTE = 'puente.html';
/** Lo más que se puede traer de una vez. */
export const MAXIMO_TRAER = 20 * 1024 * 1024;
/** Dónde queda, en la página, lo que mandó la versión sin cuenta. */
export const TRAIDO = 'traido';

/**
 * Las dos versiones se avisan con cookies que leen ambas, y ninguna dice de quién es nada: que aquí
 * hay una sesión, cuántos diagramas hay en este navegador, y cuáles ya se llevaron a la cuenta.
 */
export const COOKIE_AVISO = 'esquemia_cuenta';
export const COOKIE_AQUI = 'esquemia_aqui';
export const COOKIE_LLEVADOS = 'esquemia_llevados';

/** Con qué dominio poner una cookie que también vea `alla`, que es esta dirección o una de más arriba. */
export function dominioComun(aqui: string, alla: string): { domain?: string } | null {
  if (aqui === alla) return {};
  return aqui.endsWith(`.${alla}`) ? { domain: alla } : null;
}

export const pruebaRobot = z.object({
  robot: z
    .string(mensaje('Confirma que eres una persona.'))
    .min(1, mensaje('Confirma que eres una persona.'))
    .max(2048, mensaje('Confirma otra vez que eres una persona.')),
});
export const soloToken = z.object({ token });
export const restablecer = z.object({ token, contrasena: contrasenaNueva });
export const perfil = z.object({ nombre: nombreUsuario });
export const cambioContrasena = z.object({ actual: contrasenaActual, nueva: contrasenaNueva });
export const cambioCorreo = z.object({ correo, contrasena: contrasenaActual });
export const borradoCuenta = z.object({
  contrasena: contrasenaActual,
  /** Qué pasa con cada proyecto compartido: a quién se le deja, o `null` para borrarlo. */
  proyectos: z
    .array(z.object({ id: z.number().int(), pasarA: z.number().int().nullable() }))
    .default([]),
});
export const ajustes = z.object({
  registroAbierto: z.boolean(),
  verificarCorreo: z.boolean(),
});
/** Lo que puede hacer una cuenta en toda la instalación, de menos a más. */
export const NIVELES = ['usuario', 'conecta', 'administra'] as const;
export type Nivel = (typeof NIVELES)[number];
export const cambioNivel = z.object({
  nivel: z.enum(NIVELES),
  /** Al dejar de conectar bases, borra también las conexiones que creó. */
  borrarConexiones: z.boolean().default(false),
});

export type Ajustes = z.infer<typeof ajustes>;

export interface Usuario {
  id: number;
  nombre: string;
  correo: string;
  esAdministrador: boolean;
  /** Puede crear conexiones a bases reales. Quien administra siempre puede. */
  conectaBases: boolean;
  /** Falso si solo entra con la contraseña de su organización. */
  conContrasena: boolean;
  /** Verdadero si puede entrar con el usuario de su organización. */
  enDirectorio: boolean;
}

export interface EstadoSesion {
  usuario: Usuario | null;
  registroAbierto: boolean;
  hayCuentas: boolean;
  hayServidorCorreo: boolean;
  hayDirectorio: boolean;
  /** Instalación nueva, y quien pregunta la administra: falta que elija las opciones. */
  porPreparar: boolean;
  /** En cuáles se pueden probar los objetos, además de los que corren en el navegador. */
  motoresDePrueba: Motor[];
  /** El registro está abierto, pero la instalación ya tiene todas las cuentas que admite. */
  sinLugar: boolean;
  /** Si desde aquí se puede leer una base real. */
  conexiones: boolean;
  /** La clave pública de Turnstile, si hay que demostrar que se es una persona. */
  turnstile: string | null;
  /** Dónde se diseña sin cuenta, con su barra final. Lo hecho ahí se puede traer. Nula si no hay dónde. */
  sinCuenta: string | null;
  /** Nula si la instalación no publica su página de privacidad. */
  privacidad: Privacidad | null;
}

export interface Privacidad {
  /** A quién se le escribe. */
  contacto: string;
  /** Cuánto se guardan las copias de seguridad. Nulo si no se dice. */
  diasDeCopias: number | null;
  /** Cloudflare comprueba que quien se registra es una persona. */
  turnstile: boolean;
  /** Las visitas llegan por la red de Cloudflare. */
  cloudflare: boolean;
}

/** En bytes. */
export interface Espacio {
  usado: number;
  /** Nulo si no hay límite. */
  maximo: number | null;
}

export interface CuentaAdministrada extends Usuario {
  correoVerificado: boolean;
  fechaCreacion: string;
  proyectos: number;
  /** El rol viene del directorio, así que no se cambia en Esquemia. */
  administraPorGrupo: boolean;
  conectaPorGrupo: boolean;
  /** Sin ella no quedaría quien administre, así que no puede bajar de nivel. */
  unicaAdministradora: boolean;
  /** Las conexiones que creó. */
  conexiones: number;
}

export interface EstadoAdministracion {
  cuentas: CuentaAdministrada[];
  ajustes: Ajustes;
  hayServidorCorreo: boolean;
  /** Nulo si no hay tope. */
  maximoCuentas: number | null;
  sinLugar: boolean;
}
