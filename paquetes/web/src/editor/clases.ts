import {
  CLASES_OBJETO,
  type ClaseObjeto,
  type ContenidoDiagrama,
  cajasDe,
  type Frase,
  nombreClase,
  type Objeto,
  tr,
} from '@esquemia/nucleo';
import { Eye, type LucideIcon, SquareFunction, SquareTerminal, Zap } from 'lucide-react';

/** Cómo se ve cada clase de objeto en el editor. */
export const ICONO_OBJETO: Record<ClaseObjeto, LucideIcon> = {
  vista: Eye,
  funcion: SquareFunction,
  procedimiento: SquareTerminal,
  trigger: Zap,
};

export const VARIOS: Record<ClaseObjeto, Frase> = {
  vista: 'Vistas',
  funcion: 'Funciones',
  procedimiento: 'Procedimientos',
  trigger: 'Triggers',
};

export const PARA_QUE: Record<ClaseObjeto, Frase> = {
  vista: 'Una consulta guardada, que se lee como una tabla',
  funcion: 'Recibe datos y devuelve un resultado',
  procedimiento: 'Hace varios pasos al llamarlo',
  trigger: 'Se ejecuta solo cuando cambia una tabla',
};

/** «2 vistas», «1 función»: cuántos hay de cada clase. */
export const contarClases = (objetos: Objeto[]): string[] =>
  CLASES_OBJETO.flatMap((clase) => {
    const n = objetos.filter((o) => o.clase === clase).length;
    return n ? `${n} ${(n === 1 ? nombreClase(clase) : tr(VARIOS[clase])).toLowerCase()}` : [];
  });

/** De estos ids, los que se ven en el lienzo. */
export function enLienzo(c: ContenidoDiagrama, ids: string[]): string[] {
  const cajas = new Set(cajasDe(c).map((x) => x.id));
  return ids.filter((id) => cajas.has(id));
}
