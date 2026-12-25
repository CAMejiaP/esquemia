import { z } from 'zod';

const texto = (campo: string, maximo: number) =>
  z
    .string(`Escribe ${campo}.`)
    .trim()
    .min(1, `Escribe ${campo}.`)
    .max(maximo, `Usa como máximo ${maximo} caracteres.`);

export const nombreUsuario = texto('tu nombre', 100);

/** Se guarda en minúsculas: `Ana@x.com` y `ana@x.com` son la misma cuenta. */
export const correo = z
  .string('Escribe tu correo.')
  .trim()
  .toLowerCase()
  .max(254, 'Ese correo es demasiado largo.')
  .pipe(z.email('Escribe un correo válido, como ana@ejemplo.com.'));

export const CONTRASENA_MINIMA = 10;
export const contrasenaNueva = z
  .string('Escribe una contraseña.')
  .min(CONTRASENA_MINIMA, `Usa al menos ${CONTRASENA_MINIMA} caracteres.`)
  .max(200, 'Usa como máximo 200 caracteres.');

// Al entrar no se aplica la longitud mínima: solo importa si coincide con la guardada.
const contrasenaActual = z
  .string('Escribe tu contraseña.')
  .min(1, 'Escribe tu contraseña.')
  .max(200, 'La contraseña no es correcta.');

const token = z.string('El enlace no es válido.').min(1).max(100);

export const registro = z.object({
  nombre: nombreUsuario,
  correo,
  contrasena: contrasenaNueva,
});
export const entrada = z.object({ correo, contrasena: contrasenaActual });
/** Con un directorio se entra con el correo o con el nombre de usuario. Va en el mismo campo. */
export const entradaDirectorio = z.object({
  correo: texto('tu usuario o tu correo', 254).toLowerCase(),
  contrasena: contrasenaActual,
});
export const union = z.object({
  usuario: texto('tu usuario', 254),
  contrasenaDirectorio: contrasenaActual,
  contrasena: contrasenaActual,
});
export const soloCorreo = z.object({ correo });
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
export const rol = z.object({ esAdministrador: z.boolean() });

export type Ajustes = z.infer<typeof ajustes>;

export interface Usuario {
  id: number;
  nombre: string;
  correo: string;
  esAdministrador: boolean;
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
}

export interface CuentaAdministrada extends Usuario {
  correoVerificado: boolean;
  fechaCreacion: string;
  proyectos: number;
  /** El rol viene del directorio, así que no se cambia en Esquemia. */
  administraPorGrupo: boolean;
}

export interface EstadoAdministracion {
  cuentas: CuentaAdministrada[];
  ajustes: Ajustes;
  hayServidorCorreo: boolean;
}
