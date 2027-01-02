import {
  type Campo,
  type ClaseTipo,
  type ContenidoDiagrama,
  cabeLoHeredado,
  type ParteTipo,
  type Tabla,
  type TipoPropio,
} from './diagrama.ts';
import { trNombre } from './idioma.ts';
import { crearId, nombreLibre, normalizar } from './operaciones.ts';
import { campoPostgres, tipoPostgres } from './tipos-postgres.ts';

/** Los tipos que alguien crea en PostgreSQL, y lo que una tabla hereda de otra. */

/** Con qué se guarda un campo de ese tipo. Lo demás de Esquemia solo mira esto. */
export function comoCampo(t: TipoPropio): Pick<Campo, 'tipo' | 'parametros' | 'valores'> {
  if (t.clase === 'lista') return { tipo: 'enum', parametros: '', valores: t.valores };
  if (t.clase === 'regla') return { tipo: t.tipo, parametros: t.parametros, valores: [] };
  if (t.clase === 'grupo') return { tipo: 'compuesto', parametros: '', valores: [] };
  return { tipo: 'otro', parametros: t.parametros, valores: [] };
}

/** Cómo se llama en la base el tipo propio de un campo, o nulo si no usa uno. */
export function nombreDeTipo(c: ContenidoDiagrama, campo: Campo | ParteTipo): string | null {
  const t = tipoPropioDe(c, campo);
  if (!t) return null;
  const lista = 'lista' in campo ? campo.lista : campoPostgres(campo).lista;
  return `${nombreConParametros(t)}${lista ? '[]' : ''}`;
}

export const nombreConParametros = (t: TipoPropio) =>
  `${t.nombre}${t.clase === 'otro' && t.parametros ? `(${t.parametros})` : ''}`;

export const tipoPropioDe = (c: ContenidoDiagrama, campo: Campo | ParteTipo) => {
  const id = 'postgres' in campo ? campo.postgres?.propio : (campo as ParteTipo).propio;
  return id === undefined ? undefined : c.tipos?.find((t) => t.id === id);
};

/** Cada tipo detrás de los que usa. Un grupo que se contiene a sí mismo no se puede crear. */
export function tiposEnOrden(tipos: TipoPropio[]): TipoPropio[] {
  const porId = new Map(tipos.map((t) => [t.id, t]));
  const orden = new Set<TipoPropio>();
  const abiertos = new Set<string>();
  const poner = (t: TipoPropio) => {
    if (orden.has(t) || abiertos.has(t.id)) return;
    abiertos.add(t.id);
    for (const p of t.clase === 'grupo' ? t.campos : []) {
      const usado = porId.get(p.propio ?? '');
      if (usado) poner(usado);
    }
    orden.add(t);
  };
  for (const t of tipos) poner(t);
  return [...orden];
}

/** Los tipos que ese no puede llevar dentro, porque ya lo llevan a él. */
export function contienenA(tipos: TipoPropio[], id: string): Set<string> {
  const malos = new Set([id]);
  for (let antes = 0; antes !== malos.size; ) {
    antes = malos.size;
    for (const t of tipos) {
      if (t.clase === 'grupo' && t.campos.some((p) => p.propio && malos.has(p.propio))) {
        malos.add(t.id);
      }
    }
  }
  return malos;
}

/** Deja los tipos coherentes: ninguno usa uno que ya no está, ni se contiene a sí mismo. */
export function normalizarTipos(tipos: TipoPropio[]): TipoPropio[] {
  if (!tipos.some((t) => t.campos.some((p) => p.propio !== undefined))) return tipos;
  const porId = new Map(tipos.map((t) => [t.id, t]));
  const hechos = new Map<string, TipoPropio>();
  const abiertos = new Set<string>();
  const hacer = (t: TipoPropio) => {
    abiertos.add(t.id);
    const campos = t.campos.map((p): ParteTipo => {
      if (p.propio === undefined) return p;
      const usado = porId.get(p.propio);
      // Uno que todavía está abierto lleva dentro a este: sería un círculo.
      if (usado && !abiertos.has(p.propio)) {
        if (!hechos.has(p.propio)) hacer(usado);
        const { tipo, parametros } = comoCampo(usado);
        return p.tipo === tipo && p.parametros === parametros ? p : { ...p, tipo, parametros };
      }
      const { propio: _, ...suelta } = p;
      return tipoPostgres(p.tipo)?.oculto || p.tipo === 'enum'
        ? { ...suelta, tipo: 'text', parametros: '' }
        : suelta;
    });
    abiertos.delete(t.id);
    hechos.set(t.id, campos.every((p, i) => p === t.campos[i]) ? t : { ...t, campos });
  };
  for (const t of tipos) if (!hechos.has(t.id)) hacer(t);
  const listos = tipos.map((t) => hechos.get(t.id) ?? t);
  return listos.every((t, i) => t === tipos[i]) ? tipos : listos;
}

