import type { Campo, ContenidoDiagrama, Relacion, Tabla } from './diagrama.ts';
import {
  buscarTabla,
  cambiarCampo,
  esClave,
  esObligatoria,
  esUnica,
  marcarDestinoUnico,
  marcarObligatoria,
  marcarUnica,
  nombreLibre,
  normalizar,
  nuevoCampo,
  puedeRepetirse,
  relacionarCampos,
  relacionarTablas,
  type TipoRelacion,
} from './operaciones.ts';
import { guardaVarias, relacionarColecciones } from './operaciones-mongo.ts';

/** Crear y editar relaciones desde el lienzo, igual en los dos motores. */

export interface Extremo {
  tabla: string;
  campo: string;
}

const esColeccion = (t: Tabla | undefined) => !!t?.campos.some((x) => x.mongo);
const buscarRelacion = (c: ContenidoDiagrama, id: string) => c.relaciones.find((r) => r.id === id);
const buscarCampo = (c: ContenidoDiagrama, tabla: string, campo: string | undefined) =>
  buscarTabla(c, tabla)?.campos.find((x) => x.id === campo);

/**
 * Une dos tablas y crea los campos que falten. En `uno-muchos`, `otraId` recibe la clave foránea.
 * La relación nueva queda al final de la lista.
 */
export function relacionar(
  c: ContenidoDiagrama,
  tipo: TipoRelacion,
  unoId: string,
  otraId: string,
): ContenidoDiagrama {
  if (!esColeccion(buscarTabla(c, unoId))) return relacionarTablas(c, tipo, unoId, otraId);
  const guarda = { 'uno-muchos': 'una', 'uno-uno': 'unica', 'muchos-muchos': 'varias' } as const;
  return relacionarColecciones(c, guarda[tipo], otraId, unoId);
}

/**
 * Une dos campos que ya existen. Si ninguno es clave, el primero pasa a ser único: una clave
 * foránea solo puede apuntar a algo que no se repita. Devuelve `null` si ya estaban unidos.
 */
export function conectarCampos(
  c: ContenidoDiagrama,
  desde: Extremo,
  hasta: Extremo,
): ContenidoDiagrama | null {
  const directa = relacionarCampos(c, desde, hasta);
  if (directa) return directa;
  const esClaveYa = [desde, hasta].some((x) => {
    const tabla = buscarTabla(c, x.tabla);
    const campo = buscarCampo(c, x.tabla, x.campo);
    return tabla && campo && esClave(tabla, campo);
  });
  if (esClaveYa) return null;
  return relacionarCampos(cambiarCampo(c, desde.tabla, desde.campo, { unico: true }), desde, hasta);
}

/** Tablas que solo existen para unir otras dos: toda su clave primaria son claves foráneas. */
export function tablasPuente(c: ContenidoDiagrama): Set<string> {
  const porOrigen = Map.groupBy(c.relaciones, (r) => r.origen);
  return new Set(
    c.tablas.flatMap((t) => {
      const claves = t.campos.filter((x) => x.pk).map((x) => x.id);
      const enClave = (porOrigen.get(t.id) ?? []).filter((r) =>
        r.pares.every((p) => claves.includes(p.origen)),
      );
      const cubiertas = new Set(enClave.flatMap((r) => r.pares.map((p) => p.origen)));
      return enClave.length > 1 && cubiertas.size === claves.length && claves.length > 1
        ? [t.id]
        : [];
    }),
  );
}

export function tipoRelacion(
  c: ContenidoDiagrama,
  r: Relacion,
  puentes = tablasPuente(c),
): TipoRelacion {
  if (puentes.has(r.origen) || guardaVarias(c, r)) return 'muchos-muchos';
  return esUnica(c, r) ? 'uno-uno' : 'uno-muchos';
}

/** Nombres que Esquemia le pone a una clave foránea al crearla. */
const nombresAutomaticos = (destino: Tabla, clave: Campo) =>
  clave.mongo
    ? [`${destino.nombre}_id`, `${destino.nombre}_ids`]
    : [`${destino.nombre}_${clave.nombre}`];

