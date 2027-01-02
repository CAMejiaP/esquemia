import {
  type AccionFk,
  type Area,
  accionesDe,
  type Campo,
  type ContenidoDiagrama,
  type Indice,
  type Nota,
  type OpcionesBase,
  opcionesBase,
  type Relacion,
  type Tabla,
} from './diagrama.ts';
import { tr, trNombre } from './idioma.ts';
import { renombrarEnTabla } from './renombrar.ts';
import { type MotorSql, tipoSqlDe } from './tipos.ts';
import { normalizarCampoMongo, ordenarArbol } from './tipos-mongo.ts';
import { campoPostgres, indicePostgres } from './tipos-postgres.ts';
import {
  conSuTipo,
  copiaDe,
  copiasDe,
  descendientes,
  esHeredado,
  heredar,
  normalizarTipos,
  tablasEnOrden,
} from './tipos-propios.ts';
import { renombrarEnObjetos } from './uso.ts';

/**
 * Cambios sobre un diagrama. Ninguna función modifica lo que recibe: devuelven un contenido nuevo,
 * y así deshacer consiste en volver al anterior.
 */

const LETRAS = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** `crypto.randomUUID` no existe en páginas sin HTTPS, y Esquemia puede instalarse sin él. */
export const crearId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => LETRAS[n % LETRAS.length]).join('');

export const sinAcentos = (texto: string) =>
  texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** MySQL compara casi todos los nombres sin distinguir mayúsculas; `clave` cambia esa regla. */
export function nombreLibre(
  base: string,
  usados: string[],
  clave = (nombre: string) => nombre.toLowerCase(),
): string {
  const ocupados = new Set(usados.map(clave));
  if (!ocupados.has(clave(base))) return base;
  let n = 2;
  while (ocupados.has(clave(`${base}_${n}`))) n++;
  return `${base}_${n}`;
}

export const nuevoCampo = (datos: Partial<Campo> = {}): Campo => ({
  id: crearId(),
  nombre: '',
  tipo: 'INT',
  parametros: '',
  valores: [],
  pk: false,
  nulo: true,
  unico: false,
  sinSigno: false,
  autoincremento: false,
  porDefecto: null,
  comentario: '',
  ...datos,
});

/** Con qué empieza lo que se crea en cada motor. */
interface Iniciales {
  id: Partial<Campo>;
  campo: Partial<Campo>;
  /** Una fecha con hora, y cómo se pide la de ahora. */
  momento: Partial<Campo> & { porDefecto: string };
}

const DE_MYSQL: Iniciales = {
  id: { sinSigno: true },
  campo: { tipo: 'VARCHAR', parametros: '255' },
  momento: { tipo: 'DATETIME', parametros: '', porDefecto: 'CURRENT_TIMESTAMP' },
};
const INICIALES: Record<MotorSql, Iniciales> = {
  mysql: DE_MYSQL,
  mariadb: DE_MYSQL,
  postgresql: {
    id: { tipo: 'bigint' },
    campo: { tipo: 'text' },
    momento: { tipo: 'timestamptz', porDefecto: 'now()' },
  },
  sqlserver: {
    id: { tipo: 'bigint' },
    campo: { tipo: 'nvarchar', parametros: '255' },
    momento: { tipo: 'datetime2', parametros: '', porDefecto: 'CURRENT_TIMESTAMP' },
  },
  oracle: {
    id: { tipo: 'NUMBER', parametros: '19' },
    campo: { tipo: 'VARCHAR2', parametros: '255' },
    momento: { tipo: 'TIMESTAMP', parametros: '', porDefecto: 'SYSTIMESTAMP' },
  },
  sqlite: {
    id: { tipo: 'INTEGER' },
    campo: { tipo: 'TEXT' },
    momento: { tipo: 'DATETIME', porDefecto: 'CURRENT_TIMESTAMP' },
  },
};
export const iniciales = (c: ContenidoDiagrama) => INICIALES[c.motor ?? 'mysql'];

const campoId = (c: ContenidoDiagrama) =>
  nuevoCampo({
    nombre: 'id',
    pk: true,
    nulo: false,
    autoincremento: true,
    ...iniciales(c).id,
  });

export const buscarTabla = (c: ContenidoDiagrama, id: string) => c.tablas.find((t) => t.id === id);