/** El campo, guardado como diga ahora su tipo propio. Si ya no está, se queda con lo que tenía. */
export function conSuTipo(campo: Campo, tipos: Map<string, TipoPropio>): Campo {
  const propio = campo.postgres?.propio;
  if (propio === undefined) {
    return campo.postgres && tipoPostgres(campo.tipo)?.oculto ? { ...campo, tipo: 'text' } : campo;
  }
  const t = tipos.get(propio);
  if (t) return { ...campo, ...comoCampo(t) };
  const { propio: _, ...resto } = campoPostgres(campo);
  const oculto = tipoPostgres(campo.tipo)?.oculto;
  return { ...campo, ...(oculto && { tipo: 'text' }), postgres: resto };
}

// --- Herencia ---

/** Siempre el mismo para el mismo campo: así todos los que editan a la vez ven los mismos ids. */
function idHeredado(tabla: string, madre: string, usados: Set<string>): string {
  for (let n = 0; ; n++) {
    let [a, b, c] = [0x811c9dc5, 0x41c6ce57 + n, 0x9e3779b9];
    for (const letra of `${tabla}/${madre}/${n}`) {
      const x = letra.codePointAt(0) ?? 0;
      a = Math.imul(a ^ x, 0x01000193);
      b = Math.imul(b ^ x, 0x5f356495);
      c = Math.imul(c ^ x, 0x85ebca6b) ^ (c >>> 13);
    }
    const id = `h${[a, b, c].map((x) => (x >>> 0).toString(36).padStart(7, '0')).join('')}`;
    if (!usados.has(id)) return id;
  }
}

export const madresDe = (t: Tabla): string[] => t.postgres?.hereda ?? [];
export const esHeredado = (c: Campo) => c.postgres?.heredado !== undefined;

/** Cada tabla detrás de aquellas de las que hereda. Conserva el orden de las demás. */
export function tablasEnOrden(tablas: Tabla[]): Tabla[] {
  if (!tablas.some((t) => t.postgres)) return tablas;
  const porId = new Map(tablas.map((t) => [t.id, t]));
  const orden = new Set<Tabla>();
  const abiertas = new Set<string>();
  const poner = (t: Tabla) => {
    if (orden.has(t) || abiertas.has(t.id)) return;
    abiertas.add(t.id);
    for (const id of madresDe(t)) {
      const madre = porId.get(id);
      if (madre) poner(madre);
    }
    orden.add(t);
  };
  for (const t of tablas) poner(t);
  return [...orden];
}

/** Las tablas de las que hereda, directamente o por otra. */
export function todasSusMadres(tablas: Tabla[], t: Tabla): Tabla[] {
  const suyas = new Set<Tabla>();
  const agregar = (x: Tabla) => {
    for (const id of madresDe(x)) {
      const madre = tablas.find((y) => y.id === id);
      if (madre && madre.id !== t.id) suyas.add(madre);
    }
  };
  agregar(t);
  // La lista crece mientras se recorre: así entran también las madres de sus madres.
  for (const madre of suyas) agregar(madre);
  return [...suyas];
}

/** La tabla y todas las que heredan de ella, directamente o por otra. */
export function descendientes(tablas: Tabla[], id: string): Set<string> {
  const suyas = new Set([id]);
  for (let antes = 0; antes !== suyas.size; ) {
    antes = suyas.size;
    for (const t of tablas) if (madresDe(t).some((m) => suyas.has(m))) suyas.add(t.id);
  }
  return suyas;
}

/** El campo como lo tiene la madre. Las claves y numerarse solo no se heredan: cada tabla lo dice. */
export const copiaDe = (
  madre: Campo,
  propio: Pick<Campo, 'id' | 'pk' | 'unico' | 'autoincremento'>,
): Campo => ({
  ...madre,
  id: propio.id,
  pk: propio.pk,
  unico: propio.unico,
  autoincremento: propio.autoincremento,
  postgres: { ...campoPostgres(madre), heredado: madre.id },
});

