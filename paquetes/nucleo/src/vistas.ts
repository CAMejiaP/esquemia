import type {
  Armado,
  Campo,
  ContenidoDiagrama,
  Objeto,
  Relacion,
  Resumen,
  Tabla,
} from './diagrama.ts';
import { trNombre } from './idioma.ts';
import { Codigo, escribirValor, type Valor } from './mongo.ts';
import type { Motor } from './motor.ts';
import { crearId, nombreLibre } from './operaciones.ts';
import { NOMBRAR } from './renombrar.ts';
import type { MotorSql } from './tipos.ts';
import { rutaCampo } from './tipos-mongo.ts';
import { campoPostgres } from './tipos-postgres.ts';

/** Vistas hechas con el ratón: qué tablas se pueden sumar, y la consulta que resulta. */

export const EN_SQL: Record<Resumen, string> = {
  contar: 'COUNT',
  sumar: 'SUM',
  promedio: 'AVG',
  minimo: 'MIN',
  maximo: 'MAX',
};

/** Con qué empieza el nombre de una columna que guarda un resumen. */
const PREFIJOS: Record<Resumen, string> = {
  contar: 'cantidad',
  sumar: 'total',
  promedio: 'promedio',
  minimo: 'minimo',
  maximo: 'maximo',
};

const ESPACIAL = '^(GEOMETRY|POINT|LINESTRING|POLYGON)$';
/** Los tipos con los que cada motor rechaza un resumen o agrupar, comprobado en bases reales. */
const SIN_RESUMEN: Partial<
  Record<Motor, Partial<Record<'sumar' | 'comparar' | 'contar' | 'agrupar', RegExp>>>
> = {
  mysql: { sumar: new RegExp(ESPACIAL), comparar: new RegExp(ESPACIAL) },
  mariadb: { sumar: new RegExp(`${ESPACIAL}|^(UUID|INET6)$`) },
  postgresql: {
    sumar:
      /^(text|varchar|char|enum|timestamp|timestamptz|date|boolean|uuid|jsonb?|\w+range|inet|cidr|macaddr|bytea|bit|varbit|tsvector|point)$/,
    comparar: /^(boolean|uuid|jsonb?|\w+range|macaddr|bit|varbit|tsvector|point)$/,
    agrupar: /^(json|point)$/,
  },
  sqlserver: {
    sumar:
      /^(n?varchar|n?char|enum|date|time|datetime2?|datetimeoffset|bit|uniqueidentifier|json|varbinary|binary|xml|geography|geometry)$/,
    comparar: /^(bit|xml|geography|geometry)$/,
    agrupar: /^(xml|geography|geometry)$/,
  },
  oracle: {
    sumar: /^(N?CLOB|DATE|TIMESTAMP.*|JSON|RAW|BLOB|XMLTYPE)$/,
    comparar: /^(N?CLOB|JSON|BLOB|XMLTYPE)$/,
    contar: /^(N?CLOB|JSON|BLOB)$/,
    agrupar: /^(N?CLOB|JSON|BLOB|XMLTYPE)$/,
  },
};

/** Si el motor puede resumir ese campo así, o agrupar por él. */
export function admiteResumen(motor: Motor, c: Campo, que: Resumen | 'agrupar'): boolean {
  const clase =
    que === 'promedio' ? 'sumar' : que === 'minimo' || que === 'maximo' ? 'comparar' : que;
  if (clase === 'sumar' && campoPostgres(c).lista) return false;
  return !SIN_RESUMEN[motor]?.[clase]?.test(c.tipo);
}

const buscar = (c: ContenidoDiagrama, id: string) => c.tablas.find((t) => t.id === id);

const otroLado = (r: Relacion, dentro: Set<string>): string | null => {
  if (dentro.has(r.origen) === dentro.has(r.destino)) return null;
  return dentro.has(r.origen) ? r.destino : r.origen;
};

export interface Union {
  relacion: Relacion;
  /** La tabla que se suma. */
  tabla: Tabla;
  todas: boolean;
}

/** Las uniones que siguen siendo posibles, en orden: cada una parte de una tabla que ya está. */
export function unionesDe(c: ContenidoDiagrama, a: Armado): Union[] {
  const dentro = new Set([a.tabla]);
  const uniones: Union[] = [];
  for (const u of a.uniones) {
    const relacion = c.relaciones.find((r) => r.id === u.id);
    const tabla = relacion && buscar(c, otroLado(relacion, dentro) ?? '');
    if (!tabla) continue;
    dentro.add(tabla.id);
    uniones.push({ relacion, tabla, todas: u.todas });
  }
  return uniones;
}