/** Quita lo que el tipo no admite y lo que contradice a otro atributo. */
function normalizarCampo(campo: Campo, motor: MotorSql | undefined, unicaClave = false): Campo {
  if (campo.mongo) return normalizarCampoMongo(campo);
  const tipo = tipoSqlDe(motor, campo.tipo);
  if (!tipo) return campo;
  const { lista, actualizar, propio, heredado } = campoPostgres(campo);
  // PostgreSQL no numera solo un campo con un tipo propio, aunque parta de un entero.
  const autoincremento = campo.autoincremento && !!tipo.entero && !lista && propio === undefined;
  return {
    ...campo,
    parametros:
      tipo.parametros === 'longitud' || tipo.parametros === 'precision' ? campo.parametros : '',
    valores: tipo.parametros === 'valores' ? campo.valores : [],
    sinSigno: campo.sinSigno && 'sinSigno' in tipo && !!tipo.sinSigno,
    autoincremento,
    nulo: campo.nulo && !campo.pk && !autoincremento,
    // Una clave primaria de un solo campo ya es única.
    unico: campo.unico && !unicaClave,
    porDefecto: autoincremento ? null : campo.porDefecto,
    ...(campo.postgres && {
      postgres: {
        lista,
        actualizar: actualizar && !lista && 'fecha' in tipo && !!tipo.fecha,
        ...(propio !== undefined && { propio }),
        ...(heredado !== undefined && { heredado }),
      },
    }),
  };
}

export const mismoTipo = (a: Campo, b: Campo) =>
  a.tipo === b.tipo &&
  a.parametros === b.parametros &&
  a.sinSigno === b.sinSigno &&
  a.valores.join('\0') === b.valores.join('\0') &&
  campoPostgres(a).lista === campoPostgres(b).lista &&
  campoPostgres(a).propio === campoPostgres(b).propio;

/** Lo que una clave foránea toma del campo al que apunta. */
export function tipoHeredado(clave: Campo, propio?: Campo): Partial<Campo> {
  const { tipo, parametros, sinSigno, valores } = clave;
  const { lista, propio: suTipo } = campoPostgres(clave);
  const { actualizar } = propio ? campoPostgres(propio) : { actualizar: false };
  return {
    tipo,
    parametros,
    sinSigno,
    valores,
    ...((clave.postgres || propio?.postgres) && {
      postgres: { lista, actualizar, ...(suTipo !== undefined && { propio: suTipo }) },
    }),
  };
}

