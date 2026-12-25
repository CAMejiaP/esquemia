import type { ClaseObjeto, Frase } from '@esquemia/nucleo';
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
