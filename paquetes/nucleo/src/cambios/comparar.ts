import type { Campo, ContenidoDiagrama, Objeto, Tabla } from '../diagrama.ts';
import { sinCondicionesDeTipo } from '../importar/sql.ts';
import { reglasCampo } from '../mongo.ts';
import type { Motor } from '../motor.ts';
import { opcionesColeccion } from '../operaciones-mongo.ts';
import { guardadoOracle } from '../oracle.ts';
import { madresDe, todasSusMadres } from '../tipos-propios.ts';
import {
  clavesDe,
  comentarioCanonico,
  defectoCanonico,
  defectoDe,
  guardaComentarios,
  opcionesDe,
  tipoCanonico,
} from './campos.ts';
import { expresionCanonica } from './expresion.ts';
import { type FotoBase, nombresReales } from './foto.ts';
import { mismoObjeto } from './huella.ts';
import { type Pieza, piezasDe, piezasReales } from './piezas.ts';
import { type CambioTipos, cambioDeMadres, compararTipos } from './tipos-propios.ts';

/** Qué cambia entre lo que tiene una base y lo que dice el diagrama. */

export interface CambioCampo {
  antes: Campo;
  despues: Campo;
  nombre: boolean;
  tipo: boolean;
  nulo: boolean;
  defecto: boolean;
  autoincremento: boolean;
  comentario: boolean;
}

export interface CambioTabla {
  antes: Tabla;
  despues: Tabla;
  nombre: boolean;
  comentario: boolean;
  /** En MongoDB, si admite otros campos y qué pasa con lo que no cumple. */
  opciones: boolean;
  /** PostgreSQL: las tablas de las que deja de heredar, y de las que empieza a hacerlo. */
  madres: { quitar: string[]; poner: string[] };
  agregados: Campo[];
  quitados: Campo[];
  campos: CambioCampo[];
  quitar: Pieza[];
  poner: Pieza[];
  /** Los que solo cambian de nombre. */
  renombrar: { pieza: Pieza; real: string; nombre: string }[];
  /** Las que no cambian: cómo están en la base y en el diagrama. */
  iguales: { vieja: Pieza; nueva: Pieza }[];
}

/** Las vistas, funciones, procedimientos y triggers. */
export interface CambioObjetos {
  nuevos: Objeto[];
  /** Los que solo están en la base. */
  sobran: Objeto[];
  cambian: { antes: Objeto; despues: Objeto }[];
  iguales: { antes: Objeto; despues: Objeto }[];
  /** Están en la base, pero no se pudo leer cómo están hechos: no se tocan. */
  ilegibles: Objeto[];
}

export interface Comparacion {
  motor: Motor;
  foto: FotoBase;
  despues: ContenidoDiagrama;
  nuevas: Tabla[];
  borradas: Tabla[];
  cambiadas: CambioTabla[];
  /** Todas las que están en los dos lados, cambien o no. */
  comunes: CambioTabla[];
  objetos: CambioObjetos;
  tipos: CambioTipos;
}

/** Si dos nombres son el mismo para el motor. */
export function mismoNombre(motor: Motor, a: string, b: string): boolean {
  return motor === 'oracle' ? guardadoOracle(a) === guardadoOracle(b) : a === b;
}

/**
 * Un MySQL viejo le puso la fecha actual, o una en ceros a la segunda, sin que el diagrama la pidiera, y
 * no se le puede quitar.
 */
const fechaSola = (antes: Campo, despues: Campo) =>
  despues.tipo === 'TIMESTAMP' &&
  !despues.nulo &&
  !despues.porDefecto?.trim() &&
  /^(CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP|0000-00-00 00:00:00(\.0+)?)$/i.test(
    antes.porDefecto ?? '',
  );

