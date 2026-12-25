import type { Campo, ContenidoDiagrama, Objeto, Tabla } from '../diagrama.ts';
import { comoLista } from '../importar/comun.ts';
import { reglasCampo } from '../mongo.ts';
import type { Motor } from '../motor.ts';
import { opcionesColeccion } from '../operaciones-mongo.ts';
import { guardadoOracle } from '../oracle.ts';
import {
  comentarioCanonico,
  defectoCanonico,
  defectoDe,
  guardaComentarios,
  tipoCanonico,
} from './campos.ts';
import type { FotoBase } from './foto.ts';
import { mismoObjeto } from './huella.ts';
import { type Pieza, piezasDe, piezasReales } from './piezas.ts';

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
}

/** Si dos nombres son el mismo para el motor. */
export function mismoNombre(motor: Motor, a: string, b: string): boolean {
  return motor === 'oracle' ? guardadoOracle(a) === guardadoOracle(b) : a === b;
}

function compararCampo(
  motor: Motor,
  antes: Campo,
  despues: Campo,
  [vieja, nueva]: [Tabla, Tabla],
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
            defectoCanonico(motor, antes) !== defectoCanonico(motor, despues) ||
            (tipoCanonico(motor, antes) !== tipoCanonico(motor, despues) &&
              defectoDe(motor, antes) !== defectoDe(motor, despues)),
          autoincremento: antes.autoincremento !== despues.autoincremento,
          comentario,
        };
  const { tipo, nulo, defecto, autoincremento } = cambio;
  return cambio.nombre || tipo || nulo || defecto || autoincremento || comentario ? cambio : null;
}

/** Empareja las partes de una tabla: primero por su llave, y luego por lo que hacen. */
function compararPiezas(
  motor: Motor,
  antes: Pieza[],
  despues: Pieza[],
  faltan: Pieza[],
  foto: FotoBase,
): Pick<CambioTabla, 'quitar' | 'poner' | 'renombrar' | 'iguales'> {
  const quitar = new Set(antes);
  const poner = new Set(despues);
  const camposDe = (relacion: string) =>
    foto.contenido.relaciones.find((r) => r.id === relacion)?.pares.map((p) => p.origen);
  const renombrar: CambioTabla['renombrar'] = [];
  const iguales: CambioTabla['iguales'] = [];
  const nombreReal = (p: Pieza) => foto.reales.nombres[p.llave] ?? p.nombre;
  const igualar = (vieja: Pieza, nueva: Pieza) => {
    const real = nombreReal(vieja);
    // Los índices cambian de nombre sin volver a crearse, salvo en MongoDB. Una condición tampoco.
    const repetido = Object.entries(foto.reales.nombres).some(
      ([llave, x]) => llave.startsWith(`${vieja.llave}#`) && mismoNombre(motor, x, nueva.nombre),
    );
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
  const { nombres } = foto.reales;
  const seVan = new Set([...quitar].map((p) => p.llave));
  for (const nueva of [...poner]) {
    if (motor === 'mongodb' || !/^(unico|indice)$/.test(nueva.clase)) continue;
    const esta = Object.entries(nombres).some(([llave, real]) => {
      if (seVan.has(llave.split('#')[0] ?? '')) return false;
      const [, prefijo, id] = /^(uq|ix):([^#]+)/.exec(llave) ?? [];
      const suyos =
        prefijo === 'uq'
          ? nueva.clase === 'unico' && [id]
          : nueva.clase === 'indice' && camposDe(id ?? '');
      return (
        suyos &&
        suyos.join() === nueva.campos.join() &&
        (!nueva.nombre || mismoNombre(motor, real, nueva.nombre))
      );
    });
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

/** En SQLite, un TEXT con `CHECK (x IN ('a', 'b'))` y una lista de valores son lo mismo. */
function conListas(c: ContenidoDiagrama): ContenidoDiagrama {
  const tablas = c.tablas.map((t) => {
    let { campos } = t;
    const restricciones = t.restricciones.filter((r) => {
      const lista = comoLista(r.expresion.trim(), { ...t, campos }, (x) => x.tipo === 'TEXT');
      if (!lista) return true;
      const { valores } = lista;
      campos = campos.map((x) => (x === lista.campo ? { ...x, tipo: 'ENUM', valores } : x));
      return false;
    });
    return campos === t.campos ? t : { ...t, campos, restricciones };
  });
  return { ...c, tablas };
}

/** Oracle no distingue `CHECK (x IS NOT NULL)` de NOT NULL: los dos dejan el campo obligatorio. */
function comoSeLee(motor: Motor, c: ContenidoDiagrama): ContenidoDiagrama {
  if (motor === 'sqlite') return conListas(c);
  if (motor !== 'oracle') return c;
  const tablas = c.tablas.map((t) => {
    if (!t.restricciones.length) return t;
    const suyas = piezasDe(motor, c, t).filter(
      (p) =>
        p.clase === 'check' &&
        p.campos.length === 1 &&
        /^\["check","\(not \(is null nombre:.*\)\)"\]$/.test(p.firma),
    );
    if (!suyas.length) return t;
    const ids = new Set(suyas.map((p) => p.elemento.id));
    const obligatorios = new Set(suyas.flatMap((p) => p.campos));
    return {
      ...t,
      campos: t.campos.map((x) => (obligatorios.has(x.id) ? { ...x, nulo: false } : x)),
      restricciones: t.restricciones.filter((r) => !ids.has(r.id)),
    };
  });
  return { ...c, tablas };
}

export function comparar(
  motor: Motor,
  fotoLeida: FotoBase,
  diagrama: ContenidoDiagrama,
): Comparacion {
  const foto = { ...fotoLeida, contenido: comoSeLee(motor, fotoLeida.contenido) };
  const despues = comoSeLee(motor, diagrama);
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
  const comunes = antes.tablas.flatMap((vieja): CambioTabla[] => {
    const nueva = nuevas.get(vieja.id);
    if (!nueva) return [];
    const campos = new Map(nueva.campos.map((c) => [c.id, c]));
    const antesDe = new Set(vieja.campos.map((c) => c.id));
    const { hay, faltan } = piezasReales(piezasDe(motor, antes, vieja, { renombrar }), reales);
    const deRelacion = new Set(despues.relaciones.map((r) => r.id));
    // El índice de una relación que ya no está, aunque otro también la cubriera.
    for (const r of antes.relaciones) {
      const llave = `ix:${r.id}`;
      if (r.origen !== vieja.id || deRelacion.has(r.id) || !reales.nombres[llave]) continue;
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
      agregados: nueva.campos.filter((c) => !antesDe.has(c.id)),
      quitados: vieja.campos.filter((c) => !campos.has(c.id)),
      campos: vieja.campos.flatMap((c) => {
        const otro = campos.get(c.id);
        const suyo = otro && compararCampo(motor, c, otro, [vieja, nueva]);
        return suyo ? [suyo] : [];
      }),
      ...compararPiezas(motor, hay, guardadas(piezasDe(motor, despues, nueva)), faltan, foto),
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
  ![c.agregados, c.quitados, c.campos, c.quitar, c.poner, c.renombrar].some((x) => x.length);

export const sinCambios = ({ nuevas, borradas, cambiadas, objetos }: Comparacion) =>
  !nuevas.length &&
  !borradas.length &&
  !cambiadas.length &&
  !objetos.nuevos.length &&
  !objetos.sobran.length &&
  !objetos.cambian.length;
