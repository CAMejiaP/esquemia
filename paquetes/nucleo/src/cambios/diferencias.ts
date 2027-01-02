import {
  type Campo,
  type ClaseObjeto,
  type ContenidoDiagrama,
  type Indice,
  type Objeto,
  opcionesBase,
  type ParteTipo,
  type Relacion,
  type Tabla,
  type TipoPropio,
} from '../diagrama.ts';
import { tr } from '../idioma.ts';
import type { Motor } from '../motor.ts';
import { pasosEscritos, sqlDe } from '../objetos.ts';
import { normalizar } from '../operaciones.ts';
import { conParametros } from '../postgres.ts';
import { conExpresiones, conOtrosNombres } from '../renombrar.ts';
import { rutaCampo } from '../tipos-mongo.ts';
import { campoPostgres, indicePostgres } from '../tipos-postgres.ts';
import { madresDe, nombreDeTipo } from '../tipos-propios.ts';
import { defectoDe, guardaComentarios, tipoDe } from './campos.ts';
import { type CambioTabla, comoSeLee, comparar } from './comparar.ts';
import type { FotoBase } from './foto.ts';
import { llegaDeMadre } from './tipos-propios.ts';

/** Lo que no es igual en la base y en el diagrama, para que la persona elija qué traer. */

export type ClaseElemento =
  'tabla' | 'campo' | 'indice' | 'condicion' | 'relacion' | 'objeto' | 'tipo';
/** `base` y `diagrama`: solo está ahí. `distinta`: está en los dos y no es igual. */
export type EstadoDiferencia = 'base' | 'diagrama' | 'distinta';

export interface Diferencia {
  /** La clase y el id: `campo:abc`. */
  id: string;
  clase: ClaseElemento;
  /** En las vistas, funciones, procedimientos y triggers, cuál de ellos es. */
  objeto?: ClaseObjeto;
  estado: EstadoDiferencia;
  /** Vacía en los tipos propios, vistas, funciones, procedimientos y triggers. */
  tabla: string;
  /** Cómo se llama su tabla. En las tablas, vacío. */
  de: string;
  nombre: string;
  /** Cómo es, si solo está en un lado. */
  detalle: string;
  /** Qué cambia, si está en los dos. */
  cambios: { que: string; base: string; diagrama: string }[];
  /** Cambió en la base desde la última lectura, y el diagrama seguía igual: conviene traerlo. */
  sugerida: boolean;
  /** Cambió en los dos lados desde la última lectura. */
  choca: boolean;
}

interface Hallazgo {
  clase: ClaseElemento;
  id: string;
  estado: EstadoDiferencia;
  tabla: string;
  /** Llega de la tabla madre, o con lo que hereda la suya: ya se dice ahí. Es el campo de la madre. */
  deMadre?: string;
}

const idDe = (h: Pick<Hallazgo, 'clase' | 'id'>) => `${h.clase}:${h.id}`;

const buscar = <T extends { id: string }>(lista: T[] | undefined, id: string) =>
  lista?.find((x) => x.id === id);

const iguales = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Una condición como `x IN ('a', 'b')` se compara como si fuera el tipo de su campo. Si lo que cambió
 * es la condición, se dice de ella, y su campo sigue igual.
 */