/** Pone en cada tabla los campos que hereda, y quita los que su madre ya no tiene. */
export function heredar(tablas: Tabla[], enPostgres: boolean): Tabla[] {
  if (!tablas.some((t) => t.postgres || t.campos.some(esHeredado))) return tablas;
  // Copiarlos podría agotar la memoria. Así como está, el diagrama no se puede guardar.
  if (enPostgres && !cabeLoHeredado(tablas)) return tablas;
  const hechas = new Map<string, Tabla>();
  const ids = new Set(tablas.flatMap((t) => t.campos.map((c) => c.id)));
  for (const t of tablasEnOrden(tablas)) {
    const pide = [...new Set(madresDe(t))];
    // Una madre que todavía no está hecha hereda de esta: sería un círculo.
    const madres = enPostgres ? pide.flatMap((id) => hechas.get(id) ?? []) : [];
    const heredados: Campo[] = [];
    const deMadres = new Set(madres.flatMap((x) => x.campos.map((c) => c.id)));
    const usados = new Set<string>();
    const nombres = new Set<string>();
    for (const m of madres.flatMap((x) => x.campos)) {
      if (nombres.has(m.nombre)) continue;
      nombres.add(m.nombre);
      const suyo =
        t.campos.find((c) => c.postgres?.heredado === m.id && !usados.has(c.id)) ??
        t.campos.find(
          // También el que venía de otra madre que ya no lo tiene: la base no lo quita.
          (c) =>
            c.nombre === m.nombre &&
            m.nombre &&
            !usados.has(c.id) &&
            (!esHeredado(c) || !deMadres.has(c.postgres?.heredado ?? '')),
        );
      const id = suyo?.id ?? idHeredado(t.id, m.id, ids);
      ids.add(id);
      usados.add(id);
      heredados.push(copiaDe(m, suyo ?? { ...m, id }));
    }
    // Si se borró la madre, sus campos se quedan aquí como propios.
    const huerfana = madres.length < pide.length || !pide.length;
    const propios = t.campos.flatMap((c) => {
      if (usados.has(c.id)) return [];
      if (!esHeredado(c)) return [c];
      if (!huerfana) return [];
      const { heredado: _, ...resto } = campoPostgres(c);
      return [{ ...c, postgres: resto }];
    });
    const { postgres: _, ...sinHerencia } = t;
    hechas.set(t.id, {
      ...sinHerencia,
      ...(madres.length && { postgres: { hereda: madres.map((m) => m.id) } }),
      campos: [...heredados, ...propios],
    });
  }
  return tablas.map((t) => hechas.get(t.id) ?? t);
}

/** Un campo y sus copias en las tablas que lo heredan, cada uno con su tabla. */
export function copiasDe(
  c: ContenidoDiagrama,
  campoId: string,
): { tabla: string; campo: string }[] {
  const suyos = new Set([campoId]);
  return tablasEnOrden(c.tablas).flatMap((t) =>
    t.campos.flatMap((x) => {
      if (!suyos.has(x.postgres?.heredado ?? '')) return [];
      suyos.add(x.id);
      return [{ tabla: t.id, campo: x.id }];
    }),
  );
}

/** De qué tablas puede heredar: ni de sí misma ni de sus hijas. */
export function madresPosibles(c: ContenidoDiagrama, tablaId: string): Tabla[] {
  const t = c.tablas.find((x) => x.id === tablaId);
  if (!t) return [];
  const suyas = descendientes(c.tablas, tablaId);
  return c.tablas.filter((x) => !suyas.has(x.id) && !madresDe(t).includes(x.id));
}

/** El campo con el mismo nombre y otro tipo que impide heredar de esa tabla, si lo hay. */
export const campoQueImpide = (t: Tabla, madre: Tabla): Campo | undefined =>
  t.campos.find((c) =>
    madre.campos.some((m) => m.nombre === c.nombre && !seGuardanIgual(m, c) && c.nombre),
  );

const seGuardanIgual = (a: Campo, b: Campo) =>
  a.tipo === b.tipo &&
  a.parametros === b.parametros &&
  a.valores.join('\0') === b.valores.join('\0') &&
  campoPostgres(a).lista === campoPostgres(b).lista &&
  campoPostgres(a).propio === campoPostgres(b).propio;

const conMadres = (c: ContenidoDiagrama, tablaId: string, cambio: (t: Tabla) => Tabla) =>
  normalizar({ ...c, tablas: c.tablas.map((t) => (t.id === tablaId ? cambio(t) : t)) });

