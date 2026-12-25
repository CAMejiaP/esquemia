import { Graph, layout } from '@dagrejs/dagre';
import {
  type Caja,
  type ContenidoDiagrama,
  cajasDe,
  contiene,
  envolver,
  nombresEn,
  vistasDe,
} from '@esquemia/nucleo';

const SEPARACION = 60;
/** Espacio dentro de un área, con más arriba para su nombre. */
const MARGEN = 30;
const MARGEN_NOMBRE = 60;

interface Bloque {
  cajas: Map<string, Caja>;
  ancho: number;
  alto: number;
}

/** Acomoda bloques en filas, para que el conjunto quede más ancho que alto. */
function enFilas(bloques: Bloque[]): Bloque {
  const total = bloques.reduce((n, b) => n + (b.ancho + SEPARACION) * (b.alto + SEPARACION), 0);
  const limite = Math.max(Math.sqrt(total * 1.8), ...bloques.map((b) => b.ancho));
  const cajas = new Map<string, Caja>();
  let [x, y, fila, ancho] = [0, 0, 0, 0];
  for (const b of [...bloques].sort((a, b) => b.alto - a.alto)) {
    if (x > 0 && x + b.ancho > limite) {
      x = 0;
      y += fila + SEPARACION;
      fila = 0;
    }
    for (const [id, c] of b.cajas) cajas.set(id, { ...c, x: c.x + x, y: c.y + y });
    ancho = Math.max(ancho, x + b.ancho);
    x += b.ancho + SEPARACION;
    fila = Math.max(fila, b.alto);
  }
  return { cajas, ancho, alto: y + fila };
}

/** Coloca elementos relacionados de izquierda a derecha, y los sueltos en filas. */
function acomodar(elementos: Map<string, Bloque>, lineas: [string, string][]): Bloque {
  const vecinos = new Map([...elementos.keys()].map((id) => [id, new Set<string>()]));
  for (const [a, b] of lineas) {
    vecinos.get(a)?.add(b);
    vecinos.get(b)?.add(a);
  }
  const vistos = new Set<string>();
  const bloques: Bloque[] = [];
  for (const inicio of elementos.keys()) {
    if (vistos.has(inicio)) continue;
    vistos.add(inicio);
    const grupo = [inicio];
    for (const id of grupo) {
      for (const v of vecinos.get(id) ?? []) {
        if (!vistos.has(v)) {
          vistos.add(v);
          grupo.push(v);
        }
      }
    }
    const grafo = new Graph({ multigraph: true });
    grafo.setGraph({ rankdir: 'LR', nodesep: SEPARACION, ranksep: 110 });
    for (const id of grupo) {
      const b = elementos.get(id);
      if (b) grafo.setNode(id, { width: b.ancho, height: b.alto });
    }
    lineas.forEach(([a, b], i) => {
      if (a !== b && grupo.includes(a)) grafo.setEdge(a, b, {}, String(i));
    });
    layout(grafo);
    const cajas = new Map<string, Caja>();
    for (const id of grupo) {
      const b = elementos.get(id);
      const n = grafo.node(id);
      if (!b || n?.x === undefined || n.y === undefined) continue;
      const [x, y] = [n.x - b.ancho / 2, n.y - b.alto / 2];
      for (const [hijo, c] of b.cajas) cajas.set(hijo, { ...c, x: c.x + x, y: c.y + y });
    }
    const todo = envolver([...cajas.values()]);
    for (const [id, c] of cajas) cajas.set(id, { ...c, x: c.x - todo.x, y: c.y - todo.y });
    bloques.push({ cajas, ancho: todo.ancho, alto: todo.alto });
  }
  return enFilas(bloques);
}

/**
 * Ordena el diagrama sin encimar nada. Lo que está dentro de un área se ordena ahí, y el área se
 * ajusta a su contenido.
 */