function condicionesDeTipo(
  motor: Motor,
  base: ContenidoDiagrama,
  d: ContenidoDiagrama,
  cambio: CambioTabla,
): { campos: Set<string>; condiciones: Map<string, EstadoDiferencia> } {
  const campos = new Set<string>();
  const condiciones = new Map<string, EstadoDiferencia>();
  const [antes, despues] = [
    buscar(base.tablas, cambio.antes.id),
    buscar(d.tablas, cambio.antes.id),
  ];
  if (!antes || !despues || !(antes.restricciones.length + despues.restricciones.length)) {
    return { campos, condiciones };
  }
  const movidos = new Set([
    ...cambio.campos.filter((c) => c.tipo || c.nulo).map((c) => c.despues.id),
    ...[...cambio.quitar, ...cambio.poner]
      .filter((p) => p.clase === 'tipo')
      .map((p) => p.elemento.id),
  ]);
  if (!movidos.size) return { campos, condiciones };
  /** De qué campo es cada condición que se lee como su tipo. */
  const deCampo = (c: ContenidoDiagrama, t: Tabla) =>
    t.restricciones.flatMap((r) => {
      const leida = comoSeLee(motor, c, { ...t, restricciones: [r] });
      const suyo =
        !leida.restricciones.length && leida.campos.find((x, i) => !iguales(x, t.campos[i]));
      return suyo && movidos.has(suyo.id) ? [{ ...r, campo: suyo.id }] : [];
    });
  const [viejas, nuevas] = [deCampo(base, antes), deCampo(d, despues)];
  for (const r of [...viejas, ...nuevas]) {
    const [vieja, nueva] = [buscar(antes.restricciones, r.id), buscar(despues.restricciones, r.id)];
    if (vieja?.expresion === nueva?.expresion) continue;
    const [uno, otro] = [buscar(antes.campos, r.campo), buscar(despues.campos, r.campo)];
    // Con otro tipo además de otra condición, la condición sale junto al campo.
    condiciones.set(r.id, vieja && nueva ? 'distinta' : vieja ? 'base' : 'diagrama');
    if (iguales(uno, otro)) campos.add(r.campo);
  }
  return { campos, condiciones };
}

/** Junta por elemento lo que la comparación da por partes. */
function hallar(motor: Motor, foto: FotoBase, d: ContenidoDiagrama): Hallazgo[] {
  const { nuevas, borradas, cambiadas, objetos, tipos } = comparar(motor, foto, d);
  const llega = llegaDeMadre(foto.contenido, d);
  const sinNombres = !Object.keys(foto.reales.nombres).length;
  const lista = new Map<string, Hallazgo>();
  const poner = (h: Hallazgo) => {
    if (!lista.has(idDe(h))) lista.set(idDe(h), h);
  };
  for (const t of borradas) poner({ clase: 'tabla', id: t.id, estado: 'base', tabla: t.id });
  for (const t of nuevas) poner({ clase: 'tabla', id: t.id, estado: 'diagrama', tabla: t.id });
  for (const cambio of cambiadas) {
    const tabla = cambio.antes.id;
    const [antes, despues] = [cambio.antes, cambio.despues];
    const { madres } = cambio;
    const otrasMadres = madres.quitar.length > 0 || madres.poner.length > 0;
    /** Lo que se hereda va con la tabla madre, o con el cambio de tabla madre. */
    const deMadre = (viejo?: Campo, nuevo?: Campo) => {
      const cual = (nuevo ?? viejo)?.postgres?.heredado;
      const solo = !viejo || !nuevo;
      return cual !== undefined && (llega(tabla, viejo, nuevo) || (solo && otrasMadres))
        ? { deMadre: cual }
        : {};
    };
    if (cambio.nombre || cambio.comentario || cambio.opciones || otrasMadres) {
      poner({ clase: 'tabla', id: tabla, estado: 'distinta', tabla });
    }
    for (const c of cambio.quitados) {
      poner({ clase: 'campo', id: c.id, estado: 'base', tabla, ...deMadre(c) });
    }
    for (const c of cambio.agregados) {
      poner({ clase: 'campo', id: c.id, estado: 'diagrama', tabla, ...deMadre(undefined, c) });
    }
    const sueltas = condicionesDeTipo(motor, foto.contenido, d, cambio);
    for (const [id, estado] of sueltas.condiciones) {
      poner({ clase: 'condicion', id, estado, tabla });
    }
    for (const c of cambio.campos) {
      if (sueltas.campos.has(c.despues.id)) continue;
      const suya = deMadre(c.antes, c.despues);
      poner({ clase: 'campo', id: c.despues.id, estado: 'distinta', tabla, ...suya });
    }
    const lugares = {
      tabla: () => true,
      campo: (t: Tabla, _: ContenidoDiagrama, id: string) => !!buscar(t.campos, id),
      indice: (t: Tabla, _: ContenidoDiagrama, id: string) => !!buscar(t.indices, id),
      // En un lado se puede leer como el tipo de su campo, y está de todos modos.
      condicion: (t: Tabla, c: ContenidoDiagrama, id: string) =>
        !!buscar(buscar(c.tablas, t.id)?.restricciones, id),
      relacion: (_: Tabla, c: ContenidoDiagrama, id: string) => !!buscar(c.relaciones, id),
    };
    const piezas = [...cambio.quitar, ...cambio.poner, ...cambio.renombrar.map((r) => r.pieza)];
    for (const { elemento, llave, clase } of piezas) {
      if (clase === 'tipo' && sueltas.campos.has(elemento.id)) continue;
      const esta = lugares[elemento.clase];
      const enBase = esta(antes, foto.contenido, elemento.id);
      const enDiagrama = esta(despues, d, elemento.id);
      const estado = enBase && enDiagrama ? 'distinta' : enBase ? 'base' : 'diagrama';
      const condicion = (c: ContenidoDiagrama) =>
        buscar(buscar(c.tablas, tabla)?.restricciones, elemento.id);
      if (clase === 'check' && iguales(condicion(foto.contenido), condicion(d))) continue;
      // Entre dos diagramas, su índice sale de la clave o del índice que cambió, y ya se dice ahí.
      if (estado === 'distinta' && llave.startsWith('ix:') && sinNombres) continue;
      poner({ ...elemento, estado, tabla });
    }
  }
  const tipo = { clase: 'tipo', tabla: '' } as const;
  // Uno que solo está en la base no falta aquí: llega con el campo que lo usa.
  if (foto.deDiagrama) for (const t of tipos.sobran) poner({ ...tipo, id: t.id, estado: 'base' });
  for (const t of tipos.nuevos) {
    if (t.clase !== 'otro') poner({ ...tipo, id: t.id, estado: 'diagrama' });
  }
  for (const { despues: t } of tipos.cambian) poner({ ...tipo, id: t.id, estado: 'distinta' });
  const objeto = { clase: 'objeto', tabla: '' } as const;
  for (const o of objetos.sobran) poner({ ...objeto, id: o.id, estado: 'base' });
  for (const o of objetos.nuevos) poner({ ...objeto, id: o.id, estado: 'diagrama' });
  for (const { despues: o } of objetos.cambian) poner({ ...objeto, id: o.id, estado: 'distinta' });
  return [...lista.values()];
}