export const agregarMadre = (c: ContenidoDiagrama, tablaId: string, madre: string) =>
  madresPosibles(c, tablaId).some((t) => t.id === madre)
    ? conMadres(c, tablaId, (t) => ({ ...t, postgres: { hereda: [...madresDe(t), madre] } }))
    : c;

/** Deja de heredar de una tabla. Los campos que venían de ella se van. */
export const quitarMadre = (c: ContenidoDiagrama, tablaId: string, madre: string) =>
  conMadres(c, tablaId, (t) => {
    const { postgres: _, ...resto } = t;
    const hereda = madresDe(t).filter((id) => id !== madre);
    const suyos = new Set(c.tablas.find((x) => x.id === madre)?.campos.map((x) => x.id));
    return {
      ...resto,
      ...(hereda.length && { postgres: { hereda } }),
      campos: t.campos.filter((x) => !suyos.has(x.postgres?.heredado ?? '')),
    };
  });

// --- Tipos ---

const NOMBRE_TIPO = { lista: 'estado', grupo: 'direccion', regla: 'correo', otro: 'tipo' } as const;

export const nuevoTipo = (datos: Partial<TipoPropio> = {}): TipoPropio => ({
  id: crearId(),
  clase: 'lista',
  nombre: '',
  comentario: '',
  valores: [],
  campos: [],
  tipo: 'text',
  parametros: '',
  regla: '',
  ...datos,
});

export const nuevaParte = (datos: Partial<ParteTipo> = {}): ParteTipo => ({
  id: crearId(),
  nombre: '',
  tipo: 'text',
  parametros: '',
  lista: false,
  ...datos,
});

/** Un tipo no se puede llamar como otro ni como una tabla: cada tabla crea el suyo. */
export const nombresDeTipos = (c: ContenidoDiagrama): string[] => [
  ...(c.tipos ?? []).map((t) => t.nombre),
  ...c.tablas.map((t) => t.nombre),
];

export function crearTipo(
  c: ContenidoDiagrama,
  clase: ClaseTipo,
  id = crearId(),
): ContenidoDiagrama {
  const nombre = nombreLibre(trNombre(NOMBRE_TIPO[clase]), nombresDeTipos(c));
  const campos = clase === 'grupo' ? [nuevaParte({ nombre: trNombre('campo') })] : [];
  return { ...c, tipos: [...(c.tipos ?? []), nuevoTipo({ id, clase, nombre, campos })] };
}

export const cambiarTipo = (
  c: ContenidoDiagrama,
  id: string,
  datos: Partial<Omit<TipoPropio, 'id' | 'clase'>>,
): ContenidoDiagrama =>
  normalizar({ ...c, tipos: (c.tipos ?? []).map((t) => (t.id === id ? { ...t, ...datos } : t)) });

export interface UsoTipo {
  tabla?: Tabla;
  tipo?: TipoPropio;
  campo: Campo | ParteTipo;
}

/** Los campos que usan un tipo, sin repetir los que otra tabla hereda. */
export const usosDeTipo = (c: ContenidoDiagrama, id: string): UsoTipo[] => [
  ...c.tablas.flatMap((tabla) =>
    tabla.campos.flatMap((campo) =>
      campo.postgres?.propio === id && !esHeredado(campo) ? [{ tabla, campo }] : [],
    ),
  ),
  ...(c.tipos ?? []).flatMap((tipo) =>
    tipo.campos.flatMap((campo) => (campo.propio === id ? [{ tipo, campo }] : [])),
  ),
];

export function borrarTipo(c: ContenidoDiagrama, id: string): ContenidoDiagrama {
  const { tipos = [], ...resto } = c;
  const quedan = tipos.filter((t) => t.id !== id);
  return normalizar(quedan.length ? { ...resto, tipos: quedan } : resto);
}

/** Las extensiones que hay que instalar para los tipos que se usan. */
export function extensionesDe(c: ContenidoDiagrama): string[] {
  const usados = [
    ...c.tablas.flatMap((t) => t.campos.map((x) => x.tipo)),
    ...(c.tipos ?? []).flatMap((t) => [
      ...(t.clase === 'regla' ? [t.tipo] : []),
      ...(t.clase === 'grupo' ? t.campos.map((p) => p.tipo) : []),
    ]),
  ];
  return [...new Set(usados.flatMap((x) => tipoPostgres(x)?.extension ?? []))].sort();
}