/** Quita los campos que Esquemia creó para esta relación, si no se usan para nada más. */
function quitarCamposSueltos(c: ContenidoDiagrama, r: Relacion, ids: string[]): ContenidoDiagrama {
  const destino = buscarTabla(c, r.destino);
  if (!destino) return c;
  const sobran = new Set(
    ids.filter((id) => {
      const campo = buscarCampo(c, r.origen, id);
      const clave = destino.campos.find(
        (x) => x.id === r.pares.find((p) => p.origen === id)?.destino,
      );
      return (
        campo &&
        clave &&
        !campo.pk &&
        !campo.comentario &&
        nombresAutomaticos(destino, clave).includes(campo.nombre) &&
        !c.relaciones.some((x) =>
          x.pares.some((p) => (x.id !== r.id && p.origen === id) || p.destino === id),
        ) &&
        !buscarTabla(c, r.origen)?.indices.some((i) => i.campos.includes(id))
      );
    }),
  );
  return {
    ...c,
    tablas: c.tablas.map((t) =>
      t.id === r.origen ? { ...t, campos: t.campos.filter((x) => !sobran.has(x.id)) } : t,
    ),
  };
}

const conRelacion = (c: ContenidoDiagrama, r: Relacion): ContenidoDiagrama => ({
  ...c,
  relaciones: c.relaciones.map((x) => (x.id === r.id ? r : x)),
});

/** Elige otro campo como clave foránea, o crea uno con `null`. */
export function cambiarCampoFk(
  c: ContenidoDiagrama,
  relacionId: string,
  anteriorId: string,
  campoId: string | null,
): ContenidoDiagrama {
  const r = buscarRelacion(c, relacionId);
  const destino = r && buscarTabla(c, r.destino);
  const anterior = r && buscarCampo(c, r.origen, anteriorId);
  const clave = destino?.campos.find(
    (x) => x.id === r?.pares.find((p) => p.origen === anteriorId)?.destino,
  );
  if (!r || !destino || !anterior || !clave || campoId === anteriorId) return c;
  if (campoId && (r.pares.some((p) => p.origen === campoId) || campoId === clave.id)) return c;
  const unica = esUnica(c, r) && puedeRepetirse(c, r);

  let con = c;
  let nuevoId = campoId;
  if (!nuevoId) {
    const { mongo, tipo, parametros, valores, sinSigno } = clave;
    const nuevo = nuevoCampo({
      nombre: nombreLibre(
        nombresAutomaticos(destino, clave)[0] as string,
        buscarTabla(c, r.origen)?.campos.map((x) => x.nombre) ?? [],
      ),
      tipo,
      parametros,
      valores,
      sinSigno,
      nulo: anterior.nulo,
      ...(mongo && { mongo: { ...mongo, padre: null } }),
    });
    nuevoId = nuevo.id;
    con = {
      ...c,
      tablas: c.tablas.map((t) => (t.id === r.origen ? { ...t, campos: [...t.campos, nuevo] } : t)),
    };
  }
  const elegido = nuevoId;
  // El campo que deja de ser clave foránea tampoco tiene por qué seguir siendo único.
  if (unica) con = marcarUnica(con, r.id, false);
  con = cambiarCampo(con, r.origen, elegido, { autoincremento: false });
  const cambiada = {
    ...r,
    pares: r.pares.map((p) => (p.origen === anteriorId ? { ...p, origen: elegido } : p)),
  };
  con = quitarCamposSueltos(con, r, [anteriorId]);
  con = normalizar(conRelacion(con, cambiada));
  return unica ? marcarUnica(con, r.id, true) : con;
}

/** Elige otro campo como destino. Si se podía repetir, pasa a ser único. */
export function cambiarCampoDestino(
  c: ContenidoDiagrama,
  relacionId: string,
  anteriorId: string,
  campoId: string,
): ContenidoDiagrama {
  const r = buscarRelacion(c, relacionId);
  const destino = r && buscarTabla(c, r.destino);
  const campo = destino?.campos.find((x) => x.id === campoId);
  if (!r || !destino || !campo || r.pares.some((p) => p.origen === campoId)) return c;
  if (campo.tipo === 'object' || r.pares.some((p) => p.destino === campoId)) return c;
  const con = normalizar(
    conRelacion(c, {
      ...r,
      pares: r.pares.map((p) => (p.destino === anteriorId ? { ...p, destino: campoId } : p)),
    }),
  );
  return r.pares.length === 1 && !esClave(destino, campo) ? marcarDestinoUnico(con, r.id) : con;
}

