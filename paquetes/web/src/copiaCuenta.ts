import { iguales, tr } from '@esquemia/nucleo';
import { pedir } from './api.ts';
import { type Copia, leerCopia, nombreLibre } from './leerCopia.ts';

/** Todos los proyectos propios, en un archivo. */
export async function bajarCopia(): Promise<Blob> {
  const copia = await pedir<object>('GET', '/cuenta/copia');
  return new Blob([JSON.stringify(copia)], { type: 'application/json' });
}

/**
 * Agrega a la cuenta lo de la copia, sin tocar lo que ya hay. Lo que está idéntico no se repite. Va de a
 * un proyecto: si algo falla quedan los que ya entraron, y al repetirla solo se agregan los que faltan.
 */
export async function subirCopia({ proyectos }: Copia): Promise<number> {
  const mia = leerCopia(JSON.stringify(await pedir<object>('GET', '/cuenta/copia')));
  if ('error' in mia) throw new Error(mia.error);
  const faltan = proyectos.filter((p) => !mia.proyectos.some((a) => iguales(a, p)));
  const nombres = new Set(mia.proyectos.map((p) => p.nombre));
  let subidos = 0;
  for (const { nombre, descripcion, diagramas } of faltan) {
    let proyecto: number | null = null;
    try {
      const { id } = await pedir<{ id: number }>('POST', '/proyectos', {
        nombre: nombreLibre(nombre, nombres),
        descripcion,
      });
      proyecto = id;
      for (const { foto, ...datos } of diagramas) {
        const nuevo = await pedir<{ id: number }>('POST', `/proyectos/${id}/diagramas`, datos);
        if (foto) await pedir('PUT', `/diagramas/${nuevo.id}/foto`, foto);
      }
    } catch (e) {
      // Un proyecto a medias parecería completo.
      if (proyecto !== null) await pedir('DELETE', `/proyectos/${proyecto}`).catch(() => {});
      const { message } = e as Error;
      throw new Error(
        tr('Se agregaron {n} de {total} proyectos. «{nombre}» no se pudo: {motivo}', {
          n: subidos,
          total: faltan.length,
          nombre,
          motivo: message,
        }),
      );
    }
    subidos += 1;
  }
  return subidos;
}