export function tablasDeVista(c: ContenidoDiagrama, a: Armado): Tabla[] {
  const base = buscar(c, a.tabla);
  return base ? [base, ...unionesDe(c, a).map((u) => u.tabla)] : [];
}

/** Las relaciones con las que se puede sumar otra tabla a la vista. */
export function unionesPosibles(c: ContenidoDiagrama, a: Armado): Omit<Union, 'todas'>[] {
  const dentro = new Set(tablasDeVista(c, a).map((t) => t.id));
  return c.relaciones.flatMap((relacion) => {
    const tabla = buscar(c, otroLado(relacion, dentro) ?? '');
    return tabla ? [{ relacion, tabla }] : [];
  });
}

/** Si al sumar una tabla conviene conservar las filas sin pareja: pasa cuando puede no haberla. */
export function puedeFaltarPareja(c: ContenidoDiagrama, r: Relacion, sumada: string): boolean {
  if (sumada === r.origen) return true;
  const campos = buscar(c, r.origen)?.campos ?? [];
  return r.pares.some((p) => campos.find((x) => x.id === p.origen)?.nulo);
}

export interface Columna {
  id: string;
  nombre: string;
  tabla: Tabla;
  campo: Tabla['campos'][number];
  resumen: Resumen | null;
}

export function columnasDe(c: ContenidoDiagrama, a: Armado): Columna[] {
  const tablas = tablasDeVista(c, a);
  return a.campos.flatMap(({ id, campo: cual, alias, resumen }) => {
    for (const tabla of tablas) {
      const campo = tabla.campos.find((x) => x.id === cual);
      if (campo) return [{ id, nombre: alias.trim() || campo.nombre, tabla, campo, resumen }];
    }
    return [];
  });
}

/** El nombre de una columna nueva, si el del campo ya está ocupado o si guarda un resumen. */
export function aliasLibre(
  c: ContenidoDiagrama,
  a: Armado,
  tabla: Tabla,
  campo: string,
  resumen: Resumen | null = null,
  propia = '',
): string {
  const usados = columnasDe(c, a)
    .filter((x) => x.id !== propia)
    .map((x) => x.nombre);
  if (resumen) return nombreLibre(`${trNombre(PREFIJOS[resumen])}_${campo}`, usados);
  const repetido = usados.some((x) => x.toLowerCase() === campo.toLowerCase());
  return repetido ? nombreLibre(`${tabla.nombre}_${campo}`, usados) : '';
}

/** La consulta de una vista armada, sin el CREATE VIEW. Vacía si le falta lo mínimo. */
export function consultaDe(motor: MotorSql, c: ContenidoDiagrama, a: Armado): string {
  const nombrar = NOMBRAR[motor];
  const base = buscar(c, a.tabla);
  const columnas = columnasDe(c, a);
  if (!base || !columnas.length) return '';
  const deCampo = (t: Tabla, id: string) =>
    `${nombrar(t.nombre)}.${nombrar(t.campos.find((x) => x.id === id)?.nombre ?? '')}`;
  const lineas = columnas.map((x) => {
    const campo = deCampo(x.tabla, x.campo.id);
    const valor = x.resumen ? `${EN_SQL[x.resumen]}(${campo})` : campo;
    return x.resumen || x.nombre !== x.campo.nombre ? `${valor} AS ${nombrar(x.nombre)}` : valor;
  });
  const uniones = unionesDe(c, a).map(({ relacion: r, tabla, todas }) => {
    const origen = buscar(c, r.origen) as Tabla;
    const destino = buscar(c, r.destino) as Tabla;
    const pares = r.pares.map(
      (p) => `${deCampo(destino, p.destino)} = ${deCampo(origen, p.origen)}`,
    );
    return `${todas ? 'LEFT JOIN' : 'JOIN'} ${nombrar(tabla.nombre)} ON ${pares.join(' AND ')}`;
  });
  const sueltas = columnas.filter((x) => !x.resumen);
  const agrupar = sueltas.length < columnas.length && sueltas.length > 0;
  return [
    `SELECT\n  ${lineas.join(',\n  ')}`,
    `FROM ${nombrar(base.nombre)}`,
    ...uniones,
    a.donde.trim() && `WHERE ${a.donde.trim()}`,
    agrupar &&
      `GROUP BY ${[...new Set(sueltas.map((x) => deCampo(x.tabla, x.campo.id)))].join(', ')}`,
  ]
    .filter(Boolean)
    .join('\n');
}

