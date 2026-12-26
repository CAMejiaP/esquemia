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
  /** Otros programas pueden entrar por MCP, con una clave. */
  mcp: z.boolean(),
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
  /** En cuáles se pueden probar los objetos, además de los que corren en el navegador. */
  motoresDePrueba: Motor[];
  /** Se pueden crear claves para entrar por MCP. */
  hayMcp: boolean;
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
}