/** Deja el diagrama coherente: una clave foránea siempre tiene el tipo del campo al que apunta. */
export function normalizar(entrada: ContenidoDiagrama): ContenidoDiagrama {
  const vistos = new Set<string>();
  const enPostgres = entrada.motor === 'postgresql';
  const tipos = entrada.tipos && normalizarTipos(entrada.tipos);
  const porTipo = new Map(tipos?.map((t) => [t.id, t]));
  const contenido = {
    ...entrada,
    ...(tipos && { tipos }),
    tablas: heredar(entrada.tablas, enPostgres).map((t) => {
      // Dos personas pueden mover a la vez los mismos campos a colecciones distintas.
      const suyos = t.campos.filter((c) => !vistos.has(c.id) && vistos.add(c.id));
      if (suyos.some((c) => c.mongo)) return { ...t, campos: ordenarArbol(suyos) };
      return suyos.length === t.campos.length ? t : { ...t, campos: suyos };
    }),
  };
  const campos = new Map<string, Campo>();
  const tablaDe = new Map<string, string>();
  for (const t of contenido.tablas) {
    const variasClaves = t.campos.filter((c) => c.pk).length > 1;
    for (const c of t.campos) {
      const suyo = enPostgres ? conSuTipo(c, porTipo) : c;
      campos.set(c.id, normalizarCampo(suyo, entrada.motor, c.pk && !variasClaves));
      tablaDe.set(c.id, t.id);
    }
  }

  const relaciones = contenido.relaciones.flatMap((r) => {
    const pares = r.pares.filter(
      (p) => tablaDe.get(p.origen) === r.origen && tablaDe.get(p.destino) === r.destino,
    );
    return pares.length ? [{ ...r, pares }] : [];
  });

  // El tipo puede pasar por varias relaciones seguidas. El tope evita dar vueltas en un ciclo.
  // Lo heredado es siempre como en la tabla madre, aunque también sea una clave foránea.
  const heredados = tablasEnOrden(contenido.tablas).flatMap((t) => t.campos.filter(esHeredado));
  const copiadas = new Map<string, Campo>();
  const claves = new Map(contenido.tablas.map((t) => [t.id, t.campos.filter((c) => c.pk).length]));
  let cambio = true;
  for (let i = 0; cambio && i <= relaciones.length + contenido.tablas.length; i++) {
    cambio = false;
    for (const { id } of heredados) {
      const hijo = campos.get(id);
      const madre = campos.get(hijo?.postgres?.heredado ?? '');
      if (!hijo || !madre || copiadas.get(id) === madre) continue;
      copiadas.set(id, madre);
      const unicaClave = hijo.pk && claves.get(tablaDe.get(id) ?? '') === 1;
      const igual = normalizarCampo(copiaDe(madre, hijo), entrada.motor, unicaClave);
      if (iguales(igual, hijo)) continue;
      campos.set(id, igual);
      cambio = true;
    }
    for (const par of relaciones.flatMap((r) => r.pares)) {
      const origen = campos.get(par.origen);
      const destino = campos.get(par.destino);
      if (!origen || !destino || origen === destino || mismoTipo(origen, destino)) continue;
      if (esHeredado(origen)) continue;
      campos.set(
        origen.id,
        normalizarCampo({ ...origen, ...tipoHeredado(destino, origen) }, entrada.motor),
      );
      cambio = true;
    }
  }
  // Un objeto que deja de serlo por su relación pierde lo que tenía dentro.
  const tablas = contenido.tablas.map((t) => {
    const propios = t.campos.map((c) => campos.get(c.id) ?? c);
    return propios.some((c) => c.mongo) ? ordenarArbol(propios) : propios;
  });
  if (tablas.some((propios, i) => propios.length !== contenido.tablas[i]?.campos.length)) {
    return normalizar({
      ...contenido,
      tablas: contenido.tablas.map((t, i) => ({ ...t, campos: tablas[i] ?? t.campos })),
    });
  }

  const acciones = accionesDe(entrada.motor);
  return {
    ...contenido,
    tablas: contenido.tablas.map((t, i) => {
      const propios = tablas[i] ?? t.campos;
      const ids = new Set(propios.map((c) => c.id));
      const indices = t.indices.map((x) => normalizarIndice(x, ids));
      const antes = entrada.tablas[i];
      const mismaHerencia = antes && iguales(antes.postgres, t.postgres);
      return conservar(mismaHerencia ? antes : t, propios, indices);
    }),
    relaciones: relaciones.map((r) => {
      const obligatoria = r.pares.some((p) => !campos.get(p.origen)?.nulo);
      const admitida = (lado: 'alBorrar' | 'alActualizar') => {
        const accion = obligatoria && r[lado] === 'SET NULL' ? 'RESTRICT' : r[lado];
        return acciones[lado].includes(accion) ? accion : 'NO ACTION';
      };
      return { ...r, alBorrar: admitida('alBorrar'), alActualizar: admitida('alActualizar') };
    }),
  };
}

/** Devuelve lo que no cambió sin copiarlo, para que el lienzo no vuelva a dibujarlo. */
function conservar(t: Tabla, campos: Campo[], indices: Indice[]): Tabla {
  const antes = new Map(t.campos.map((c) => [c.id, c]));
  const propios = campos.map((c) => {
    const viejo = antes.get(c.id);
    return viejo && iguales(viejo, c) ? viejo : c;
  });
  const sinCambios =
    propios.length === t.campos.length &&
    propios.every((c, i) => c === t.campos[i]) &&
    iguales(indices, t.indices);
  return sinCambios ? t : { ...t, campos: propios, indices };
}

export function iguales(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  const claves = Object.keys(a);
  return (
    claves.length === Object.keys(b).length &&
    claves.every((k) => iguales(a[k as keyof typeof a], b[k as keyof typeof b]))
  );
}

function normalizarIndice(i: Indice, ids: Set<string>): Indice {
  const campos = i.campos.filter((c) => ids.has(c));
  // Solo un índice B-tree puede impedir que algo se repita.
  if (i.postgres) return { ...i, campos, unico: i.unico && i.postgres.metodo === 'btree' };
  if (!i.mongo) return { ...i, campos };
  const { texto, idioma, caduca, descendentes } = i.mongo;
  return {
    ...i,
    campos,
    unico: i.unico && !texto,
    mongo: {
      texto,
      caduca: texto ? '' : caduca,
      descendentes: texto ? [] : descendentes.filter((c) => campos.includes(c)),
      ...(texto && idioma && { idioma }),
    },
  };
}

export const cambiarTablas = (c: ContenidoDiagrama, id: string, cambio: (t: Tabla) => Tabla) =>
  normalizar({ ...c, tablas: c.tablas.map((t) => (t.id === id ? cambio(t) : t)) });

export const cambiarBase = (
  c: ContenidoDiagrama,
  datos: Partial<OpcionesBase>,
): ContenidoDiagrama => ({ ...c, base: { ...opcionesBase(c), ...datos } });