function compararCampo(
  motor: Motor,
  antes: Campo,
  despues: Campo,
  [vieja, nueva]: [Tabla, Tabla],
  fechasSolas: boolean | undefined,
): CambioCampo | null {
  const comentario =
    guardaComentarios(motor) &&
    comentarioCanonico(motor, antes.comentario) !== comentarioCanonico(motor, despues.comentario);
  const nombre = !mismoNombre(motor, antes.nombre, despues.nombre);
  const cambio: CambioCampo =
    motor === 'mongodb'
      ? {
          antes,
          despues,
          nombre: nombre || antes.mongo?.padre !== despues.mongo?.padre,
          tipo: reglasCampo(vieja, antes) !== reglasCampo(nueva, despues),
          nulo: antes.nulo !== despues.nulo,
          // MongoDB no los guarda: van solo en el diagrama.
          defecto: false,
          autoincremento: false,
          comentario,
        }
      : {
          antes,
          despues,
          nombre,
          tipo: tipoCanonico(motor, antes) !== tipoCanonico(motor, despues),
          nulo: antes.nulo !== despues.nulo,
          // Al cambiar el tipo, el mismo valor se puede escribir de otra forma.
          defecto:
            !(fechasSolas && fechaSola(antes, despues)) &&
            (defectoCanonico(motor, antes) !== defectoCanonico(motor, despues) ||
              (tipoCanonico(motor, antes) !== tipoCanonico(motor, despues) &&
                defectoDe(motor, antes) !== defectoDe(motor, despues))),
          autoincremento: antes.autoincremento !== despues.autoincremento,
          comentario,
        };
  const { tipo, nulo, defecto, autoincremento } = cambio;
  return cambio.nombre || tipo || nulo || defecto || autoincremento || comentario ? cambio : null;
}

/** Los índices de la base, según qué son y sus campos. Uno puede tener varios nombres. */
type IndicesLeidos = Map<string, { llave: string; real: string }[]>;

