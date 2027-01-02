import type { ContenidoDiagrama, Tabla } from '../diagrama.ts';
import { madresDe, todasSusMadres } from '../tipos-propios.ts';
import { opcionesDe } from './campos.ts';
import { expresionCanonica } from './expresion.ts';

type Condicion = Tabla['restricciones'][number];

/** Una condición de una tabla que se llama como otra que le llega de una madre. */
export interface CondicionRepetida {
  condicion: Condicion;
  madre: Tabla;
  /** Si dicen lo mismo. */
  igual: boolean;
}

/**
 * Para cada tabla de PostgreSQL, sus condiciones que se llaman como una que hereda. Lo que sirve para
 * todas se prepara una sola vez: puede haber mil tablas, una madre de la otra.
 */
export function condicionesRepetidas(c: ContenidoDiagrama): (t: Tabla) => CondicionRepetida[] {
  const porId = new Map(c.tablas.map((t) => [t.id, t]));
  const conNombre = new Map<string, { madre: Tabla; suya: Condicion }[]>();
  for (const madre of c.tablas) {
    for (const suya of madre.restricciones) {
      const otras = conNombre.get(suya.nombre);
      if (otras) otras.push({ madre, suya });
      else conNombre.set(suya.nombre, [{ madre, suya }]);
    }
  }
  const leidas = new Map<string, string>();
  const regla = ({ expresion }: Condicion) => {
    const canonica =
      leidas.get(expresion) ?? expresionCanonica(expresion, opcionesDe('postgresql'));
    leidas.set(expresion, canonica);
    return canonica;
  };
  return (t) => {
    if (!madresDe(t).length) return [];
    const dudosas = t.restricciones.filter(
      (r) => r.nombre && conNombre.get(r.nombre)?.some((x) => x.madre.id !== t.id),
    );
    if (!dudosas.length) return [];
    const madres = new Set(todasSusMadres(porId, t));
    return dudosas.flatMap((condicion) =>
      (conNombre.get(condicion.nombre) ?? [])
        .filter((x) => madres.has(x.madre))
        .map(({ madre, suya }) => ({ condicion, madre, igual: regla(suya) === regla(condicion) })),
    );
  };
}
