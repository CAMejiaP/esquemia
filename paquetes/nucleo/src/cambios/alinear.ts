import type { Campo, ContenidoDiagrama, Tabla } from '../diagrama.ts';
import type { Motor } from '../motor.ts';
import { guardadoOracle } from '../oracle.ts';
import { opcionesDe } from './campos.ts';
import { expresionCanonica } from './expresion.ts';
import type { FotoBase, Reales } from './foto.ts';

/**
 * Lo que se lee de una base llega con ids nuevos. Para comparar hace falta que cada tabla y cada
 * campo tenga el mismo que en el diagrama: se buscan por su nombre, primero en lo que se leyó la
 * vez anterior, porque ahí se sabe cómo se llamaban antes de cambiarles el nombre en el diagrama.
 */

const claveDe = (motor: Motor) => (nombre: string) =>
  motor === 'oracle'
    ? guardadoOracle(nombre)
    : motor === 'postgresql' || motor === 'mongodb'
      ? nombre
      : nombre.toLowerCase();

/** Los campos con su ruta, que en MongoDB incluye los objetos donde están. */
function rutas(t: Tabla, clave: (nombre: string) => string): Map<string, Campo> {
  const porId = new Map(t.campos.map((c) => [c.id, c]));
  const ruta = (c: Campo): string => {
    const padre = c.mongo?.padre ? porId.get(c.mongo.padre) : undefined;
    return `${padre ? `${ruta(padre)}\0` : ''}${clave(c.nombre)}`;
  };
  return new Map(t.campos.map((c) => [ruta(c), c]));
}