const EN_MONGO: Record<Resumen, (campo: string) => Valor> = {
  contar: (campo) => ({
    $sum: { $cond: [{ $gt: [campo, new Codigo('null')] }, 1, 0] },
  }),
  sumar: (campo) => ({ $sum: campo }),
  promedio: (campo) => ({ $avg: campo }),
  minimo: (campo) => ({ $min: campo }),
  maximo: (campo) => ({ $max: campo }),
};

/** Los pasos de una vista armada de MongoDB. Vacíos si le falta lo mínimo. */
export function pasosDe(c: ContenidoDiagrama, a: Armado): Valor[] {
  const base = buscar(c, a.tabla);
  const columnas = columnasDe(c, a);
  if (!base || !columnas.length) return [];
  const pasos: Valor[] = [];
  // Cada colección sumada queda dentro del documento, con un nombre que no choque con sus campos.
  const lugar = new Map([[base.id, '']]);
  const usados = base.campos.map((x) => x.nombre);
  const ruta = (t: Tabla, id: string) => {
    const campo = t.campos.find((x) => x.id === id);
    return `${lugar.get(t.id) ?? ''}${campo ? rutaCampo(t.campos, campo) : ''}`;
  };
  for (const { relacion: r, tabla, todas } of unionesDe(c, a)) {
    const como = nombreLibre(tabla.nombre.replace(/[.$]/g, '_') || 'otra', usados);
    usados.push(como);
    const [par] = r.pares;
    if (!par) continue;
    const llega = tabla.id === r.origen;
    const propia = buscar(c, llega ? r.destino : r.origen) as Tabla;
    const local = ruta(propia, llega ? par.destino : par.origen);
    const ajeno = tabla.campos.find((x) => x.id === (llega ? par.origen : par.destino));
    lugar.set(tabla.id, `${como}.`);
    pasos.push(
      {
        $lookup: {
          from: tabla.nombre,
          localField: local,
          foreignField: ajeno ? rutaCampo(tabla.campos, ajeno) : '',
          as: como,
        },
      },
      { $unwind: todas ? { path: `$${como}`, preserveNullAndEmptyArrays: true } : `$${como}` },
    );
  }
  const valor = (x: Columna) => `$${ruta(x.tabla, x.campo.id)}`;
  const conId = columnas.some((x) => x.nombre === '_id');
  if (!columnas.some((x) => x.resumen)) {
    pasos.push({
      $project: {
        ...(!conId && { _id: 0 }),
        ...Object.fromEntries(columnas.map((x) => [x.nombre, valor(x)])),
      },
    });
    return pasos;
  }
  const grupo = columnas.filter((x) => !x.resumen);
  // Dentro de `$group` los nombres no pueden llevar puntos: se numeran, y vuelven al final.
  const claves = new Map(columnas.map((x, i) => [x.id, `c${i}`]));
  const clave = (x: Columna) => claves.get(x.id) ?? '';
  pasos.push(
    {
      $group: {
        _id: grupo.length
          ? Object.fromEntries(grupo.map((x) => [clave(x), valor(x)]))
          : new Codigo('null'),
        ...Object.fromEntries(
          columnas.flatMap((x) => (x.resumen ? [[clave(x), EN_MONGO[x.resumen](valor(x))]] : [])),
        ),
      },
    },
    {
      $project: {
        ...(!conId && { _id: 0 }),
        ...Object.fromEntries(
          columnas.map((x) => [x.nombre, x.resumen ? `$${clave(x)}` : `$_id.${clave(x)}`]),
        ),
      },
    },
  );
  return pasos;
}

/** Lo que se ve de una vista armada en el editor: una consulta, o los pasos de MongoDB. */
export function textoArmado(motor: Motor, c: ContenidoDiagrama, a: Armado): string {
  if (motor !== 'mongodb') return consultaDe(motor, c, a);
  const pasos = pasosDe(c, a);
  return pasos.length ? escribirValor(pasos) : '';
}

/** Una vista nueva sobre una tabla, con todos sus campos. */
export function armadoInicial(c: ContenidoDiagrama, tabla: string): Armado {
  const campos = buscar(c, tabla)?.campos.filter((x) => !x.mongo?.padre) ?? [];
  return {
    tabla,
    uniones: [],
    campos: campos.map((x) => ({ id: crearId(), campo: x.id, alias: '', resumen: null })),
    donde: '',
  };
}

const SIN_VISTA: Objeto[] = [];
/** Las vistas del diagrama. Lo demás no se dibuja. */
export const vistasDe = (c: ContenidoDiagrama) =>
  (c.objetos ?? SIN_VISTA).filter((o) => o.clase === 'vista');
