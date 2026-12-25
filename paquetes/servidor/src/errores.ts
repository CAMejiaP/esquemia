import { tr } from '@esquemia/nucleo';
import type { z } from 'zod';

/** Error que se le muestra tal cual a la persona. */
export class ErrorApi extends Error {
  readonly estado: number;
  readonly campo: string | undefined;

  constructor(estado: number, mensaje: string, campo?: string) {
    super(mensaje);
    this.estado = estado;
    this.campo = campo;
  }
}

export const noEncontrado = () => new ErrorApi(404, tr('No encontrado.'));

export function leer<T extends z.ZodType>(esquema: T, cuerpo: unknown): z.infer<T> {
  const resultado = esquema.safeParse(cuerpo ?? {});
  if (resultado.success) return resultado.data;
  const problema = resultado.error.issues[0];
  throw new ErrorApi(400, problema?.message ?? tr('Datos no válidos.'), problema?.path.join('.'));
}