function indicesLeidos({ contenido, reales }: FotoBase): IndicesLeidos {
  const camposDe = new Map(
    contenido.relaciones.map((r) => [r.id, r.pares.map((p) => p.origen).join()]),
  );
  const leidos: IndicesLeidos = new Map();
  for (const [cual, real] of Object.entries(reales.nombres)) {
    const [llave = '', prefijo, id = ''] = /^(uq|ix):([^#]+)/.exec(cual) ?? [];
    if (!prefijo) continue;
    const campos = prefijo === 'uq' ? id : camposDe.get(id);
    if (campos === undefined) continue;
    const clave = `${prefijo === 'uq' ? 'unico' : 'indice'} ${campos}`;
    leidos.set(clave, [...(leidos.get(clave) ?? []), { llave, real }]);
  }
  return leidos;
}

/** Empareja las partes de una tabla: primero por su llave, y luego por lo que hacen. */
function compararPiezas(
  motor: Motor,
  antes: Pieza[],
  despues: Pieza[],
  faltan: Pieza[],
  foto: FotoBase,
  leidos: IndicesLeidos,
): Pick<CambioTabla, 'quitar' | 'poner' | 'renombrar' | 'iguales'> {
  const quitar = new Set(antes);
  const poner = new Set(despues);
  const renombrar: CambioTabla['renombrar'] = [];
  const iguales: CambioTabla['iguales'] = [];
  const nombreReal = (p: Pieza) => foto.reales.nombres[p.llave] ?? p.nombre;
  const igualar = (vieja: Pieza, nueva: Pieza) => {
    const real = nombreReal(vieja);
    // Los índices cambian de nombre sin volver a crearse, salvo en MongoDB. Una condición tampoco.
    const repetido = nombresReales(foto.reales, vieja.llave)
      .slice(1)
      .some((x) => mismoNombre(motor, x, nueva.nombre));
    const otro = nueva.nombre && real && !repetido && !mismoNombre(motor, real, nueva.nombre);
    if (otro && (nueva.clase === 'check' || motor === 'mongodb')) return;
    if (otro) renombrar.push({ pieza: vieja, real, nombre: nueva.nombre });
    iguales.push({ vieja, nueva });
    quitar.delete(vieja);
    poner.delete(nueva);
  };
  const buscar = (con: (vieja: Pieza, nueva: Pieza) => boolean) => {
    for (const nueva of [...poner]) {
      const vieja = [...quitar].find((v) => v.firma === nueva.firma && con(v, nueva));
      if (vieja) igualar(vieja, nueva);
    }
  };
  buscar((v, n) => v.llave === n.llave);
  // El índice de una relación puede tener sus campos en otro orden, y sirve igual.
  for (const nueva of [...poner].filter((p) => p.llave.startsWith('ix:'))) {
    const vieja = antes.find((v) => v.llave === nueva.llave && quitar.has(v));
    if (vieja && [...vieja.campos].sort().join() === [...nueva.campos].sort().join()) {
      igualar(vieja, nueva);
    }
  }
  buscar((v, n) => !!n.nombre && nombreReal(v) === n.nombre);
  buscar(() => true);
  // Al leer, un índice que repite otro se junta con él: solo queda su nombre, y con eso se sabe que está.
  const seVan = new Set([...quitar].map((p) => p.llave));
  for (const nueva of motor === 'mongodb' ? [] : [...poner]) {
    const esta = leidos
      .get(`${nueva.clase} ${nueva.campos.join()}`)
      ?.some(
        ({ llave, real }) =>
          !seVan.has(llave) && (!nueva.nombre || mismoNombre(motor, real, nueva.nombre)),
      );
    if (esta) poner.delete(nueva);
  }
  // Una relación que ya estaba sin índice se queda como estaba.
  for (const nueva of [...poner]) {
    if (nueva.llave.startsWith('ix:') && faltan.some((f) => f.firma === nueva.firma)) {
      poner.delete(nueva);
    }
  }
  return { quitar: [...quitar], poner: [...poner], renombrar, iguales };
}

/**
 * Algunas condiciones son lo mismo que un tipo o que NOT NULL, y al leer la base no se distinguen:
 * `CHECK (x IN ('a', 'b'))` y una lista de valores, por ejemplo.
 */
export function comoSeLee(motor: Motor, c: ContenidoDiagrama, t: Tabla): Tabla {
  if (motor === 'mongodb' || !t.restricciones.length) return t;
  const leida = sinCondicionesDeTipo(motor, t);
  if (motor !== 'oracle') return leida;
  // `NOT (x IS NULL)` también deja el campo obligatorio.
  const suyas = piezasDe(motor, c, leida).filter(
    (p) =>
      p.clase === 'check' &&
      p.campos.length === 1 &&
      /^\["check","\(not \(is null nombre:.*\)\)"\]$/.test(p.firma),
  );
  if (!suyas.length) return leida;
  const ids = new Set(suyas.map((p) => p.elemento.id));
  const obligatorios = new Set(suyas.flatMap((p) => p.campos));
  return {
    ...leida,
    campos: leida.campos.map((x) => (obligatorios.has(x.id) ? { ...x, nulo: false } : x)),
    restricciones: leida.restricciones.filter((r) => !ids.has(r.id)),
  };
}

/** Una condición igual a la de una madre, y con su mismo nombre, es una sola en la base. */
function sinCondicionesDeMadre(c: ContenidoDiagrama, t: Tabla): Tabla {
  if (!t.restricciones.length || !madresDe(t).length) return t;
  const suyas = todasSusMadres(c.tablas, t);
  const deMadre = new Set(
    suyas.flatMap((m) => m.restricciones.flatMap((r) => (r.nombre ? [mismaRegla(r)] : []))),
  );
  const restricciones = t.restricciones.filter((r) => !deMadre.has(mismaRegla(r)));
  return restricciones.length === t.restricciones.length ? t : { ...t, restricciones };
}

const mismaRegla = (r: Tabla['restricciones'][number]) =>
  JSON.stringify([r.nombre, expresionCanonica(r.expresion, opcionesDe('postgresql'))]);

/**
 * Mover los campos en el diagrama no cambia el orden de la clave primaria en la base, y de él depende
 * qué índices hacen falta: aquí los de la clave quedan en el orden que ya tienen.
 */
function conSuClave(
  motor: Motor,
  antes: ContenidoDiagrama,
  c: ContenidoDiagrama,
): ContenidoDiagrama {
  if (motor === 'mongodb') return c;
  const viejas = new Map(antes.tablas.map((t) => [t.id, clavesDe(t)]));
  const ordenar = (t: Tabla): Tabla => {
    const [orden, suyas] = [viejas.get(t.id) ?? [], clavesDe(t)];
    const mismas = orden.length === suyas.length && orden.every((id) => suyas.includes(id));
    if (!mismas || orden.every((id, i) => id === suyas[i])) return t;
    const deId = new Map(t.campos.map((x) => [x.id, x]));
    let i = 0;
    return { ...t, campos: t.campos.map((x) => (x.pk && deId.get(orden[i++] ?? '')) || x) };
  };
  return { ...c, tablas: c.tablas.map(ordenar) };
}

export function comparar(
  motor: Motor,
  fotoLeida: FotoBase,
  diagrama: ContenidoDiagrama,
): Comparacion {
  // Una tabla nueva se crea como está escrita.
  const estan = new Set(fotoLeida.contenido.tablas.map((t) => t.id));
  const leer = (c: ContenidoDiagrama): ContenidoDiagrama => ({
    ...c,
    tablas: c.tablas.map((t) =>
      estan.has(t.id) ? sinCondicionesDeMadre(c, comoSeLee(motor, c, t)) : t,
    ),
  });
  const foto = { ...fotoLeida, contenido: leer(fotoLeida.contenido) };
  const despues = conSuClave(motor, foto.contenido, leer(diagrama));
  const { contenido: antes, reales } = foto;
  const viejas = new Map(antes.tablas.map((t) => [t.id, t]));
  const nuevas = new Map(despues.tablas.map((t) => [t.id, t]));
  const nombresNuevos = new Map(
    despues.tablas.flatMap((t) => t.campos.map((c) => [c.id, c.nombre] as const)),
  );
  const renombrar = (id: string) => {
    const campos = viejas.get(id)?.campos ?? [];
    return (nombre: string) => {
      const campo = campos.find((c) => c.nombre.toLowerCase() === nombre.toLowerCase());
      return (campo && nombresNuevos.get(campo.id)) ?? nombre;
    };
  };
  const guardadas = (piezas: Pieza[]) =>
    foto.sinCondiciones ? piezas.filter((p) => p.clase !== 'check') : piezas;
  const leidos = indicesLeidos(foto);
  const comunes = antes.tablas.flatMap((vieja): CambioTabla[] => {
    const nueva = nuevas.get(vieja.id);
    if (!nueva) return [];
    const campos = new Map(nueva.campos.map((c) => [c.id, c]));
    const antesDe = new Set(vieja.campos.map((c) => c.id));
    const { hay, faltan } = piezasReales(piezasDe(motor, antes, vieja, { renombrar }), reales);
    const nuevasPiezas = guardadas(piezasDe(motor, despues, nueva));
    const deRelacion = new Set(despues.relaciones.map((r) => r.id));
    const pedidos = new Set(nuevasPiezas.flatMap((p) => (p.nombre ? p.nombre.toLowerCase() : [])));
    // El índice de una relación que ya no está, aunque otro también la cubriera. Y el que no hace falta
    // y tiene el nombre que ahora lleva otro.
    for (const r of antes.relaciones) {
      const llave = `ix:${r.id}`;
      const real = reales.nombres[llave];
      if (r.origen !== vieja.id || !real) continue;
      if (deRelacion.has(r.id) && !pedidos.has(real.toLowerCase())) continue;
      if (hay.some((p) => p.llave === llave)) continue;
      const ids = r.pares.map((p) => p.origen);
      hay.push({
        llave,
        clase: 'indice',
        tabla: vieja.id,
        firma: JSON.stringify(['indice', ids, false, '', 'btree']),
        nombre: '',
        campos: ids,
        elemento: { clase: 'relacion', id: r.id },
      });
    }
    const cambio: CambioTabla = {
      antes: vieja,
      despues: nueva,
      nombre: foto.tablasEnMinusculas
        ? vieja.nombre.toLowerCase() !== nueva.nombre.toLowerCase()
        : !mismoNombre(motor, vieja.nombre, nueva.nombre),
      comentario:
        guardaComentarios(motor) &&
        comentarioCanonico(motor, vieja.comentario) !== comentarioCanonico(motor, nueva.comentario),
      opciones:
        motor === 'mongodb' &&
        JSON.stringify(opcionesColeccion(vieja)) !== JSON.stringify(opcionesColeccion(nueva)),
      madres: cambioDeMadres(vieja, nueva),
      agregados: nueva.campos.filter((c) => !antesDe.has(c.id)),
      quitados: vieja.campos.filter((c) => !campos.has(c.id)),
      campos: vieja.campos.flatMap((c) => {
        const otro = campos.get(c.id);
        const suyo = otro && compararCampo(motor, c, otro, [vieja, nueva], foto.fechasSolas);
        return suyo ? [suyo] : [];
      }),
      ...compararPiezas(motor, hay, nuevasPiezas, faltan, foto, leidos),
    };
    return [cambio];
  });
  return {
    motor,
    foto,
    despues,
    nuevas: despues.tablas.filter((t) => !viejas.has(t.id)),
    borradas: antes.tablas.filter((t) => !nuevas.has(t.id)),
    cambiadas: comunes.filter((c) => !esIgual(c)),
    comunes,
    objetos: compararObjetos(motor, foto, despues),
    tipos: compararTipos(antes, despues),
  };
}

function compararObjetos(motor: Motor, foto: FotoBase, despues: ContenidoDiagrama): CambioObjetos {
  const antes = new Map((foto.contenido.objetos ?? []).map((o) => [o.id, o]));
  const clave = (x: string) => x.toLowerCase();
  const leidos = new Set([...antes.values()].map((o) => clave(o.nombre)));
  const ocupados = new Set(foto.reales.ocupados.map(clave).filter((x) => !leidos.has(x)));
  const r: CambioObjetos = { nuevos: [], sobran: [], cambian: [], iguales: [], ilegibles: [] };
  for (const o of despues.objetos ?? []) {
    const suyo = antes.get(o.id);
    antes.delete(o.id);
    if (!suyo) (ocupados.has(clave(o.nombre)) ? r.ilegibles : r.nuevos).push(o);
    else {
      const igual =
        mismoNombre(motor, suyo.nombre, o.nombre) &&
        mismoObjeto(motor, [foto.contenido, suyo], [despues, o]);
      (igual ? r.iguales : r.cambian).push({ antes: suyo, despues: o });
    }
  }
  r.sobran.push(...antes.values());
  return r;
}

const esIgual = (c: CambioTabla) =>
  !c.nombre &&
  !c.comentario &&
  !c.opciones &&
  !c.madres.quitar.length &&
  !c.madres.poner.length &&
  ![c.agregados, c.quitados, c.campos, c.quitar, c.poner, c.renombrar].some((x) => x.length);

export const sinCambios = ({ nuevas, borradas, cambiadas, objetos, tipos }: Comparacion) =>
  !nuevas.length &&
  !borradas.length &&
  !cambiadas.length &&
  !tipos.nuevos.some((t) => t.clase !== 'otro') &&
  !tipos.cambian.length &&
  !objetos.nuevos.length &&
  !objetos.sobran.length &&
  !objetos.cambian.length;
