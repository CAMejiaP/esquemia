import type { ContenidoDiagrama, Indice, Relacion, Tabla } from './diagrama.ts';
import { paresOrdenados } from './mysql.ts';
import { nombreLibre } from './operaciones.ts';
import { indicePostgres } from './tipos-postgres.ts';

/** Lo que comparten los scripts de SQLite, SQL Server y Oracle. */

export type Nombrar = (nombre: string) => string;

export const listaDe = (nombrar: Nombrar, nombres: string[]) =>
  `(${nombres.map(nombrar).join(', ')})`;

/**
 * Un nombre con saltos de línea puede dejar un `GO` o una barra solos, y ahí algunos programas
 * cortan el script y ejecutan lo que siga. El revisor los marca; aquí quedan en una línea.
 */
export const enUnRenglon = (nombre: string) => nombre.replace(/[\r\n\0]+/g, ' ');

const nombresDe = (t: Tabla, ids: string[]) =>
  ids.map((id) => t.campos.find((c) => c.id === id)?.nombre ?? '');

/** Los campos de una clave foránea y a qué apuntan, o nulo si la otra tabla no está. */
export function foraneaSql(
  contenido: ContenidoDiagrama,
  r: Relacion,
  nombrar: Nombrar,
  nombrarTabla = nombrar,
) {
  const origen = contenido.tablas.find((t) => t.id === r.origen);
  const destino = contenido.tablas.find((t) => t.id === r.destino);
  if (!origen || !destino) return null;
  const pares = paresOrdenados(r, destino);
  const propios = pares.map((p) => p.origen);
  const ajenos = pares.map((p) => p.destino);
  const lista = (t: Tabla, ids: string[]) => listaDe(nombrar, nombresDe(t, ids));
  return {
    origen,
    destino,
    sql: `FOREIGN KEY ${lista(origen, propios)} REFERENCES ${nombrarTabla(destino.nombre)} ${lista(destino, ajenos)}`,
  };
}

export interface OpcionesIndices {
  nombrar: Nombrar;
  /** Si hay que decir también en qué esquema está. */
  nombrarTabla?: Nombrar;
  /** Largo máximo de un nombre, si el motor tiene uno. */
  maximo?: number;
  medir?(nombre: string): number;
  /** Índices que ya van de otra forma en la tabla. */
  omitir?: Indice[];
  /** Condición con la que un índice único deja repetir las filas sin valor. */
  sinNulos?(campos: string[]): string;
  /** Cómo escribe el motor una condición. */
  condicion?(expresion: string): string;
}

/**
 * Recorta un nombre generado, y le deja sitio al número que evita repetirlo. Sin espacios al final, que
 * MySQL no admite.
 */
export function nombreGenerado(
  base: string,
  usados: string[],
  maximo = Number.MAX_SAFE_INTEGER,
  medir = (nombre: string) => nombre.length,
  clave?: (nombre: string) => string,
): string {
  const letras = [...base];
  while (medir(letras.join('')) > maximo - 5) letras.pop();
  return nombreLibre(letras.join('').trimEnd(), usados, clave);
}

/**
 * Los índices de una tabla, y uno por cada clave foránea que no esté cubierta: estos motores no las
 * indexan por su cuenta, y sin índice borrar en la otra tabla es lento.
 */
export function indicesSql(
  contenido: ContenidoDiagrama,
  t: Tabla,
  usados: string[],
  {
    nombrar,
    nombrarTabla = nombrar,
    maximo,
    medir,
    omitir,
    sinNulos,
    condicion = (x) => x,
  }: OpcionesIndices,
): string[] {
  const crear = (nombre: string, campos: string[], unico: boolean, donde: string) =>
    `CREATE ${unico ? 'UNIQUE ' : ''}INDEX ${nombrar(nombre)} ON ${nombrarTabla(t.nombre)} ${listaDe(nombrar, nombresDe(t, campos))}${donde && ` WHERE ${condicion(donde)}`};`;
  const generar = (prefijo: string, campos: string[]) => {
    const nombre = nombreGenerado(
      [prefijo, t.nombre, ...nombresDe(t, campos)].join('_'),
      usados,
      maximo,
      medir,
    );
    usados.push(nombre);
    return nombre;
  };
  const cubiertos = [t.campos.filter((c) => c.pk).map((c) => c.id)];
  const lineas: string[] = [];
  for (const c of t.campos.filter((c) => c.unico)) {
    cubiertos.push([c.id]);
    const donde = sinNulos?.([c.id]);
    if (donde) lineas.push(crear(generar('uq', [c.id]), [c.id], true, donde));
  }
  for (const i of t.indices) {
    const donde = indicePostgres(i).donde.trim();
    if (!donde) cubiertos.push(i.campos);
    if (omitir?.includes(i)) continue;
    lineas.push(
      crear(i.nombre, i.campos, i.unico, donde || ((i.unico && sinNulos?.(i.campos)) ?? '') || ''),
    );
  }
  for (const r of contenido.relaciones.filter((r) => r.origen === t.id)) {
    const ids = [...new Set(r.pares.map((p) => p.origen))];
    const cubierto = cubiertos.some((campos) => {
      const primeros = campos.slice(0, ids.length);
      return ids.every((id) => primeros.includes(id));
    });
    if (cubierto) continue;
    lineas.push(crear(generar('ix', ids), ids, false, ''));
    cubiertos.push(ids);
  }
  return lineas;
}
