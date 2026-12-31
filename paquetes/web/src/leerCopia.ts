import {
  type ContenidoDiagrama,
  type FotoBase,
  type Frase,
  fotoBase,
  leerArchivo,
  type Motor,
  tr,
  VERSION_COPIA,
} from '@esquemia/nucleo';

/** El archivo con todos los proyectos. Es el mismo con cuenta y sin ella, para pasar de una a otra. */

export interface DiagramaCopia {
  nombre: string;
  motor: Motor;
  contenido: ContenidoDiagrama;
  /** Lo que se leyó de su base, para seguir sacando solo los cambios. */
  foto?: FotoBase;
}
export interface ProyectoCopia {
  nombre: string;
  descripcion: string;
  diagramas: DiagramaCopia[];
}
export interface Copia {
  fecha: string;
  proyectos: ProyectoCopia[];
  /** Los que esta versión no puede abrir. */
  malos: string[];
}

export function conFoto(foto: unknown): Pick<DiagramaCopia, 'foto'> {
  const { data } = fotoBase.safeParse(foto);
  return data ? { foto: data } : {};
}

const MALO: Frase = 'Ese archivo no es una copia de Esquemia.';

export function leerCopia(texto: string): Copia | { error: string } {
  let datos: { esquemiaCopia?: unknown; fecha?: unknown; proyectos?: unknown; esquemia?: unknown };
  try {
    datos = JSON.parse(texto) ?? {};
  } catch {
    return { error: tr(MALO) };
  }
  if (typeof datos.esquemia === 'number') {
    return {
      error: tr('Ese archivo es de un solo diagrama. Ábrelo desde Nuevo diagrama, en un proyecto.'),
    };
  }
  if (datos.esquemiaCopia !== VERSION_COPIA || !Array.isArray(datos.proyectos))
    return { error: tr(MALO) };
  const proyectos: ProyectoCopia[] = [];
  const malos: string[] = [];
  for (const p of datos.proyectos) {
    const diagramas: DiagramaCopia[] = [];
    for (const d of Array.isArray(p?.diagramas) ? p.diagramas : []) {
      const nombre = String(d?.nombre || tr('Sin nombre')).slice(0, 100);
      const leido = leerArchivo(JSON.stringify({ ...d, nombre, esquemia: 1 }));
      // Uno dañado no impide abrir los demás.
      if ('error' in leido) malos.push(nombre);
      else diagramas.push({ ...leido, ...conFoto(d.foto) });
    }
    proyectos.push({
      nombre: String(p?.nombre || tr('Sin nombre')).slice(0, 100),
      descripcion: String(p?.descripcion ?? '').slice(0, 500),
      diagramas,
    });
  }
  return { fecha: typeof datos.fecha === 'string' ? datos.fecha : '', proyectos, malos };
}

/** Lo que ya se llama así se queda, y lo que llega dice de dónde salió. */
export const nombreLibre = (nombre: string, usados: Set<string>) =>
  usados.has(nombre) ? tr('{nombre} (de la copia)', { nombre: nombre.slice(0, 80) }) : nombre;