/** Lo que MySQL esconde a una cuenta sin permiso: no verlo no quiere decir que falte. */
const esRutina = (clase: ClaseObjeto | undefined) => !!clase && clase !== 'vista';

export function diferencias(
  motor: Motor,
  foto: FotoBase,
  diagrama: ContenidoDiagrama,
  anterior: FotoBase | null = null,
): Diferencia[] {
  const enDiagrama = new Set(anterior ? hallar(motor, anterior, diagrama).map(idDe) : []);
  const enBase = new Set(anterior ? hallar(motor, anterior, foto.contenido).map(idDe) : []);
  const describir = descriptor(motor, foto.contenido, diagrama);
  const orden = new Map(
    [...diagrama.tablas, ...foto.contenido.tablas].map((t, i) => [t.id, i] as const).reverse(),
  );
  return hallar(motor, foto, diagrama)
    .filter((h) => h.deMadre === undefined)
    .map(({ deMadre: _, ...h }) => {
      const id = idDe(h);
      return {
        ...h,
        id,
        ...describir(h),
        // Sin una lectura anterior no se sabe quién cambió: solo se propone lo que falta dibujar.
        sugerida: anterior ? enBase.has(id) && !enDiagrama.has(id) : h.estado === 'base',
        choca: enBase.has(id) && enDiagrama.has(id),
      };
    })
    .filter((d) => !(foto.sinRutinas && d.estado === 'diagrama' && esRutina(d.objeto)))
    .sort((a, b) => (orden.get(a.tabla) ?? orden.size) - (orden.get(b.tabla) ?? orden.size));
}