// --- Tablas ---

export function crearTabla(c: ContenidoDiagrama, x: number, y: number, id = crearId()) {
  const tabla: Tabla = {
    id,
    nombre: nombreLibre(
      trNombre('tabla'),
      c.tablas.map((t) => t.nombre),
    ),
    x,
    y,
    color: 'verde',
    comentario: '',
    campos: [campoId(c)],
    indices: [],
    restricciones: [],
  };
  return { ...c, tablas: [...c.tablas, tabla] };
}

export function cambiarTabla(
  c: ContenidoDiagrama,
  id: string,
  datos: Partial<Omit<Tabla, 'id' | 'campos'>>,
  /** El nombre todavía se está escribiendo: al terminar hay que llamar a `terminarNombreTabla`. */
  { escribiendo = false } = {},
): ContenidoDiagrama {
  const viejo = c.tablas.find((t) => t.id === id)?.nombre;
  const cambiado = cambiarTablas(c, id, (t) => ({ ...t, ...datos }));
  return escribiendo || datos.nombre === undefined || !viejo
    ? cambiado
    : renombrarEnObjetos(cambiado, { tabla: id, viejo });
}

// --- Áreas y notas ---

type Caja = { x: number; y: number; ancho: number; alto: number };

export const crearArea = (c: ContenidoDiagrama, caja: Caja, id = crearId()): ContenidoDiagrama => ({
  ...c,
  areas: [...(c.areas ?? []), { id, nombre: tr('Área'), color: 'azul', ...caja }],
});

export const crearNota = (
  c: ContenidoDiagrama,
  x: number,
  y: number,
  id = crearId(),
): ContenidoDiagrama => ({
  ...c,
  notas: [...(c.notas ?? []), { id, texto: '', x, y, ancho: 220, alto: 120, color: 'amarillo' }],
});

/** Cambia un área o una nota; los datos que no tiene se ignoran. */
export const cambiarAdorno = (
  c: ContenidoDiagrama,
  id: string,
  datos: Partial<Omit<Area, 'id'> & Pick<Nota, 'texto'>>,
): ContenidoDiagrama => {
  const { nombre, texto, ...comunes } = datos;
  return {
    ...c,
    ...(c.areas && {
      areas: c.areas.map((a) =>
        a.id === id ? { ...a, ...comunes, nombre: nombre ?? a.nombre } : a,
      ),
    }),
    ...(c.notas && {
      notas: c.notas.map((n) => (n.id === id ? { ...n, ...comunes, texto: texto ?? n.texto } : n)),
    }),
  };
};

// --- Tablas, áreas y notas por igual ---

export function moverNodos(
  c: ContenidoDiagrama,
  posiciones: Record<string, { x: number; y: number }>,
): ContenidoDiagrama {
  const mover = <T extends { id: string }>(x: T): T => ({ ...x, ...posiciones[x.id] });
  return {
    ...c,
    tablas: c.tablas.map(mover),
    ...(c.areas && { areas: c.areas.map(mover) }),
    ...(c.notas && { notas: c.notas.map(mover) }),
    ...(c.objetos && { objetos: c.objetos.map(mover) }),
  };
}

/** Con una tabla se van sus relaciones; los campos que apuntaban a ella se conservan. */
export function borrarNodos(c: ContenidoDiagrama, ids: string[]): ContenidoDiagrama {
  const quedan = <T extends { id: string }>(lista: T[]) => lista.filter((x) => !ids.includes(x.id));
  return normalizar({
    ...c,
    tablas: quedan(c.tablas),
    ...(c.areas && { areas: quedan(c.areas) }),
    ...(c.notas && { notas: quedan(c.notas) }),
    ...(c.objetos && { objetos: quedan(c.objetos) }),
  });
}

// --- Campos ---

export const agregarCampo = (c: ContenidoDiagrama, tablaId: string, datos: Partial<Campo> = {}) => {
  // Las tablas que heredan de esta lo reciben: allá tampoco se puede repetir.
  const suyas = descendientes(c.tablas, tablaId);
  const usados = c.tablas.flatMap((t) => (suyas.has(t.id) ? t.campos.map((x) => x.nombre) : []));
  return cambiarTablas(c, tablaId, (t) => ({
    ...t,
    campos: [
      ...t.campos,
      nuevoCampo({
        ...iniciales(c).campo,
        ...datos,
        nombre: nombreLibre(datos.nombre ?? trNombre('campo'), usados),
      }),
    ],
  }));
};

