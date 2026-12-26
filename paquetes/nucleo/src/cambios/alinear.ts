import type { Campo, ContenidoDiagrama, Tabla } from '../diagrama.ts';
import type { Motor } from '../motor.ts';
import { guardadoOracle } from '../oracle.ts';
import { opcionesDe } from './campos.ts';
import { expresionCanonica } from './expresion.ts';
import type { FotoBase, Reales } from './foto.ts';
import { mismoObjeto } from './huella.ts';
import { comoEnElDiagrama } from './tipos-propios.ts';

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
        ...(t.postgres && { postgres: { hereda: t.postgres.hereda.map(de) } }),
        campos: t.campos.map((c) => ({
          ...c,
          id: de(c.id),
          ...(c.postgres && {
            postgres: {
              ...c.postgres,
              ...(c.postgres.propio !== undefined && { propio: de(c.postgres.propio) }),
              ...(c.postgres.heredado !== undefined && { heredado: de(c.postgres.heredado) }),
            },
          }),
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
      ...(contenido.tipos && {
        tipos: contenido.tipos.map((t) => ({
          ...t,
          id: de(t.id),
          campos: t.campos.map((p) => ({
            ...p,
            id: de(p.id),
            ...(p.propio !== undefined && { propio: de(p.propio) }),
          })),
        })),
      }),
      ...(contenido.objetos && {
        objetos: contenido.objetos.map((o) => ({
          ...o,
          id: de(o.id),
          ...(o.coleccion && { coleccion: de(o.coleccion) }),
        })),
      }),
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
  const tiposEn = (c: ContenidoDiagrama | null) => c?.tipos ?? [];
  const siguenTipos = new Set(tiposEn(diagrama).map((t) => t.id));
  for (const t of tiposEn(foto.contenido)) {
    const iguales = [
      ...tiposEn(anterior).filter((x) => siguenTipos.has(x.id)),
      ...tiposEn(diagrama),
      ...tiposEn(anterior),
    ].filter(
      (x) =>
        x.clase === t.clase &&
        x.nombre === t.nombre &&
        // De uno que Esquemia no crea puede haber varios: `geometry(Point)` y `geometry(Polygon)`.
        (t.clase !== 'otro' || x.parametros === t.parametros),
    );
    for (const x of iguales) usar(t.id, x.id);
    const suyo = ids.get(t.id);
    for (const p of t.campos) {
      for (const x of [...tiposEn(anterior), ...tiposEn(diagrama)]) {
        if (x.id === suyo) usar(p.id, x.campos.find((y) => y.nombre === p.nombre)?.id);
      }
    }
  }
  const conSusIds = cambiarIds(foto, ids);
  const conIds =
    motor === 'postgresql' ? comoEnElDiagrama(conSusIds, diagrama, anterior) : conSusIds;
  const deObjetos = new Map<string, string>();
  const enUso = new Set((diagrama.objetos ?? []).map((o) => o.id));
  const vigentesDe = anterior && {
    ...anterior,
    objetos: anterior.objetos?.filter((o) => enUso.has(o.id)),
  };
  // Puede haber varios con el mismo nombre: primero los que son iguales, después los demás.
  for (const otro of [vigentesDe, diagrama, anterior]) {
    for (const igual of [true, false]) {
      for (const o of conIds.contenido.objetos ?? []) {
        if (deObjetos.has(o.id)) continue;
        const suyo = otro?.objetos?.find(
          (x) =>
            x.clase === o.clase &&
            clave(x.nombre) === clave(o.nombre) &&
            !usados.has(x.id) &&
            (!igual || mismoObjeto(motor, [conIds.contenido, o], [otro as ContenidoDiagrama, x])),
        );
        if (!suyo) continue;
        deObjetos.set(o.id, suyo.id);
        usados.add(suyo.id);
      }
    }
  }
  return deObjetos.size ? cambiarIds(conIds, deObjetos) : conIds;
}

/**
 * Dice que una tabla o un campo de la base es el mismo que otro del diagrama, con otro nombre. Lo que
 * una tabla tiene dentro se empareja con lo que la otra tenga igual.
 */
export function emparejar(
  motor: Motor,
  foto: FotoBase,
  diagrama: ContenidoDiagrama,
  { enBase, enDiagrama }: { enBase: string; enDiagrama: string },
): FotoBase {
  const ids = new Map([[enBase, enDiagrama]]);
  const buscarTabla = (c: ContenidoDiagrama, id: string) => c.tablas.find((t) => t.id === id);
  const [suya, propia] = [buscarTabla(foto.contenido, enBase), buscarTabla(diagrama, enDiagrama)];
  if (!suya || !propia) {
    // Con un objeto de MongoDB va lo que tiene dentro.
    const dentro = (c: ContenidoDiagrama, padre: string) =>
      c.tablas.flatMap((t) => t.campos).filter((x) => x.mongo?.padre === padre);
    for (const [uno, otro] of ids) {
      const suyos = dentro(diagrama, otro);
      for (const x of dentro(foto.contenido, uno)) {
        const igual = suyos.find((y) => y.nombre === x.nombre);
        if (igual) ids.set(x.id, igual.id);
      }
    }
    return cambiarIds(foto, ids);
  }
  const nombrada = { ...propia, nombre: suya.nombre };
  const { contenido } = alinear(
    { ...foto, contenido: { tablas: [suya], relaciones: [] } },
    { tablas: [nombrada], relaciones: [] },
    null,
    motor,
  );
  // `alinear` no cambia el orden: lo que quedó en cada lugar dice qué era.
  const [nueva] = contenido.tablas;
  for (const parte of ['campos', 'indices', 'restricciones'] as const) {
    suya[parte].forEach((x, i) => {
      const id = nueva?.[parte][i]?.id;
      if (id) ids.set(x.id, id);
    });
  }
  const junta = cambiarIds(foto, ids);
  const paresDe = (r: ContenidoDiagrama['relaciones'][number]) =>
    r.pares
      .map((p) => `${p.origen}>${p.destino}`)
      .sort()
      .join();
  const hay = new Set(junta.contenido.relaciones.map((r) => r.id));
  const relaciones = new Map<string, string>();
  for (const r of junta.contenido.relaciones) {
    const otra = diagrama.relaciones.find((x) => !hay.has(x.id) && paresDe(x) === paresDe(r));
    if (!otra) continue;
    relaciones.set(r.id, otra.id);
    hay.add(otra.id);
  }
  return cambiarIds(junta, relaciones);
}
