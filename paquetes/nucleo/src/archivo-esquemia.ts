import { type ContenidoDiagrama, contenidoDiagrama, diagramaVacio } from './diagrama.ts';
import { tr } from './idioma.ts';
import { MOTORES, type Motor } from './motor.ts';
import { iguales, normalizar } from './operaciones.ts';
import { PLANTILLAS } from './plantillas.ts';

/** Un diagrama entero en un archivo JSON, para guardarlo o abrirlo en otra instalación. */

/** Aumenta si cambia la forma del archivo, que no es la del diagrama. */
const VERSION_ARCHIVO = 1;

/** La de un archivo con todos los proyectos. */
export const VERSION_COPIA = 1;

/** Un diagrama enorme pasa de 10 MB, escrito para que se pueda leer. */
export const MAXIMO_ARCHIVO_MB = 30;

export interface ArchivoEsquemia {
  nombre: string;
  motor: Motor;
  contenido: ContenidoDiagrama;
}

export const escribirArchivo = ({ nombre, motor, contenido }: ArchivoEsquemia): string =>
  `${JSON.stringify({ esquemia: VERSION_ARCHIVO, nombre, motor, contenido }, null, 2)}\n`;

/** MySQL y MongoDB no quedan escritos en el diagrama: se distinguen por sus campos. */
export const esDelMotor = (motor: Motor, c: ContenidoDiagrama): boolean =>
  c.motor === diagramaVacio(motor).motor &&
  c.tablas.every((t) => t.campos.every((x) => !!x.mongo === (motor === 'mongodb')));

/** Lee un archivo hecho por `escribirArchivo`. Si no se puede abrir, dice por qué. */
export function leerArchivo(texto: string): ArchivoEsquemia | { error: string } {
  let datos: Partial<Record<'esquemia' | 'nombre' | 'motor' | 'contenido', unknown>> | null;
  try {
    datos = JSON.parse(texto);
  } catch {
    datos = null;
  }
  if (typeof datos !== 'object' || typeof datos?.esquemia !== 'number') {
    return { error: tr('Ese archivo no es un diagrama de Esquemia.') };
  }
  const motor = MOTORES.find((m) => m.id === datos.motor)?.id;
  const leido = contenidoDiagrama.safeParse(datos.contenido);
  // Lo que esta versión no conoce se perdería sin avisar.
  const entero = leido.success && iguales(leido.data, datos.contenido);
  if (datos.esquemia > VERSION_ARCHIVO || !motor || !entero || !esDelMotor(motor, leido.data)) {
    return {
      error: tr(
        'No se puede abrir: el archivo está dañado, o lo hizo una versión más nueva de Esquemia.',
      ),
    };
  }
  const nombre = typeof datos.nombre === 'string' ? datos.nombre.trim() : '';
  return { nombre, motor, contenido: leido.data };
}

/** Con qué empieza un diagrama: lo que trae un archivo, una plantilla o nada. */
export function contenidoInicial(datos: {
  motor: Motor;
  plantilla: string;
  contenido?: ContenidoDiagrama | undefined;
}): ContenidoDiagrama {
  if (datos.contenido) return normalizar(datos.contenido);
  const plantilla = PLANTILLAS.find((p) => p.id === datos.plantilla && p.motor === datos.motor);
  return plantilla ? plantilla.crear() : diagramaVacio(datos.motor);
}