/** En las tablas que heredan un campo, lo que lo usaba con su nombre anterior también cambia. */
const enHeredadas = (c: ContenidoDiagrama, campoId: string, viejo: string) =>
  copiasDe(c, campoId).reduce((x, { tabla, campo }) => {
    const cambiado = cambiarTablas(x, tabla, (t) => {
      const nuevo = t.campos.find((y) => y.id === campo)?.nombre ?? '';
      return renombrarEnTabla('postgresql', t, campo, viejo, nuevo);
    });
    return renombrarEnObjetos(cambiado, { tabla, campo, viejo });
  }, c);

/** Después de escribir el nombre de un campo: lo que lo usaba con el anterior usa ahora el nuevo. */
export function terminarNombre(
  c: ContenidoDiagrama,
  tablaId: string,
  campoId: string,
  viejo: string,
) {
  const cambiado = cambiarTablas(c, tablaId, (t) => {
    const nuevo = t.campos.find((x) => x.id === campoId)?.nombre ?? '';
    return renombrarEnTabla(c.motor ?? 'mysql', t, campoId, viejo, nuevo);
  });
  return enHeredadas(
    renombrarEnObjetos(cambiado, { tabla: tablaId, campo: campoId, viejo }),
    campoId,
    viejo,
  );
}

/** Lo mismo con el nombre de una tabla. */
export const terminarNombreTabla = (c: ContenidoDiagrama, tabla: string, viejo: string) =>
  renombrarEnObjetos(c, { tabla, viejo });

export function cambiarCampo(
  c: ContenidoDiagrama,
  tablaId: string,
  campoId: string,
  datos: Partial<Omit<Campo, 'id'>>,
  /** El nombre todavía se está escribiendo: al terminar hay que llamar a `terminarNombre`. */
  { escribiendo = false } = {},
) {
  const cambiada = (t: Tabla) => {
    const viejo = t.campos.find((x) => x.id === campoId)?.nombre ?? '';
    return escribiendo
      ? t
      : renombrarEnTabla(c.motor ?? 'mysql', t, campoId, viejo, datos.nombre ?? viejo);
  };
  const viejo = c.tablas
    .find((t) => t.id === tablaId)
    ?.campos.find((x) => x.id === campoId)?.nombre;
  const cambiado = cambiarTablas(c, tablaId, (t) => ({
    ...cambiada(t),
    campos: t.campos.map((campo) => {
      if (campo.id !== campoId) {
        // Salvo en PostgreSQL, se admite un solo campo autoincremental por tabla.
        return datos.autoincremento && c.motor !== 'postgresql'
          ? { ...campo, autoincremento: false }
          : campo;
      }
      const nuevo = { ...campo, ...datos };
      if (datos.tipo && !datos.postgres && campo.postgres?.propio !== undefined) {
        const { propio: _, ...resto } = campo.postgres;
        nuevo.postgres = resto;
        nuevo.valores = datos.valores ?? campo.valores;
      }
      if (datos.tipo && datos.tipo !== campo.tipo) {
        nuevo.parametros = datos.parametros ?? tipoSqlDe(c.motor, datos.tipo)?.inicial ?? '';
      }
      // El último cambio manda: aceptar NULL quita lo que lo impedía.
      if (datos.nulo) {
        nuevo.pk = false;
        nuevo.autoincremento = false;
      }
      return nuevo;
    }),
  }));
  return escribiendo || datos.nombre === undefined || !viejo
    ? cambiado
    : enHeredadas(
        renombrarEnObjetos(cambiado, { tabla: tablaId, campo: campoId, viejo }),
        campoId,
        viejo,
      );
}

export const borrarCampo = (c: ContenidoDiagrama, tablaId: string, campoId: string) =>
  cambiarTablas(c, tablaId, (t) => ({ ...t, campos: t.campos.filter((x) => x.id !== campoId) }));

export const moverCampo = (c: ContenidoDiagrama, tablaId: string, campoId: string, paso: 1 | -1) =>
  cambiarTablas(c, tablaId, (t) => {
    const campos = [...t.campos];
    const desde = campos.findIndex((x) => x.id === campoId);
    const hasta = desde + paso;
    const [campo] = campos.slice(desde, desde + 1);
    if (!campo || hasta < 0 || hasta >= campos.length) return t;
    campos.splice(desde, 1);
    campos.splice(hasta, 0, campo);
    return { ...t, campos };
  });

/** Si ya tiene los campos que pone `agregarFechas`, en cualquiera de los idiomas. */
export const tieneFechas = (t: Tabla): boolean =>
  [
    ['fecha_creacion', 'fecha_modificacion'],
    ['created_at', 'updated_at'],
  ].some((par) => par.every((nombre) => t.campos.some((c) => c.nombre === nombre)));

