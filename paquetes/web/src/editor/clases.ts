import {
  CLASES_OBJETO,
  type ClaseObjeto,
  type ContenidoDiagrama,
  cajasDe,
  type Diferencia,
  type Frase,
  type Motor,
  nombreClase,
  type Objeto,
  tr,
} from '@esquemia/nucleo';
import { Eye, type LucideIcon, SquareFunction, SquareTerminal, Zap } from 'lucide-react';
import { palabras } from './contexto.ts';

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

const CLASES: Record<Diferencia['clase'], Frase> = {
  tabla: 'tabla',
  campo: 'campo',
  indice: 'índice',
  condicion: 'condición',
  relacion: 'relación',
  objeto: 'vista',
  tipo: 'tipo',
};

export const claseDe = (motor: Motor, d: Diferencia) =>
  d.clase === 'tabla'
    ? palabras(motor).una
    : d.clase === 'relacion'
      ? palabras(motor).union
      : d.objeto
        ? nombreClase(d.objeto).toLowerCase()
        : tr(CLASES[d.clase]);

/** El texto de una vista o de una función no cabe en una línea. */
export const esCorto = (c: Diferencia['cambios'][number]) => !/\n|.{120}/.test(c.base + c.diagrama);
