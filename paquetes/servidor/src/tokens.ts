import { tr } from '@esquemia/nucleo';
import type { Base, UsoToken } from './base.ts';
import { ErrorApi } from './errores.ts';
import { crearToken, dentroDe, hashToken } from './seguridad.ts';

/** Crea un enlace de un solo uso y anula los anteriores del mismo tipo. */
export async function emitirToken(
  base: Base,
  usuarioId: number,
  uso: UsoToken,
  duracion: number,
  correoNuevo: string | null = null,
): Promise<string> {
  const token = crearToken();
  await base.transaction().execute(async (tx) => {
    await tx
      .deleteFrom('token_correo')
      .where('usuario_id', '=', usuarioId)
      .where('uso', '=', uso)
      .execute();
    await tx
      .insertInto('token_correo')
      .values({
        usuario_id: usuarioId,
        uso,
        correo_nuevo: correoNuevo,
        hash_token: hashToken(token),
        fecha_expiracion: dentroDe(duracion),
      })
      .execute();
  });
  return token;
}

/** Borra el token al leerlo: así no puede usarse dos veces, ni a la vez. */
export async function consumirToken(base: Base, token: string, usos: UsoToken[]) {
  const fila = await base
    .deleteFrom('token_correo')
    .where('hash_token', '=', hashToken(token))
    .where('uso', 'in', usos)
    .returning(['usuario_id', 'uso', 'correo_nuevo', 'fecha_expiracion'])
    .executeTakeFirst();
  if (!fila || fila.fecha_expiracion <= new Date().toISOString()) {
    throw new ErrorApi(400, tr('El enlace ya se usó o venció. Pide uno nuevo.'));
  }
  return fila;
}
