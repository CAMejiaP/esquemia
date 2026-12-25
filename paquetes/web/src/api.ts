import { idiomaActual, tr } from '@esquemia/nucleo';

/** Versión de prueba: funciona entera en el navegador, sin servidor ni cuentas. */
export const EN_DEMO = import.meta.env.MODE === 'demo';

export class ErrorPeticion extends Error {
  readonly estado: number;
  readonly campo: string | undefined;

  constructor(estado: number, mensaje: string, campo?: string) {
    super(mensaje);
    this.estado = estado;
    this.campo = campo;
  }
}

export type Metodo = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export async function pedir<T = void>(
  metodo: Metodo,
  ruta: string,
  datos?: unknown,
  señal?: AbortSignal,
): Promise<T> {
  if (EN_DEMO) {
    const { responder } = await import('./demo/api.ts');
    return (await responder(metodo, ruta, datos)) as T;
  }
  let respuesta: Response;
  try {
    respuesta = await fetch(`/api${ruta}`, {
      method: metodo,
      headers: {
        'accept-language': idiomaActual(),
        ...(datos !== undefined && { 'content-type': 'application/json' }),
      },
      ...(datos !== undefined && { body: JSON.stringify(datos) }),
      ...(señal && { signal: señal }),
    });
  } catch {
    throw new ErrorPeticion(0, tr('No hay conexión con el servidor. Vuelve a intentarlo.'));
  }
  const texto = await respuesta.text();
  let cuerpo: unknown;
  try {
    cuerpo = texto ? JSON.parse(texto) : undefined;
  } catch {
    throw new ErrorPeticion(
      respuesta.status,
      tr('El servidor no respondió bien. Vuelve a intentarlo.'),
    );
  }
  if (!respuesta.ok) {
    const { error, campo } = (cuerpo ?? {}) as { error?: string; campo?: string };
    throw new ErrorPeticion(
      respuesta.status,
      error ?? tr('Algo falló. Vuelve a intentarlo.'),
      campo,
    );
  }
  return cuerpo as T;
}