function descriptor(motor: Motor, base: ContenidoDiagrama, diagrama: ContenidoDiagrama) {
  const siNo = (x: boolean) => (x ? tr('sí') : tr('no'));
  const nombres = (t: Tabla | undefined, ids: string[]) =>
    ids.map((id) => buscar(t?.campos, id)?.nombre ?? '?').join(', ');

  const deCampo = (en: ContenidoDiagrama, t: Tabla, c: Campo): [string, string][] => {
    const { lista } = campoPostgres(c);
    const propio = nombreDeTipo(en, c);
    const tipo = propio
      ? propio
      : motor === 'mongodb'
        ? c.tipo + (c.mongo?.lista ? '[]' : '')
        : motor === 'postgresql' && c.tipo === 'enum'
          ? `enum(${c.valores.join(', ')})${lista ? '[]' : ''}`
          : tipoDe(motor, c);
    const m = c.mongo;
    return [
      [tr('nombre'), motor === 'mongodb' ? rutaCampo(t.campos, c) : c.nombre],
      [tr('tipo'), tipo],
      ...(motor !== 'postgresql' && c.valores.length && !tipo.includes("'")
        ? ([[tr('valores'), c.valores.join(', ')]] as [string, string][])
        : []),
      [tr('obligatorio'), siNo(!c.nulo)],
      [tr('no se repite'), siNo(c.unico)],
      ...(motor === 'mongodb'
        ? ([
            [tr('acepta null'), siNo(!!m?.aceptaNull)],
            [tr('mínimo'), m?.minimo ?? ''],
            [tr('máximo'), m?.maximo ?? ''],
            [tr('patrón'), m?.patron ?? ''],
            [
              tr('elementos'),
              [m?.minElementos, m?.maxElementos].some(Boolean)
                ? `${m?.minElementos || 0}–${m?.maxElementos || '∞'}`
                : '',
            ],
            [tr('sin repetir elementos'), siNo(!!m?.sinRepetir)],
          ] as [string, string][])
        : ([
            [tr('valor por defecto'), defectoDe(motor, c)],
            [tr('se numera solo'), siNo(c.autoincremento)],
            [tr('se actualiza solo'), siNo(campoPostgres(c).actualizar)],
          ] as [string, string][])),
      ...(guardaComentarios(motor)
        ? ([[tr('comentario'), c.comentario]] as [string, string][])
        : []),
    ];
  };

  const deIndice = (t: Tabla, i: Indice): [string, string][] => {
    const { metodo, donde } = indicePostgres(i);
    const m = i.mongo;
    return [
      [tr('nombre'), i.nombre],
      [tr('campos'), nombres(t, i.campos)],
      [tr('no se repite'), siNo(i.unico)],
      [tr('solo donde'), donde],
      [tr('clase'), m?.texto ? tr('texto') : metodo === 'btree' ? '' : metodo.toUpperCase()],
      [tr('de mayor a menor'), nombres(t, m?.descendentes ?? [])],
      [tr('caduca'), m?.caduca ?? ''],
      [tr('idioma'), m?.idioma ?? ''],
    ];
  };

  const deRelacion = (c: ContenidoDiagrama, r: Relacion): [string, string][] => {
    const [origen, destino] = [buscar(c.tablas, r.origen), buscar(c.tablas, r.destino)];
    return [
      [
        tr('campos'),
        `${nombres(
          origen,
          r.pares.map((p) => p.origen),
        )} → ${destino?.nombre ?? '?'} (${nombres(
          destino,
          r.pares.map((p) => p.destino),
        )})`,
      ],
      [tr('al borrar'), r.alBorrar],
      [tr('al cambiar'), r.alActualizar],
    ];
  };

  const deTipo = (c: ContenidoDiagrama, t: TipoPropio): [string, string][] => [
    [tr('nombre'), t.nombre],
    ...(t.clase === 'lista' ? ([[tr('valores'), t.valores.join(', ')]] as [string, string][]) : []),
    ...(t.clase === 'grupo'
      ? ([
          [
            tr('campos'),
            t.campos.map((p) => `${p.nombre} ${nombreDeTipo(c, p) ?? escribir(p)}`).join(', '),
          ],
        ] as [string, string][])
      : []),
    ...(t.clase === 'regla'
      ? ([
          [tr('parte de'), conParametros(t)],
          [tr('regla'), t.regla],
        ] as [string, string][])
      : []),
    [tr('comentario'), t.comentario],
  ];
  const escribir = (p: ParteTipo) => `${conParametros(p)}${p.lista ? '[]' : ''}`;

  const deTabla = (c: ContenidoDiagrama, t: Tabla): [string, string][] => [
    [tr('nombre'), t.nombre],
    ...(motor === 'postgresql'
      ? ([
          [
            tr('hereda de'),
            madresDe(t)
              .map((id) => buscar(c.tablas, id)?.nombre ?? '?')
              .join(', '),
          ],
        ] as [string, string][])
      : []),
    ...(motor === 'mongodb'
      ? ([
          [tr('otros campos'), siNo(!t.mongo?.cerrada)],
          [tr('lo que no cumple'), t.mongo?.accion === 'warn' ? tr('se guarda') : tr('se rechaza')],
        ] as [string, string][])
      : ([
          [
            tr('clave primaria'),
            t.campos
              .filter((c) => c.pk)
              .map((c) => c.nombre)
              .join(', '),
          ],
        ] as [string, string][])),
    ...(guardaComentarios(motor) ? ([[tr('comentario'), t.comentario]] as [string, string][]) : []),
  ];

  const deObjeto = (c: ContenidoDiagrama, o: Objeto): [string, string][] => [
    [tr('nombre'), o.nombre],
    ...(motor === 'mongodb'
      ? ([
          [tr('colección'), buscar(c.tablas, o.coleccion ?? o.armado?.tabla ?? '')?.nombre ?? '?'],
        ] as [string, string][])
      : []),
    [tr('texto'), motor === 'mongodb' ? pasosEscritos(c, o) : sqlDe(motor, c, o)],
  ];

  /** Cómo es un elemento en uno de los lados: su nombre y lo que lleva. */
  const ver = (
    c: ContenidoDiagrama,
    h: Hallazgo,
  ): { nombre: string; partes: [string, string][] } => {
    const t = buscar(c.tablas, h.tabla);
    const nada = { nombre: '', partes: [] };
    if (h.clase === 'tipo') {
      const x = buscar(c.tipos, h.id);
      return x ? { nombre: x.nombre, partes: deTipo(c, x) } : nada;
    }
    if (h.clase === 'objeto') {
      const o = buscar(c.objetos, h.id);
      return o ? { nombre: o.nombre, partes: deObjeto(c, o) } : nada;
    }
    if (h.clase === 'relacion') {
      const r = buscar(c.relaciones, h.id);
      const partes = r ? deRelacion(c, r) : [];
      return { nombre: partes[0]?.[1] ?? '', partes };
    }
    if (!t) return nada;
    if (h.clase === 'tabla') return { nombre: t.nombre, partes: deTabla(c, t) };
    if (h.clase === 'campo') {
      const x = buscar(t.campos, h.id);
      return x ? { nombre: rutaCampo(t.campos, x), partes: deCampo(c, t, x) } : nada;
    }
    if (h.clase === 'indice') {
      const x = buscar(t.indices, h.id);
      return x ? { nombre: x.nombre, partes: deIndice(t, x) } : nada;
    }
    const x = buscar(t.restricciones, h.id);
    return x
      ? {
          nombre: x.nombre || x.expresion,
          partes: [
            [tr('nombre'), x.nombre],
            [tr('condición'), x.expresion],
          ],
        }
      : nada;
  };

  return (h: Hallazgo): Pick<Diferencia, 'de' | 'nombre' | 'detalle' | 'cambios' | 'objeto'> => {
    const [enBase, enDiagrama] = [ver(base, h), ver(diagrama, h)];
    const t = buscar(diagrama.tablas, h.tabla) ?? buscar(base.tablas, h.tabla);
    const solo = h.estado === 'base' ? enBase : enDiagrama;
    const claves = [...new Set([...enBase.partes, ...enDiagrama.partes].map(([que]) => que))];
    const valor = (partes: [string, string][], que: string) =>
      partes.find(([k]) => k === que)?.[1] ?? '';
    const cambios = claves
      .map((que) => ({
        que,
        base: valor(enBase.partes, que),
        diagrama: valor(enDiagrama.partes, que),
      }))
      .filter((x) => x.base !== x.diagrama);
    const objeto = (buscar(diagrama.objetos, h.id) ?? buscar(base.objetos, h.id))?.clase;
    return {
      ...(h.clase === 'objeto' && objeto && { objeto }),
      de: h.clase === 'tabla' ? '' : (t?.nombre ?? ''),
      nombre: (h.estado === 'distinta' ? enDiagrama.nombre || enBase.nombre : solo.nombre) || '?',
      detalle:
        h.estado === 'distinta'
          ? ''
          : h.clase === 'tabla'
            ? (buscar((h.estado === 'base' ? base : diagrama).tablas, h.id)?.campos ?? [])
                .map((c) => c.nombre)
                .slice(0, 12)
                .join(', ')
            : h.clase === 'campo' || h.clase === 'condicion' || h.clase === 'tipo'
              ? (solo.partes[1]?.[1] ?? '')
              : h.clase === 'indice'
                ? nombres(
                    buscar((h.estado === 'base' ? base : diagrama).tablas, h.tabla),
                    buscar(
                      buscar((h.estado === 'base' ? base : diagrama).tablas, h.tabla)?.indices,
                      h.id,
                    )?.campos ?? [],
                  )
                : '',
      cambios: h.estado === 'distinta' ? cambios : [],
    };
  };
}

