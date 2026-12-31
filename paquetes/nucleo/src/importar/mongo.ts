import type { AvisoImportacion } from '../cambios/foto.ts';
import type { ColeccionLeida, Lectura } from '../conexion.ts';
import { tr } from '../idioma.ts';
import { ordenesDeEstructura } from '../tuberia.ts';

const esObjeto = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

/** MongoDB le pone nombre a un índice con sus campos: `correo_1`. */
const nombreDe = (llave: Record<string, unknown>) =>
  Object.entries(llave)
    .map(([campo, orden]) => `${campo}_${orden}`)
    .join('_');

/** Uno de texto no guarda sus campos en la llave, sino en los pesos. */
function comoLoGuarda(llave: Record<string, unknown>) {
  const campos = Object.entries(llave);
  if (!campos.length || !campos.every(([, orden]) => orden === 'text')) return { key: campos };
  const key: [string, unknown][] = [
    ['_fts', 'text'],
    ['_ftsx', 1],
  ];
  return { key, weights: Object.fromEntries(campos.map(([campo]) => [campo, 1])) };
}

/**
 * Las colecciones, los índices y las vistas que crea un script de mongosh. Se lee como datos y no
 * se ejecuta: lo demás del script se salta.
 */
export function leerScriptMongo(script: string): {
  lectura: Extract<Lectura, { colecciones: unknown }>;
  avisos: AvisoImportacion[];
} {
  const { ordenes, avisos: fallos } = ordenesDeEstructura(script);
  const avisos: AvisoImportacion[] = fallos;
  const colecciones = new Map<string, ColeccionLeida>();
  const vistas = new Map<string, { nombre: string; coleccion: string; pasos: unknown[] }>();
  const coleccionDe = (nombre: string) => {
    const una = colecciones.get(nombre) ?? { nombre, opciones: {}, indices: [] };
    colecciones.set(nombre, una);
    return una;
  };

  for (const { orden, linea } of ordenes) {
    const [primero, segundo, tercero] = orden.datos;
    const agregar = (llave: unknown, opciones: unknown) => {
      if (!orden.coleccion || !esObjeto(llave)) {
        avisos.push({ linea, mensaje: tr('Un índice no dice sus campos. No se importa.') });
        return;
      }
      const { key: _, ...resto } = esObjeto(opciones) ? opciones : {};
      const { indices } = coleccionDe(orden.coleccion);
      indices.push({ name: nombreDe(llave), ...resto, ...comoLoGuarda(llave) });
    };
    if (orden.orden === 'createIndex') agregar(primero, segundo);
    else if (orden.orden === 'createIndexes') {
      for (const llave of Array.isArray(primero) ? primero : []) agregar(llave, segundo);
    } else if (typeof primero !== 'string' || !primero) {
      avisos.push({ linea, mensaje: tr('Una colección no dice su nombre. No se importa.') });
    } else if (orden.orden === 'createView') {
      if (typeof segundo === 'string') {
        const pasos = Array.isArray(tercero) ? tercero : [];
        vistas.set(primero, { nombre: primero, coleccion: segundo, pasos });
      }
    } else {
      const opciones = esObjeto(segundo) ? segundo : {};
      if (typeof opciones.viewOn === 'string') {
        const pasos = Array.isArray(opciones.pipeline) ? opciones.pipeline : [];
        vistas.set(primero, { nombre: primero, coleccion: opciones.viewOn, pasos });
      } else coleccionDe(primero).opciones = opciones;
    }
  }
  if (colecciones.size > 1) {
    avisos.push({
      mensaje: tr('Un script de MongoDB no dice qué referencias hay: dibújalas en el diagrama.'),
    });
  }
  return {
    lectura: {
      base: '',
      esquema: '',
      colecciones: [...colecciones.values()],
      vistas: [...vistas.values()],
    },
    avisos,
  };
}