/** Cambia los ids de una foto según `ids`. Los que no están ahí se quedan. */
export function cambiarIds(foto: FotoBase, ids: Map<string, string>): FotoBase {
  const de = (id: string) => ids.get(id) ?? id;
  const { contenido, reales } = foto;
  const llave = (k: string) => {
    const [, prefijo = '', id = '', resto = ''] = /^((?:\w+:)?)([^#]*)(#\d+)?$/.exec(k) ?? [];
    return `${prefijo}${de(id)}${resto}`;
  };
  const conLlaves = <T>(x: Record<string, T>): Record<string, T> =>
    Object.fromEntries(Object.entries(x).map(([k, v]) => [llave(k), v]));
  const nuevos: Reales = {
    nombres: conLlaves(reales.nombres),
    restricciones: reales.restricciones.map(llave),
    tipos: conLlaves(reales.tipos),
    colaciones: conLlaves(reales.colaciones),
    detalles: conLlaves(reales.detalles),
    calculados: reales.calculados.map(de),
    seriales: reales.seriales.map(de),
    ocupados: reales.ocupados,
    otros: conLlaves(reales.otros),
    opciones: conLlaves(reales.opciones),
  };
  return {
    ...foto,
    reales: nuevos,
    contenido: {
      ...contenido,
      tablas: contenido.tablas.map((t) => ({
        ...t,
        id: de(t.id),
        campos: t.campos.map((c) => ({
          ...c,
          id: de(c.id),
          ...(c.mongo && { mongo: { ...c.mongo, padre: c.mongo.padre && de(c.mongo.padre) } }),
        })),
        indices: t.indices.map((i) => ({
          ...i,
          id: de(i.id),
          campos: i.campos.map(de),
          ...(i.mongo && {
            mongo: { ...i.mongo, descendentes: i.mongo.descendentes.map(de) },
          }),
        })),
        restricciones: t.restricciones.map((r) => ({ ...r, id: de(r.id) })),
      })),
      relaciones: contenido.relaciones.map((r) => ({
        ...r,
        id: de(r.id),
        origen: de(r.origen),
        destino: de(r.destino),
        pares: r.pares.map((p) => ({ origen: de(p.origen), destino: de(p.destino) })),
      })),
    },
  };
}

/** Cuántos campos de una tabla están en la otra, de 0 a 1. */
function parecido(a: Map<string, Campo>, b: Map<string, Campo>): number {
  const comunes = [...a.keys()].filter((k) => b.has(k)).length;
  return comunes / Math.max(a.size, b.size, 1);
}

export function alinear(
  foto: FotoBase,
  diagrama: ContenidoDiagrama,
  anterior: ContenidoDiagrama | null,
  motor: Motor,
): FotoBase {
  const clave = claveDe(motor);
  const ids = new Map<string, string>();
  const usados = new Set<string>();
  const usar = (nuevo: string, viejo: string | undefined) => {
    if (!viejo || usados.has(viejo) || ids.has(nuevo)) return false;
    ids.set(nuevo, viejo);
    usados.add(viejo);
    return true;
  };
  const porNombre = (c: ContenidoDiagrama | null) =>
    new Map((c?.tablas ?? []).map((t) => [clave(t.nombre), t]));
  const [deAntes, deAhora] = [porNombre(anterior), porNombre(diagrama)];
  const enDiagrama = new Map(diagrama.tablas.map((t) => [t.id, t]));
  const enAntes = new Map((anterior?.tablas ?? []).map((t) => [t.id, t]));

  // Las tablas que solo pueden ser una van primero, para que ninguna otra tome su lugar.
  const candidatas = foto.contenido.tablas.map((t) => {
    const suyos = rutas(t, clave);
    const nombre = clave(t.nombre);
    const [antes, ahora] = [deAntes.get(nombre), deAhora.get(nombre)];
    // Si aquella tabla ya no está en el diagrama y hay otra con su nombre, es esa.
    const cuales = antes && ahora && !enDiagrama.has(antes.id) ? [ahora] : [antes, ahora];
    const opciones = cuales
      .filter((x) => x !== undefined)
      .map((x, i) => {
        // Si el diagrama le cambió algo, la base puede tener ya ese cambio o todavía no.
        const actual = enDiagrama.get(x.id);
        const cerca = Math.max(
          parecido(suyos, rutas(x, clave)),
          actual && actual !== x ? parecido(suyos, rutas(actual, clave)) : 0,
        );
        return { id: x.id, cerca: cerca - i / 1000 };
      });
    const otra = opciones.some((o) => o.id !== opciones[0]?.id);
    return { t, suyos, opciones: opciones.sort((a, b) => b.cerca - a.cerca), otra };
  });
  candidatas.sort((a, b) => Number(a.otra) - Number(b.otra));
  for (const { t, opciones } of candidatas) opciones.some((o) => usar(t.id, o.id));

  for (const { t, suyos } of candidatas) {
    const id = ids.get(t.id);
    if (!id) continue;
    const antes = enAntes.get(id);
    const ahora = enDiagrama.get(id);
    const viejos = antes ? rutas(antes, clave) : new Map<string, Campo>();
    const actuales = ahora ? rutas(ahora, clave) : new Map<string, Campo>();
    const siguen = new Set(ahora?.campos.map((c) => c.id));
    for (const [ruta, c] of viejos) {
      if (!siguen.has(c.id) && actuales.has(ruta)) viejos.delete(ruta);
    }
    // Si ya tiene los mismos campos que el diagrama, los cambios de nombre ya se aplicaron.
    const aplicado = parecido(suyos, actuales) > parecido(suyos, viejos);
    const orden = aplicado ? [actuales, viejos] : [viejos, actuales];
    for (const lista of orden) {
      for (const [ruta, c] of suyos) usar(c.id, lista.get(ruta)?.id);
    }
    const de = (x: string) => ids.get(x) ?? x;
    const condicion = (x: string) => expresionCanonica(x, opcionesDe(motor));
    const suyas = new Set(
      [...(ahora?.indices ?? []), ...(ahora?.restricciones ?? [])].map((x) => x.id),
    );
    // Primero lo de antes que sigue en el diagrama, después lo del diagrama y al final lo demás.
    const vigentes = antes && {
      indices: antes.indices.filter((x) => suyas.has(x.id)),
      restricciones: antes.restricciones.filter((x) => suyas.has(x.id)),
    };
    for (const otra of [vigentes, ahora, antes]) {
      if (!otra) continue;
      for (const igual of [true, false]) {
        for (const i of t.indices) {
          const campos = i.campos.map(de).join();
          const suyo = otra.indices.find((x) =>
            igual
              ? clave(x.nombre) === clave(i.nombre)
              : x.campos.join() === campos && x.unico === i.unico && !usados.has(x.id),
          );
          usar(i.id, suyo?.id);
        }
        for (const r of t.restricciones) {
          const suya = otra.restricciones.find((x) =>
            igual
              ? r.nombre && clave(x.nombre) === clave(r.nombre)
              : condicion(x.expresion) === condicion(r.expresion) && !usados.has(x.id),
          );
          usar(r.id, suya?.id);
        }
      }
    }
  }
  const de = (x: string) => ids.get(x) ?? x;
  const paresDe = (r: ContenidoDiagrama['relaciones'][number]) =>
    r.pares
      .map((p) => `${de(p.origen)}>${de(p.destino)}`)
      .sort()
      .join();
  const suyas = new Set(diagrama.relaciones.map((r) => r.id));
  const vigentes = anterior && {
    relaciones: anterior.relaciones.filter((r) => suyas.has(r.id)),
  };
  for (const otro of [vigentes, diagrama, anterior]) {
    const porPares = new Map(
      (otro?.relaciones ?? []).map((r) => [
        r.pares
          .map((p) => `${p.origen}>${p.destino}`)
          .sort()
          .join(),
        r.id,
      ]),
    );
    for (const r of foto.contenido.relaciones) usar(r.id, porPares.get(paresDe(r)));
  }
  return cambiarIds(foto, ids);
}

/** Dice que algo de la base y algo del diagrama son lo mismo con otro nombre. */
export const emparejar = (
  foto: FotoBase,
  pares: { enBase: string; enDiagrama: string }[],
): FotoBase => cambiarIds(foto, new Map(pares.map((p) => [p.enBase, p.enDiagrama])));