/** Pone un elemento de la base detrás del que tiene antes ahí, si está en el diagrama. */
function insertar<T extends { id: string }>(lista: T[], x: T, orden: T[]): T[] {
  const antes = orden
    .slice(
      0,
      orden.findIndex((o) => o.id === x.id),
    )
    .reverse();
  const vecino = antes.find((o) => lista.some((l) => l.id === o.id));
  const donde = vecino ? lista.findIndex((l) => l.id === vecino.id) + 1 : 0;
  return lista.toSpliced(donde, 0, x);
}

/** Las condiciones de una tabla, con los nombres que sus campos tienen en otra lista. */
function conNombresDe(motor: Motor, t: Tabla, campos: Campo[]): Tabla {
  if (motor === 'mongodb') return t;
  const otros = t.campos.flatMap((c): [string, string][] => {
    const { nombre = c.nombre } = buscar(campos, c.id) ?? {};
    return nombre === c.nombre ? [] : [[c.nombre, nombre]];
  });
  if (!otros.length) return t;
  return conExpresiones(t, (x) => conOtrosNombres(motor, x, otros));
}

/** Deja en el diagrama lo elegido tal como está en la base. Dice qué tablas y qué vistas o rutinas son nuevas. */
export function traer(
  motor: Motor,
  foto: FotoBase,
  diagrama: ContenidoDiagrama,
  elegidas: Iterable<string>,
): { contenido: ContenidoDiagrama; nuevas: string[] } {
  const elegidos = new Set(elegidas);
  const todo = hallar(motor, foto, diagrama).every(
    (h) => h.deMadre !== undefined || elegidos.has(idDe(h)),
  );
  const resultado = traerElegidas(motor, foto, diagrama, elegidos);
  if (!todo) return resultado;
  // Un índice puede pasar por el de una relación que se va con este cambio: solo se ve después.
  for (let vueltas = 0; vueltas < 3; vueltas++) {
    const faltan = hallar(motor, foto, resultado.contenido).filter((h) => h.clase === 'indice');
    if (!faltan.length) break;
    resultado.contenido = traerElegidas(
      motor,
      foto,
      resultado.contenido,
      faltan.map(idDe),
    ).contenido;
  }
  return resultado;
}