export function agregarFechas(c: ContenidoDiagrama, tablaId: string) {
  const { momento } = iniciales(c);
  const fecha = { ...momento, nulo: false };
  const deMysql = momento === DE_MYSQL.momento;
  return agregarCampo(
    agregarCampo(c, tablaId, { ...fecha, nombre: trNombre('fecha_creacion') }),
    tablaId,
    {
      ...fecha,
      nombre: trNombre('fecha_modificacion'),
      ...(deMysql
        ? { porDefecto: 'CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP' }
        : { postgres: { lista: false, actualizar: true } }),
    },
  );
}

// --- Índices ---

/** En MySQL y SQL Server cada tabla tiene los suyos. En los demás chocan con otro índice o con una tabla. */
export const nombresDeIndices = (c: ContenidoDiagrama, t: Tabla): string[] =>
  c.motor && !['mariadb', 'sqlserver'].includes(c.motor)
    ? c.tablas.flatMap((x) => [
        // En Oracle un índice sí puede llamarse como una tabla.
        ...(c.motor === 'oracle' ? [] : [x.nombre]),
        ...x.indices.map((i) => i.nombre),
      ])
    : t.indices.map((i) => i.nombre);

/** Un índice único parcial solo mira algunas filas, así que en las demás se puede repetir. */
export const evitaRepetidos = (i: Indice) => i.unico && !indicePostgres(i).donde.trim();

export function agregarIndice(c: ContenidoDiagrama, tablaId: string) {
  return cambiarTablas(c, tablaId, (t) => {
    const nombre = nombreLibre(`ix_${t.nombre}`, nombresDeIndices(c, t));
    return {
      ...t,
      indices: [...t.indices, { id: crearId(), nombre, campos: [], unico: false }],
    };
  });
}

export const cambiarIndice = (
  c: ContenidoDiagrama,
  tablaId: string,
  indiceId: string,
  datos: Partial<Omit<Indice, 'id'>>,
) =>
  cambiarTablas(c, tablaId, (t) => ({
    ...t,
    indices: t.indices.map((i) => (i.id === indiceId ? { ...i, ...datos } : i)),
  }));

// --- Relaciones ---

/** `uno-muchos`: cada fila de `uno` puede tener muchas de `otra`, que recibe la clave foránea. */
export type TipoRelacion = 'uno-muchos' | 'uno-uno' | 'muchos-muchos';

/** Agrega un `id` si la tabla no tiene clave primaria. */
export const agregarClave = (c: ContenidoDiagrama, tablaId: string) =>
  cambiarTablas(c, tablaId, (t) =>
    t.campos.some((x) => x.pk)
      ? t
      : {
          ...t,
          campos: [
            {
              ...campoId(c),
              nombre: nombreLibre(
                'id',
                t.campos.map((x) => x.nombre),
              ),
            },
            ...t.campos.map((x) =>
              c.motor === 'postgresql' ? x : { ...x, autoincremento: false },
            ),
          ],
        },
  );

/** Agrega a `hijaId` los campos que apuntan a la clave primaria de `padreId`. */
function agregarFk(
  c: ContenidoDiagrama,
  padreId: string,
  hijaId: string,
  datos: Partial<Campo>,
  acciones: Pick<Relacion, 'alBorrar' | 'alActualizar'>,
): ContenidoDiagrama {
  const padre = buscarTabla(c, padreId);
  const hija = buscarTabla(c, hijaId);
  if (!padre || !hija) return c;
  const nombres = hija.campos.map((x) => x.nombre);
  const pares: Relacion['pares'] = [];
  const nuevos = padre.campos
    .filter((x) => x.pk)
    .map((clave) => {
      const nombre = nombreLibre(`${padre.nombre}_${clave.nombre}`, nombres);
      nombres.push(nombre);
      const campo = nuevoCampo({ nombre, ...tipoHeredado(clave), ...datos });
      pares.push({ origen: campo.id, destino: clave.id });
      return campo;
    });
  return normalizar({
    ...c,
    tablas: c.tablas.map((t) => (t.id === hijaId ? { ...t, campos: [...t.campos, ...nuevos] } : t)),
    relaciones: [
      ...c.relaciones,
      { id: crearId(), origen: hijaId, destino: padreId, pares, ...acciones },
    ],
  });
}