/** Quita una relación y la vuelve a crear de otra forma, sin que pierda su id si sigue siendo una. */
function rehacer(
  c: ContenidoDiagrama,
  r: Relacion,
  tipo: TipoRelacion,
  unoId: string,
  otraId: string,
): ContenidoDiagrama {
  const limpio = quitarCamposSueltos(
    marcarUnicaSiPuede(c, r),
    r,
    r.pares.map((p) => p.origen),
  );
  const sin = normalizar({
    ...limpio,
    relaciones: limpio.relaciones.filter((x) => x.id !== r.id),
  });
  const con = relacionar(sin, tipo, unoId, otraId);
  if (con.relaciones.length !== sin.relaciones.length + 1) return con;
  const nueva = con.relaciones.at(-1) as Relacion;
  const igual = {
    ...con,
    relaciones: [
      ...sin.relaciones,
      { ...nueva, id: r.id, alBorrar: r.alBorrar, alActualizar: r.alActualizar },
    ],
  };
  return esObligatoria(c, r) ? igual : marcarObligatoria(igual, r.id, false);
}

const marcarUnicaSiPuede = (c: ContenidoDiagrama, r: Relacion) =>
  esUnica(c, r) && puedeRepetirse(c, r) ? marcarUnica(c, r.id, false) : c;

/** Una tabla intermedia es la que une a las otras dos: no tiene sentido al revés. */
export const puedeInvertirse = (c: ContenidoDiagrama, r: Relacion) =>
  r.origen !== r.destino && !tablasPuente(c).has(r.origen);

/** La otra tabla pasa a guardar la clave foránea. */
export function invertirRelacion(c: ContenidoDiagrama, relacionId: string): ContenidoDiagrama {
  const r = buscarRelacion(c, relacionId);
  const origen = r && buscarTabla(c, r.origen);
  if (!r || !origen || !puedeInvertirse(c, r)) return c;
  const [par, ...mas] = r.pares;
  const campo = !mas.length && origen.campos.find((x) => x.id === par?.origen);
  if (par && campo && esClave(origen, campo) && campo.pk) {
    // Las dos son claves primarias: basta con cambiar quién apunta a quién.
    const libre = cambiarCampo(c, r.destino, par.destino, { autoincremento: false });
    return normalizar(
      conRelacion(libre, {
        ...r,
        origen: r.destino,
        destino: r.origen,
        pares: [{ origen: par.destino, destino: par.origen }],
      }),
    );
  }
  return rehacer(c, r, tipoRelacion(c, r), r.origen, r.destino);
}

/** En MySQL, pasar a muchos a muchos crea la tabla intermedia. */
export function cambiarTipoRelacion(
  c: ContenidoDiagrama,
  relacionId: string,
  tipo: TipoRelacion,
): ContenidoDiagrama {
  const r = buscarRelacion(c, relacionId);
  const actual = r && tipoRelacion(c, r);
  if (!r || actual === tipo) return c;
  const campo = buscarCampo(c, r.origen, r.pares[0]?.origen);
  if (!campo?.mongo) {
    return tipo === 'muchos-muchos'
      ? rehacer(c, r, tipo, r.destino, r.origen)
      : marcarUnica(c, r.id, tipo === 'uno-uno');
  }
  const lista = tipo === 'muchos-muchos';
  const [enUno, enVarios] = nombresAutomaticos(buscarTabla(c, r.destino) as Tabla, campo) as [
    string,
    string,
  ];
  const [viejo, nuevo] = lista ? [enUno, enVarios] : [enVarios, enUno];
  return cambiarCampo(c, r.origen, campo.id, {
    unico: tipo === 'uno-uno',
    ...(campo.nombre === viejo && {
      nombre: nombreLibre(
        nuevo,
        buscarTabla(c, r.origen)?.campos.map((x) => x.nombre) ?? [],
        (x) => x,
      ),
    }),
    mongo: { ...campo.mongo, lista, sinRepetir: lista },
  });
}

/** Un muchos a muchos se deshace desde su tabla intermedia, y no todo campo puede ser una lista. */
export const puedeCambiarTipo = (c: ContenidoDiagrama, r: Relacion, tipo: TipoRelacion) => {
  if (tablasPuente(c).has(r.origen)) return false;
  const campo = buscarCampo(c, r.origen, r.pares[0]?.origen);
  // Dentro de una lista de objetos ya guarda varias, y eso no depende de este campo.
  if (campo?.mongo) return campo.mongo.lista || !guardaVarias(c, r) || tipo === 'muchos-muchos';
  return tipo !== 'uno-muchos' || puedeRepetirse(c, r);
};