function traerElegidas(
  motor: Motor,
  foto: FotoBase,
  diagrama: ContenidoDiagrama,
  elegidas: Iterable<string>,
): { contenido: ContenidoDiagrama; nuevas: string[] } {
  const base = foto.contenido;
  const elegidos = new Set(elegidas);
  const hallazgos = hallar(motor, foto, diagrama);
  const estados = new Map(hallazgos.map((h) => [idDe(h), h]));
  const pedido = (clase: ClaseElemento, id: string, estado: EstadoDiferencia) =>
    elegidos.has(`${clase}:${id}`) && estados.get(`${clase}:${id}`)?.estado === estado;
  const llega = (clase: ClaseElemento, id: string) =>
    pedido(clase, id, 'base') || pedido(clase, id, 'distinta');

  // Un índice, una condición o una relación no llegan sin sus campos y sus tablas.
  const exigir = (tabla: string, campos: string[]) => {
    if (estados.get(`tabla:${tabla}`)?.estado === 'base') elegidos.add(`tabla:${tabla}`);
    for (const id of campos) {
      if (estados.get(`campo:${id}`)?.estado === 'base') elegidos.add(`campo:${id}`);
    }
  };
  for (const r of base.relaciones) {
    if (!llega('relacion', r.id)) continue;
    exigir(
      r.origen,
      r.pares.map((p) => p.origen),
    );
    exigir(
      r.destino,
      r.pares.map((p) => p.destino),
    );
  }
  for (const t of base.tablas) {
    for (const i of t.indices) if (llega('indice', i.id)) exigir(t.id, i.campos);
    // Un campo de MongoDB llega con los objetos donde está.
    for (const c of t.campos.toReversed()) {
      if (c.mongo?.padre && elegidos.has(`campo:${c.id}`)) exigir(t.id, [c.mongo.padre]);
    }
  }

  for (const o of base.objetos ?? []) {
    if (o.coleccion && llega('objeto', o.id)) exigir(o.coleccion, []);
  }

  // Lo que una tabla hereda llega con su madre, o con ella si es lo que cambió.
  for (let antes = -1; antes !== elegidos.size; ) {
    antes = elegidos.size;
    for (const h of hallazgos) {
      if (h.deMadre === undefined) continue;
      if (elegidos.has(`campo:${h.deMadre}`) || elegidos.has(`tabla:${h.tabla}`)) {
        elegidos.add(idDe(h));
      }
    }
  }

  const nuevas = base.tablas.filter((t) => pedido('tabla', t.id, 'base'));
  const deBase = new Map(base.tablas.map((t) => [t.id, t]));
  const tablas = diagrama.tablas.flatMap((t): Tabla[] => {
    if (pedido('tabla', t.id, 'diagrama')) return [];
    const suya = deBase.get(t.id);
    if (!suya) return [t];
    const nueva = traerTabla(t, suya);
    if (motor !== 'postgresql' || !pedido('tabla', t.id, 'distinta')) return [nueva];
    const { postgres: _, ...resto } = nueva;
    return [suya.postgres ? { ...resto, postgres: suya.postgres } : resto];
  });

  function traerTabla(t: Tabla, suya: Tabla): Tabla {
    const cambiar = <T extends { id: string }>(
      clase: ClaseElemento,
      propias: T[],
      otras: T[],
      juntar: (propia: T, otra: T) => T,
    ): T[] => {
      let lista = propias
        .filter((x) => !pedido(clase, x.id, 'diagrama'))
        .map((x) => {
          const otra = pedido(clase, x.id, 'distinta') && buscar(otras, x.id);
          return otra ? juntar(x, otra) : x;
        });
      for (const x of otras) if (pedido(clase, x.id, 'base')) lista = insertar(lista, x, otras);
      return lista;
    };
    const entera = pedido('tabla', t.id, 'distinta');
    // La clave llega completa: lo que solo está en el diagrama deja de ser parte de ella.
    const suClave = suya.campos.filter((c) => c.pk);
    const conSuClave =
      entera &&
      suClave.length > 0 &&
      suClave.every((c) => buscar(t.campos, c.id) || pedido('campo', c.id, 'base'));
    const campos = cambiar('campo', t.campos, suya.campos, (propio, otro) => ({
      ...otro,
      pk: propio.pk,
      // Lo que la base no guarda sigue como estaba en el diagrama.
      ...(!guardaComentarios(motor) && { comentario: propio.comentario }),
      ...(motor === 'mongodb' && { porDefecto: propio.porDefecto }),
    })).map((c) => {
      const otro = entera && buscar(suya.campos, c.id);
      if (otro) return { ...c, pk: otro.pk, nulo: otro.pk ? false : c.nulo };
      return conSuClave ? { ...c, pk: false } : c;
    });
    // Cada condición sigue a sus campos: la del diagrama, si llega otro nombre, y la que llega, si no.
    const [propias, llegadas] = [t, suya].map((x) => conNombresDe(motor, x, campos)) as [
      Tabla,
      Tabla,
    ];
    return {
      ...t,
      ...(entera && {
        nombre: suya.nombre,
        ...(guardaComentarios(motor) && { comentario: suya.comentario }),
        ...(suya.mongo && { mongo: suya.mongo }),
      }),
      campos,
      indices: cambiar('indice', propias.indices, llegadas.indices, (_, otro) => otro),
      restricciones: cambiar(
        'condicion',
        propias.restricciones,
        llegadas.restricciones,
        (_, otra) => otra,
      ),
    };
  }

  /** Los del diagrama, los elegidos y los que usa algo que llega. */
  function traerTipos(conCampos: Tabla[]): TipoPropio[] {
    const lista = (diagrama.tipos ?? [])
      .filter((t) => !pedido('tipo', t.id, 'diagrama'))
      .map((t) => (pedido('tipo', t.id, 'distinta') && buscar(base.tipos, t.id)) || t);
    const estan = new Set([...lista, ...(diagrama.tipos ?? [])].map((t) => t.id));
    const agregar = (id: string | undefined) => {
      const t = id !== undefined && !estan.has(id) && buscar(base.tipos, id);
      if (!t) return;
      estan.add(t.id);
      for (const p of t.campos) agregar(p.propio);
      lista.push(t);
    };
    for (const t of lista) for (const p of t.campos) agregar(p.propio);
    for (const t of conCampos) for (const c of t.campos) agregar(c.postgres?.propio);
    for (const t of base.tipos ?? []) if (pedido('tipo', t.id, 'base')) agregar(t.id);
    return lista;
  }

  const deTablaNueva = new Set(nuevas.map((t) => t.id));
  const hay = new Set([...tablas, ...nuevas].map((t) => t.id));
  const propias = new Set(diagrama.relaciones.map((r) => r.id));
  const relaciones = [
    ...diagrama.relaciones
      .filter((r) => !pedido('relacion', r.id, 'diagrama'))
      .map((r) => (pedido('relacion', r.id, 'distinta') && buscar(base.relaciones, r.id)) || r),
    ...base.relaciones.filter(
      (r) =>
        !propias.has(r.id) &&
        (pedido('relacion', r.id, 'base') || deTablaNueva.has(r.origen)) &&
        hay.has(r.origen) &&
        hay.has(r.destino),
    ),
  ];
  // Un diagrama vacío toma la intercalación de la base, para que lo nuevo quede como lo demás.
  const suya =
    (motor === 'mysql' || motor === 'mariadb') && !diagrama.tablas.length && nuevas.length
      ? { base: { ...opcionesBase(diagrama), intercalacion: opcionesBase(base).intercalacion } }
      : {};
  const objetos = [
    ...(diagrama.objetos ?? [])
      .filter((o) => !pedido('objeto', o.id, 'diagrama'))
      .map((o) => {
        const otro = pedido('objeto', o.id, 'distinta') && buscar(base.objetos, o.id);
        if (!otro) return o;
        // La base no guarda para qué sirve.
        const { descripcion } = o;
        return { ...otro, x: o.x, y: o.y, ...(descripcion && { descripcion }) };
      }),
    ...(base.objetos ?? []).filter((o) => pedido('objeto', o.id, 'base')),
  ];
  const todas = [...tablas, ...nuevas];
  const tipos = traerTipos(todas);
  const { tipos: _, ...sinTipos } = diagrama;
  const contenido = normalizar({
    ...sinTipos,
    ...suya,
    ...(tipos.length && { tipos }),
    ...((diagrama.objetos || objetos.length) && { objetos }),
    tablas: todas,
    relaciones,
  });
  // Un índice que se quedó sin alguno de sus campos ya no sería el mismo.
  const conCampos = new Map(
    contenido.tablas.map((t) => [t.id, new Set(t.campos.map((c) => c.id))]),
  );
  return {
    contenido: {
      ...contenido,
      tablas: contenido.tablas.map((t) => {
        const cojos = new Set(
          deBase
            .get(t.id)
            ?.indices.filter(
              (i) => llega('indice', i.id) && !i.campos.every((c) => conCampos.get(t.id)?.has(c)),
            )
            .map((i) => i.id),
        );
        return cojos.size ? { ...t, indices: t.indices.filter((i) => !cojos.has(i.id)) } : t;
      }),
    },
    nuevas: [
      ...nuevas.map((t) => t.id),
      ...(base.objetos ?? []).filter((o) => pedido('objeto', o.id, 'base')).map((o) => o.id),
    ],
  };
}

/**
 * Todo lo que hay en la base, sin nada de lo que solo está en el diagrama: para empezar uno nuevo.
 */
export const traerTodo = (motor: Motor, foto: FotoBase, diagrama: ContenidoDiagrama) =>
  traerDe(motor, { ...foto, deDiagrama: true }, diagrama);

const traerDe = (motor: Motor, foto: FotoBase, diagrama: ContenidoDiagrama) =>
  traer(motor, foto, diagrama, hallar(motor, foto, diagrama).map(idDe));