/** SQL Server rechaza dos cambios en cascada que se crucen, y una clave casi nunca cambia. */
const alActualizar = (c: ContenidoDiagrama): AccionFk =>
  c.motor === 'sqlserver' ? 'NO ACTION' : 'CASCADE';

/** Relaciona dos tablas creando los campos necesarios, y la tabla intermedia si hace falta. */
export function relacionarTablas(
  contenido: ContenidoDiagrama,
  tipo: TipoRelacion,
  unoId: string,
  otraId: string,
): ContenidoDiagrama {
  let c = agregarClave(contenido, unoId);
  if (tipo !== 'muchos-muchos') {
    c = agregarFk(
      c,
      unoId,
      otraId,
      { nulo: false },
      { alBorrar: 'RESTRICT', alActualizar: alActualizar(c) },
    );
    const relacion = c.relaciones.at(-1);
    return tipo === 'uno-uno' && relacion ? marcarUnica(c, relacion.id, true) : c;
  }

  c = agregarClave(c, otraId);
  const una = buscarTabla(c, unoId);
  const otra = buscarTabla(c, otraId);
  if (!una || !otra) return contenido;
  const id = crearId();
  // Queda debajo y entre las dos, para no tapar ninguna.
  c = crearTabla(c, (una.x + otra.x) / 2, Math.max(una.y, otra.y) + 240, id);
  c = {
    ...c,
    tablas: c.tablas.map((t) =>
      t.id === id
        ? {
            ...t,
            nombre: nombreLibre(
              `${una.nombre}_${otra.nombre}`,
              c.tablas.map((x) => x.nombre),
            ),
            color: 'gris',
            campos: [],
          }
        : t,
    ),
  };
  const clave = { pk: true, nulo: false };
  const acciones = { alBorrar: 'CASCADE', alActualizar: alActualizar(c) } as const;
  c = agregarFk(c, unoId, id, clave, acciones);
  return agregarFk(c, otraId, id, clave, acciones);
}

export const esClave = (t: Tabla, campo: Campo) =>
  campo.unico || (campo.pk && t.campos.filter((x) => x.pk).length === 1);

/**
 * Relaciona dos campos que ya existen. Uno debe ser clave primaria o único: ese es el destino, y el
 * otro toma su tipo. Devuelve `null` si no se puede.
 */
export function relacionarCampos(
  c: ContenidoDiagrama,
  a: { tabla: string; campo: string },
  b: { tabla: string; campo: string },
): ContenidoDiagrama | null {
  const buscar = (x: typeof a) => {
    const tabla = buscarTabla(c, x.tabla);
    const campo = tabla?.campos.find((y) => y.id === x.campo);
    return tabla && campo ? { tabla, campo, clave: esClave(tabla, campo) } : null;
  };
  const [desde, hasta] = [buscar(a), buscar(b)];
  if (!desde || !hasta || desde.campo.id === hasta.campo.id) return null;
  if (!desde.clave && !hasta.clave) return null;
  const [origen, destino] = hasta.clave ? [desde, hasta] : [hasta, desde];
  const repetida = c.relaciones.some((r) =>
    r.pares.some((p) => p.origen === origen.campo.id && p.destino === destino.campo.id),
  );
  const inversa = c.relaciones.some((r) =>
    r.pares.some((p) => p.origen === destino.campo.id && p.destino === origen.campo.id),
  );
  if (repetida || inversa || origen.campo.tipo === 'object') return null;
  const relacion: Relacion = {
    id: crearId(),
    origen: origen.tabla.id,
    destino: destino.tabla.id,
    pares: [{ origen: origen.campo.id, destino: destino.campo.id }],
    alBorrar: 'RESTRICT',
    alActualizar: alActualizar(c),
  };
  const libre = cambiarCampo(c, origen.tabla.id, origen.campo.id, { autoincremento: false });
  return normalizar({ ...libre, relaciones: [...libre.relaciones, relacion] });
}

const camposOrigen = (c: ContenidoDiagrama, r: Relacion) => {
  const ids = new Set(r.pares.map((p) => p.origen));
  return buscarTabla(c, r.origen)?.campos.filter((x) => ids.has(x.id)) ?? [];
};

