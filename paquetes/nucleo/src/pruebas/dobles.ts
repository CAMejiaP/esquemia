import type { ContenidoDiagrama, TipoPropio } from '../diagrama.ts';
import { nombreLibre, normalizar } from '../operaciones.ts';
import { nombrePostgres, parametrosDeOtro } from '../postgres.ts';
import { nombreConParametros, nombresDeTipos } from '../tipos-propios.ts';

/**
 * Un tipo que Esquemia no crea, como los de PostGIS, no está en una base de prueba: ahí hace de él
 * un texto con otro nombre.
 */
export interface Dobles {
  poner(c: ContenidoDiagrama): ContenidoDiagrama;
  /** Un texto escrito con los dobles, con los nombres de verdad. */
  quitar(texto: string): string;
  /** Los tipos que no están. */
  nombres: string[];
}

export function doblesDe(...diagramas: ContenidoDiagrama[]): Dobles {
  const otros = diagramas.flatMap((c) => c.tipos ?? []).filter((t) => t.clase === 'otro');
  if (!otros.length) return { poner: (c) => c, quitar: (x) => x, nombres: [] };
  const usados = diagramas.flatMap(nombresDeTipos);
  const nombres = new Map<string, string>();
  const dobles = new Map<string, TipoPropio>();
  for (const t of otros) {
    const real = nombreConParametros(t);
    const doble = nombres.get(real) ?? nombreLibre('esquemia_doble', usados);
    if (!nombres.has(real)) usados.push(doble);
    nombres.set(real, doble);
    dobles.set(t.id, {
      ...t,
      clase: 'regla',
      nombre: doble,
      comentario: '',
      tipo: 'text',
      parametros: '',
      regla: '',
    });
  }
  const reales = new Map(
    otros.map((t) => [
      nombres.get(nombreConParametros(t)) ?? '',
      `${nombrePostgres(t.nombre)}${parametrosDeOtro({ ...t, tipo: 'otro' })}`,
    ]),
  );
  return {
    // Todos están desde el principio, en los dos lados: así ninguno parece un cambio.
    poner: (c) =>
      normalizar({
        ...c,
        tipos: [...dobles.values(), ...(c.tipos ?? []).filter((t) => t.clase !== 'otro')],
        tablas: c.tablas.map((t) => ({
          ...t,
          campos: t.campos.map((x) =>
            dobles.has(x.postgres?.propio ?? '') ? { ...x, porDefecto: null } : x,
          ),
        })),
      }),
    quitar: (texto) =>
      texto.replace(/\besquemia_doble(_\d+)?\b/g, (doble) => reales.get(doble) ?? doble),
    nombres: [...nombres.keys()],
  };
}