export function ordenar(c: ContenidoDiagrama): ContenidoDiagrama {
  const areas = c.areas ?? [];
  const cajas = new Map<string, Caja>([...cajasDe(c).map((x) => [x.id, x] as const)]);
  if (!cajas.size) return c;
  const grupoDe = new Map(
    [...cajas].map(([id, caja]) => [id, areas.find((a) => contiene(a, caja))?.id ?? id]),
  );
  // De la tabla a la que se apunta hacia la que lleva la clave foránea.
  const lineas = c.relaciones.map((r): [string, string] => [r.destino, r.origen]);
  // Una vista queda después de la tabla de la que parte.
  for (const o of vistasDe(c)) {
    const usa = o.armado ? null : nombresEn(o.sql);
    const origen =
      o.armado?.tabla ??
      o.coleccion ??
      c.tablas.find((t) => usa?.has(t.nombre.toLowerCase()) && cajas.has(t.id))?.id;
    if (origen && cajas.has(origen)) lineas.push([origen, o.id]);
  }
  const suelto = ({ ancho, alto }: Caja, id: string): Bloque => ({
    cajas: new Map([[id, { x: 0, y: 0, ancho, alto }]]),
    ancho,
    alto,
  });

  const elementos = new Map<string, Bloque>();
  for (const area of areas) {
    const dentro = new Map(
      [...cajas]
        .filter(([id]) => grupoDe.get(id) === area.id)
        .map(([id, x]) => [id, suelto(x, id)]),
    );
    if (!dentro.size) {
      elementos.set(area.id, suelto(area, area.id));
      continue;
    }
    const b = acomodar(
      dentro,
      lineas.filter(([x, y]) => dentro.has(x) && dentro.has(y)),
    );
    const ancho = b.ancho + MARGEN * 2;
    const alto = b.alto + MARGEN + MARGEN_NOMBRE;
    const nuevas = new Map([[area.id, { x: 0, y: 0, ancho, alto }]]);
    for (const [id, x] of b.cajas) {
      nuevas.set(id, { ...x, x: x.x + MARGEN, y: x.y + MARGEN_NOMBRE });
    }
    elementos.set(area.id, { cajas: nuevas, ancho, alto });
  }
  for (const [id, caja] of cajas) {
    if (grupoDe.get(id) === id) elementos.set(id, suelto(caja, id));
  }

  const final = acomodar(
    elementos,
    lineas.map(([a, b]) => [grupoDe.get(a) ?? a, grupoDe.get(b) ?? b]),
  );
  const poner = <T extends { id: string }>(x: T): T => {
    const caja = final.cajas.get(x.id);
    return caja ? { ...x, x: Math.round(caja.x), y: Math.round(caja.y) } : x;
  };
  return {
    ...c,
    tablas: c.tablas.map(poner),
    ...(c.notas && { notas: c.notas.map(poner) }),
    ...(c.objetos && { objetos: c.objetos.map(poner) }),
    ...(c.areas && {
      areas: c.areas.map((a) => {
        const caja = final.cajas.get(a.id);
        return caja ? { ...poner(a), ancho: caja.ancho, alto: caja.alto } : a;
      }),
    }),
  };
}

/** Acomoda las tablas y las vistas recién importadas a la derecha de lo que ya había, sin moverlo. */
export function colocarNuevas(c: ContenidoDiagrama, nuevas: string[]): ContenidoDiagrama {
  const ids = new Set(nuevas);
  const antes = [...cajasDe(c).filter((x) => !ids.has(x.id)), ...(c.areas ?? [])];
  const ordenadas = ordenar({
    tablas: c.tablas.filter((t) => ids.has(t.id)),
    relaciones: c.relaciones.filter((r) => ids.has(r.origen) && ids.has(r.destino)),
    ...(c.objetos && { objetos: c.objetos.filter((o) => ids.has(o.id)) }),
  });
  const caja = antes.length ? envolver(antes) : null;
  const [x, y] = caja
    ? [Math.round(caja.x + caja.ancho) + SEPARACION * 2, Math.round(caja.y)]
    : [0, 0];
  const lugares = new Map(
    [...ordenadas.tablas, ...(ordenadas.objetos ?? [])].map((t) => [
      t.id,
      { x: t.x + x, y: t.y + y },
    ]),
  );
  const poner = <T extends { id: string }>(t: T): T => ({ ...t, ...lugares.get(t.id) });
  return {
    ...c,
    tablas: c.tablas.map(poner),
    ...(c.objetos && { objetos: c.objetos.map(poner) }),
  };
}
