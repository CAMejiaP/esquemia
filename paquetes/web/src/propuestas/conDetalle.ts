import { buscarTabla, type conMarcas, type Diferencia, type Propuesta } from '@esquemia/nucleo';
import type { Marcas } from '../editor/contexto.ts';
import { textoTipo } from '../editor/NodoTabla.tsx';

/** Lo que el lienzo no enseña por sí solo: el tipo que tenía un campo, y las tablas con otros cambios. */
export function conDetalle(
  marcas: ReturnType<typeof conMarcas>['marcas'],
  cambios: Diferencia[],
  antes: Propuesta['antes'],
  despues: Propuesta['despues'],
): Marcas {
  const todas = new Map<string, { marca: 'nueva' | 'cambia' | 'quita'; antes?: string }>(
    [...marcas].map(([id, marca]) => [id, { marca }]),
  );
  for (const d of cambios) {
    if (d.clase === 'indice' || d.clase === 'condicion') {
      const suya = `tabla:${d.tabla}`;
      if (!todas.has(suya)) todas.set(suya, { marca: 'cambia' });
    }
    if (d.clase !== 'campo' || d.estado !== 'distinta') continue;
    const tipo = (c: Propuesta['antes']) => {
      const campo = buscarTabla(c, d.tabla)?.campos.find((x) => `campo:${x.id}` === d.id);
      return campo && textoTipo(campo);
    };
    const viejo = tipo(antes);
    if (viejo && viejo !== tipo(despues)) todas.set(d.id, { marca: 'cambia', antes: viejo });
  }
  return todas;
}
