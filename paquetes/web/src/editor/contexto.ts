import type { Area, ClaseTipo, ContenidoDiagrama, Marca, Motor } from '@esquemia/nucleo';
import { tr } from '@esquemia/nucleo';
import { createContext, type Dispatch, type SetStateAction, useContext } from 'react';
import type { Cambio } from './documento.ts';
import type { Gente } from './gente.ts';

export interface Seleccion {
  /** Tablas, áreas y notas. */
  nodos: string[];
  relacion: string | null;
  /** Campo de la tabla seleccionada cuyos atributos están desplegados. */
  campo?: string | null;
  /** Un tipo propio de PostgreSQL. No está en el lienzo: se edita en la lista. */
  tipo?: string | null;
}

export const NADA: Seleccion = { nodos: [], relacion: null };

/** Qué le hace una propuesta a cada cosa, por clase e id. `antes` es el tipo que tenía un campo. */
export type Marcas = ReadonlyMap<string, { marca: Marca; antes?: string }>;

export interface Editor {
  /** El id del diagrama. */
  id: number;
  motor: Motor;
  /** El lienzo se recorre, pero tampoco se elige nada. */
  vistaPrevia?: boolean;
  contenido: ContenidoDiagrama;
  /** Cambiar las tablas necesita una propuesta: `aplicar` solo acepta lo que es de presentación. */
  protegido?: boolean;
  /** Quien es lector recorre y exporta el diagrama: `aplicar` no hace nada. */
  soloVer: boolean;
  /** Hay cambios que los demás todavía no ven. */
  pendiente: boolean;
  gente: Gente;
  aplicar: (cambio: Cambio, fusion?: string | null) => void;
  terminarFusion: () => void;
  seleccion: Seleccion;
  seleccionar: Dispatch<SetStateAction<Seleccion>>;
  /** Lo recién creado: su nombre recibe el foco. */
  nueva: string | null;
  crearTablaEn: (x: number, y: number) => void;
  /** Selecciona algo y lo lleva a la vista. */
  ir: (seleccion: Seleccion) => void;
  /** Selecciona algo para escribir en ello: abre el panel si es una tabla. */
  editar: (id: string) => void;
  /** Muestra lo que hace una vista, una función, un procedimiento o un trigger. */
  abrirObjeto: (id: string, linea?: number) => void;
  /** Si el panel de la izquierda está a la vista. */
  conPanel: boolean;
  /** Un tipo propio de PostgreSQL. */
  crearTipo: (clase: ClaseTipo) => void;
  /** Rodea lo elegido, o queda en un sitio libre. */
  crearArea: () => void;
  crearTablaEnArea: (area: Area) => void;
  /**
   * Une dos tablas. En los motores SQL, `hasta` recibe la clave foránea y es de uno a muchos. En MongoDB,
   * `desde` guarda el `_id` de `hasta`, que es hacia donde apunta la flecha.
   */
  relacionar: (desde: string, hasta: string) => void;
  /** MongoDB: guarda una colección dentro de otra. */
  embeber: (cual: string, en: string) => void;
  avisar: (texto: string) => void;
  /** Al revisar una propuesta. */
  marcas?: Marcas | undefined;
  /** Los cambios de una propuesta: su script todavía no se ejecuta. */
  sinAprobar?: boolean;
}

export const ContextoEditor = createContext<Editor | null>(null);

export function useEditor(): Editor {
  const editor = useContext(ContextoEditor);
  if (!editor) throw new Error('useEditor se usa dentro del editor');
  return editor;
}

const EN_SQL = {
  una: 'tabla',
  Una: 'Tabla',
  varias: 'tablas',
  Varias: 'Tablas',
  union: 'relación',
  Union: 'Relación',
  Uniones: 'Relaciones',
} as const;

/** MongoDB no tiene relaciones: un documento guarda el _id de otro, y nadie comprueba que exista. */
const EN_MONGO = {
  una: 'colección',
  Una: 'Colección',
  varias: 'colecciones',
  Varias: 'Colecciones',
  union: 'referencia',
  Union: 'Referencia',
  Uniones: 'Referencias',
} as const;

/** Cómo llama cada motor a lo que se dibuja. */
export function palabras(motor: Motor) {
  const p = motor === 'mongodb' ? EN_MONGO : EN_SQL;
  return {
    una: tr(p.una),
    Una: tr(p.Una),
    varias: tr(p.varias),
    Varias: tr(p.Varias),
    union: tr(p.union),
    Union: tr(p.Union),
    Uniones: tr(p.Uniones),
  };
}
