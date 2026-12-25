import type { ContenidoDiagrama, Relacion } from './diagrama.ts';

const haceAlgo = (r: Relacion) => r.alBorrar !== 'NO ACTION' || r.alActualizar !== 'NO ACTION';

/**
 * Si borrar o cambiar una fila de `inicio` llega dos veces a una misma tabla. Después de poner un
 * NULL o de cambiar una clave, lo que sigue ya no es borrar.
 */
function llegaDosVeces(inicio: string, alBorrar: boolean, hacia: Map<string, Relacion[]>): boolean {
  const vistas = new Set([inicio]);
  const pendientes: [string, boolean][] = [[inicio, alBorrar]];
  for (const [tabla, borra] of pendientes) {
    for (const r of hacia.get(tabla) ?? []) {
      const accion = borra ? r.alBorrar : r.alActualizar;
      if (accion === 'NO ACTION') continue;
      if (vistas.has(r.origen)) return true;
      vistas.add(r.origen);
      pendientes.push([r.origen, borra && accion === 'CASCADE']);
    }
  }
  return false;
}

/**
 * Relaciones que SQL Server rechaza con su error 1785: por dos caminos, o en círculo, un cambio
 * llegaría dos veces a la misma tabla. Se comprueban en el orden en que las crea el script.
 */
export function cascadasQueChocan(contenido: ContenidoDiagrama): Relacion[] {
  const hacia = new Map<string, Relacion[]>();
  const agregar = (r: Relacion) => hacia.set(r.destino, [...(hacia.get(r.destino) ?? []), r]);
  const activas = contenido.relaciones.filter(haceAlgo);
  const choca = (inicio: string) =>
    llegaDosVeces(inicio, true, hacia) || llegaDosVeces(inicio, false, hacia);

  // Casi siempre no hay ninguna, y así se sabe con una sola pasada.
  for (const r of activas) agregar(r);
  if (![...hacia.keys()].some(choca)) return [];

  hacia.clear();
  const padres = new Map<string, Set<string>>();
  return activas.filter((r) => {
    const antes = hacia.get(r.destino) ?? [];
    agregar(r);
    // Solo cambia lo que empieza en esta tabla o llega a ella.
    const inicios = new Set([r.destino]);
    for (const tabla of inicios) for (const p of padres.get(tabla) ?? []) inicios.add(p);
    if ([...inicios].some(choca)) {
      hacia.set(r.destino, antes);
      return true;
    }
    padres.set(r.origen, (padres.get(r.origen) ?? new Set()).add(r.destino));
    return false;
  });
}

/** Le quita sus acciones a las relaciones que chocan. */
export function sinCascadasQueChocan(contenido: ContenidoDiagrama): ContenidoDiagrama {
  const chocan = new Set(cascadasQueChocan(contenido).map((r) => r.id));
  if (!chocan.size) return contenido;
  return {
    ...contenido,
    relaciones: contenido.relaciones.map((r) =>
      chocan.has(r.id) ? { ...r, alBorrar: 'NO ACTION', alActualizar: 'NO ACTION' } : r,
    ),
  };
}