const mismosCampos = (a: string[], b: string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

/** Es de uno a uno cuando la clave foránea no se puede repetir. */
export function esUnica(c: ContenidoDiagrama, r: Relacion): boolean {
  const tabla = buscarTabla(c, r.origen);
  if (!tabla) return false;
  const ids = r.pares.map((p) => p.origen);
  const pk = tabla.campos.filter((x) => x.pk).map((x) => x.id);
  return (
    camposOrigen(c, r).some((x) => x.unico) ||
    mismosCampos(pk, ids) ||
    tabla.indices.some((i) => evitaRepetidos(i) && mismosCampos(i.campos, ids))
  );
}

/** Si la clave foránea es la clave primaria, no hay forma de que se repita. */
export function puedeRepetirse(c: ContenidoDiagrama, r: Relacion): boolean {
  const pk = buscarTabla(c, r.origen)?.campos.filter((x) => x.pk) ?? [];
  return !mismosCampos(
    pk.map((x) => x.id),
    r.pares.map((p) => p.origen),
  );
}

export function marcarUnica(c: ContenidoDiagrama, relacionId: string, unica: boolean) {
  const r = c.relaciones.find((x) => x.id === relacionId);
  if (!r) return c;
  return marcarCamposUnicos(
    c,
    r.origen,
    r.pares.map((p) => p.origen),
    unica,
  );
}

/** Una clave foránea solo puede apuntar a algo que no se repita. */
export function marcarDestinoUnico(c: ContenidoDiagrama, relacionId: string) {
  const r = c.relaciones.find((x) => x.id === relacionId);
  if (!r) return c;
  return marcarCamposUnicos(
    c,
    r.destino,
    r.pares.map((p) => p.destino),
    true,
  );
}

function marcarCamposUnicos(c: ContenidoDiagrama, tablaId: string, ids: string[], unica: boolean) {
  return cambiarTablas(c, tablaId, (t) => {
    const indices = t.indices.filter((i) => !(evitaRepetidos(i) && mismosCampos(i.campos, ids)));
    if (unica && ids.length > 1) {
      const nombre = nombreLibre(`uq_${t.nombre}`, nombresDeIndices(c, { ...t, indices }));
      return {
        ...t,
        indices: [...indices, { id: crearId(), nombre, campos: ids, unico: true }],
      };
    }
    return {
      ...t,
      indices,
      campos: t.campos.map((x) => (ids.includes(x.id) ? { ...x, unico: unica } : x)),
    };
  });
}

export const esObligatoria = (c: ContenidoDiagrama, r: Relacion) =>
  camposOrigen(c, r).every((x) => !x.nulo);

/** Una clave foránea que es parte de la clave primaria no puede quedar vacía. */
export const puedeSerOpcional = (c: ContenidoDiagrama, r: Relacion) =>
  camposOrigen(c, r).every((x) => !x.pk);

export function marcarObligatoria(c: ContenidoDiagrama, relacionId: string, obligatoria: boolean) {
  const r = c.relaciones.find((x) => x.id === relacionId);
  if (!r || (!obligatoria && !puedeSerOpcional(c, r))) return c;
  const ids = r.pares.map((p) => p.origen);
  return cambiarTablas(c, r.origen, (t) => ({
    ...t,
    campos: t.campos.map((x) => (ids.includes(x.id) ? { ...x, nulo: !obligatoria } : x)),
  }));
}

export function cambiarAcciones(
  c: ContenidoDiagrama,
  relacionId: string,
  datos: Partial<Pick<Relacion, 'alBorrar' | 'alActualizar'>>,
) {
  // SET NULL solo tiene sentido si la clave foránea puede quedar vacía.
  const base = Object.values(datos).includes('SET NULL')
    ? marcarObligatoria(c, relacionId, false)
    : c;
  return normalizar({
    ...base,
    relaciones: base.relaciones.map((r) => (r.id === relacionId ? { ...r, ...datos } : r)),
  });
}

/** Los campos se conservan: pueden tener otro uso. */
export const borrarRelacion = (c: ContenidoDiagrama, relacionId: string): ContenidoDiagrama =>
  normalizar({ ...c, relaciones: c.relaciones.filter((r) => r.id !== relacionId) });

/** Al revisar se piden una vez por tabla, y un diagrama no cambia: siempre se hace otro. */
const foraneasDe = new WeakMap<ContenidoDiagrama, Map<string, string>>();

/** Campos que forman parte de alguna clave foránea, con el campo al que apuntan. */
export function clavesForaneas(c: ContenidoDiagrama): Map<string, string> {
  const listas = foraneasDe.get(c);
  if (listas) return listas;
  const nombres = new Map(
    c.tablas.flatMap((t) => t.campos.map((x) => [x.id, `${t.nombre}.${x.nombre}`] as const)),
  );
  const foraneas = new Map(
    c.relaciones.flatMap((r) =>
      r.pares.map((p) => [p.origen, nombres.get(p.destino) ?? ''] as const),
    ),
  );
  foraneasDe.set(c, foraneas);
  return foraneas;
}
