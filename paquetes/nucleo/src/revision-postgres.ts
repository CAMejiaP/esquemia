import {
  type Campo,
  type ContenidoDiagrama,
  type Indice,
  opcionesBase,
  type Tabla,
} from './diagrama.ts';
import {
  agregarClave,
  cambiarBase,
  cambiarCampo,
  cambiarIndice,
  cambiarTabla,
  clavesForaneas,
  nombreLibre,
  nombresDeIndices,
  sinAcentos,
} from './operaciones.ts';
import {
  BYTES_NOMBRE,
  bytesDe,
  defectoPostgres,
  expresionCerradaPostgres,
  RESERVADAS,
  sinTextos,
} from './postgres.ts';
import { type Problema, repetidos } from './problema.ts';
import { revisarRelacion } from './revision-mysql.ts';
import { admiteIndice, campoPostgres, indicePostgres, tipoPostgres } from './tipos-postgres.ts';

const LARGO_MAXIMO: Record<string, [number, number]> = {
  varchar: [1, 10485760],
  char: [1, 10485760],
  bit: [1, 83886080],
  varbit: [1, 83886080],
  timestamptz: [0, 6],
  timestamp: [0, 6],
  time: [0, 6],
};

/** Nombres que PostgreSQL usa en todas las tablas. */
const DEL_SISTEMA = new Set(['tableoid', 'xmin', 'cmin', 'xmax', 'cmax', 'ctid']);

/** Palabras que pueden aparecer en una condición sin ser el nombre de un campo. */
const PALABRAS = new Set(
  `and or not in is null isnull notnull like ilike similar to between symmetric asymmetric true
  false unknown distinct from any some all array escape case when then else end as cast collate at
  time zone interval date timestamp timestamptz precision double varying character char varchar text
  numeric decimal integer int bigint smallint real float boolean bool uuid json jsonb bytea bit inet
  cidr macaddr point tsvector tsquery with without local year month day hour minute second epoch dow
  isodow doy week quarter century decade millennium isoyear microseconds milliseconds timezone for
  leading trailing both placing row normalized nfc nfd nfkc nfkd document object scalar value keys
  unique operator overlaps current_date current_time current_timestamp localtime localtimestamp
  current_user session_user user current_role`.split(/\s+/),
);

/** Un CHECK solo mira su propia fila. */
const FUERA_DE_LA_FILA =
  /\b(?:(select)\b|(count|sum|avg|min|max|array_agg|string_agg|bool_and|bool_or)\s*\()/i;

/** La condición de un índice tiene que dar siempre el mismo resultado. */
const VARIABLE =
  /\b(?:(now|clock_timestamp|statement_timestamp|transaction_timestamp|timeofday|random|gen_random_uuid|uuidv4|uuidv7|to_char|to_timestamp)\s*\(|(current_date|current_time|current_timestamp|localtime|localtimestamp|current_user|session_user|current_role|user)\b)/i;

/** Nombres que una condición usa como campos. Sin comillas, PostgreSQL los pasa a minúsculas. */
function camposUsados(expresion: string): string[] {
  const citados: string[] = [];
  const limpia = sinTextos(expresion, (nombre) => `"${citados.push(nombre) - 1}"`)
    .replace(/\bcollate\s+(?:"\d+"|\w+)/gi, ' ')
    .replace(/::\s*(?:"\d+"|\w+)/g, ' ');
  const nombres: string[] = [];
  for (const m of limpia.matchAll(
    /"(\d+)"(?!\s*[.(])|(?<![\p{L}\p{N}_$"])([\p{L}_][\p{L}\p{N}_$]*)(?!['\p{L}\p{N}_$]|\s*[.(])/gu,
  )) {
    if (m[1]) nombres.push(citados[Number(m[1])] ?? '');
    else if (m[2]) {
      const nombre = m[2].replace(/[A-Z]+/g, (x) => x.toLowerCase());
      if (!PALABRAS.has(nombre)) nombres.push(nombre);
    }
  }
  return nombres;
}

function problemaNombre(nombre: string): string | null {
  if (!nombre) return 'no tiene nombre';
  if (nombre.includes('\0')) return 'tiene símbolos que PostgreSQL no admite';
  if (bytesDe(nombre) > BYTES_NOMBRE) {
    return `tiene un nombre de más de ${BYTES_NOMBRE} letras, contando doble las que llevan acento`;
  }
  return null;
}

function revisarParametros(c: Campo): string | null {
  const tipo = tipoPostgres(c.tipo);
  if (!tipo) return 'no es un tipo de PostgreSQL';
  if (tipo.parametros === 'valores') {
    if (!c.valores.length) return 'necesita al menos un valor permitido';
    const largo = c.valores.find((v) => bytesDe(v) > BYTES_NOMBRE);
    return largo ? `admite valores de hasta ${BYTES_NOMBRE} letras, y ${largo} es más largo` : null;
  }
  if (c.valores.length) return 'no admite una lista de valores';
  if (!c.parametros) return null;
  if (c.tipo === 'numeric') {
    const [, p, e = '0'] = /^(\d+)(?:,(\d+))?$/.exec(c.parametros) ?? [];
    return p && +p >= 1 && +p <= 1000 && +e <= +p
      ? null
      : 'necesita una precisión de 1 a 1000, y no más decimales que la precisión';
  }
  const limites = LARGO_MAXIMO[c.tipo];
  if (!limites || !/^\d+$/.test(c.parametros)) return `no admite (${c.parametros})`;
  const [minimo, maximo] = limites;
  const n = Number(c.parametros);
  return n >= minimo && n <= maximo ? null : `admite de ${minimo} a ${maximo}`;
}

/** Busca lo que haría fallar el script en PostgreSQL 15 a 19, y da algunos consejos. */
export function revisarPostgres(contenido: ContenidoDiagrama): Problema[] {
  const problemas: Problema[] = [];
  const { tablas, relaciones } = contenido;
  const base = opcionesBase(contenido);
  const agregar = (p: Problema) => problemas.push(p);

  if (base.crear) {
    const problema = /^pg_/.test(base.nombre)
      ? 'no puede empezar con pg_, que es de PostgreSQL'
      : problemaNombre(base.nombre);
    if (problema) {
      agregar({
        nivel: 'error',
        mensaje: `El esquema ${problema}.`,
        arreglo: {
          etiqueta: 'No crear un esquema en el script',
          aplicar: (c) => cambiarBase(c, { crear: false }),
        },
      });
    }
  }

  // PostgreSQL les pone nombre a las claves y secuencias de cada tabla: una posterior no puede usarlo.
  const automaticos = new Set<string>();
  const vistas = new Set<string>();
  for (const t of tablas) {
    if (t.nombre && (vistas.has(t.nombre) || automaticos.has(t.nombre))) {
      const nombre = nombreLibre(t.nombre, [...tablas.map((x) => x.nombre), ...automaticos]);
      agregar({
        nivel: 'error',
        mensaje: vistas.has(t.nombre)
          ? `Hay más de una tabla llamada ${t.nombre}.`
          : `La tabla ${t.nombre} se llama como una clave o secuencia de otra tabla.`,
        tabla: t.id,
        arreglo: {
          etiqueta: `Llamarla ${nombre}`,
          aplicar: (c) => cambiarTabla(c, t.id, { nombre }),
        },
      });
    }
    vistas.add(t.nombre);
    if (t.campos.some((c) => c.pk)) automaticos.add(`${t.nombre}_pkey`);
    for (const c of t.campos) {
      if (c.unico) automaticos.add(`${t.nombre}_${c.nombre}_key`);
      if (c.autoincremento) automaticos.add(`${t.nombre}_${c.nombre}_seq`);
    }
  }

  for (const t of tablas) revisarTabla(contenido, t, agregar);

  const ocupados = new Set([...vistas, ...automaticos]);
  for (const t of tablas) {
    for (const i of t.indices) {
      if (i.nombre && ocupados.has(i.nombre)) {
        const nombre = nombreLibre(i.nombre, [...nombresDeIndices(contenido, t), ...automaticos]);
        agregar({
          nivel: 'error',
          mensaje: `${t.nombre}: el nombre del índice ${i.nombre} ya lo usa una tabla, una clave u otro índice. En PostgreSQL no se puede repetir en todo el esquema.`,
          tabla: t.id,
          arreglo: {
            etiqueta: `Llamarlo ${nombre}`,
            aplicar: (c) => cambiarIndice(c, t.id, i.id, { nombre }),
          },
        });
      }
      ocupados.add(i.nombre);
    }
  }

  for (const r of relaciones) revisarRelacion(contenido, r, agregar);

  return problemas.sort((a, b) => Number(a.nivel === 'aviso') - Number(b.nivel === 'aviso'));
}

/** Nombres válidos que obligan a escribir comillas en cada consulta. */
function avisarNombre(
  nombre: string,
  de: string,
  usados: string[],
  renombrar: (c: ContenidoDiagrama, nombre: string) => ContenidoDiagrama,
): Pick<Problema, 'nivel' | 'mensaje' | 'arreglo'> | null {
  if (RESERVADAS.has(nombre)) {
    return {
      nivel: 'aviso',
      mensaje: `${de} se llama como una palabra reservada de PostgreSQL. En cada consulta tendrás que escribir "${nombre}", con comillas.`,
    };
  }
  if (!/[A-Z\s-]/.test(nombre)) return null;
  const limpio = nombreLibre(
    nombre
      .replace(/([a-z\d])([A-Z])/g, '$1_$2')
      .trim()
      .replace(/[\s-]+/g, '_')
      .toLowerCase(),
    usados.filter((x) => x !== nombre),
  );
  return {
    nivel: 'aviso',
    mensaje: `${de} lleva mayúsculas, espacios o guiones. En cada consulta tendrás que escribir "${nombre}", con comillas.`,
    ...(/^[\p{Ll}_][\p{Ll}\d_]*$/u.test(limpio) && {
      arreglo: { etiqueta: `Llamarlo ${limpio}`, aplicar: (c) => renombrar(c, limpio) },
    }),
  };
}

function revisarTabla(
  contenido: ContenidoDiagrama,
  t: Tabla,
  agregar: (p: Problema) => void,
): void {
  const tabla = t.nombre || 'Sin nombre';
  const error = (mensaje: string, extra: Partial<Problema> = {}) =>
    agregar({ nivel: 'error', mensaje, tabla: t.id, ...extra });
  const arreglarCampo = (c: Campo, etiqueta: string, datos: Partial<Campo>) => ({
    etiqueta,
    aplicar: (x: ContenidoDiagrama) => cambiarCampo(x, t.id, c.id, datos),
  });

  const problema = problemaNombre(t.nombre);
  if (problema) error(`Una tabla ${problema}${t.nombre && `: ${t.nombre}`}.`);
  const aviso = avisarNombre(
    t.nombre,
    `La tabla ${tabla}`,
    contenido.tablas.map((x) => x.nombre),
    (c, nombre) => cambiarTabla(c, t.id, { nombre }),
  );
  if (aviso) agregar({ ...aviso, tabla: t.id });
  if (!t.campos.some((c) => c.pk)) {
    agregar({
      nivel: 'aviso',
      mensaje: `${tabla} no tiene clave primaria.`,
      tabla: t.id,
      arreglo: { etiqueta: 'Agregar una', aplicar: (c) => agregarClave(c, t.id) },
    });
  }

  const nombres = t.campos.map((x) => x.nombre);
  for (const c of repetidos(t.campos, (c) => c.nombre)) {
    const nombre = nombreLibre(c.nombre, nombres);
    error(`${tabla} tiene más de un campo llamado ${c.nombre}.`, {
      campo: c.id,
      arreglo: arreglarCampo(c, `Llamarlo ${nombre}`, { nombre }),
    });
  }

  const foraneas = clavesForaneas(contenido);
  for (const c of t.campos) {
    const lugar = `${tabla}.${c.nombre || 'sin nombre'}`;
    const enNombre = DEL_SISTEMA.has(c.nombre)
      ? 'se llama como uno que PostgreSQL agrega a todas las tablas'
      : problemaNombre(c.nombre);
    if (enNombre) error(`${lugar}: el campo ${enNombre}.`, { campo: c.id });
    const aviso = avisarNombre(c.nombre, `El campo ${lugar}`, nombres, (x, nombre) =>
      cambiarCampo(x, t.id, c.id, { nombre }),
    );
    if (aviso) agregar({ ...aviso, tabla: t.id, campo: c.id });

    const enTipo = revisarParametros(c);
    if (enTipo) {
      const inicial = tipoPostgres(c.tipo)?.inicial;
      error(`${lugar}: ${c.tipo} ${enTipo}.`, {
        campo: c.id,
        // El tipo de una clave foránea lo pone el campo al que apunta: se arregla allí.
        ...(inicial &&
          !foraneas.has(c.id) && {
            arreglo: arreglarCampo(c, `Usar ${c.tipo}(${inicial})`, { parametros: inicial }),
          }),
      });
      continue;
    }
    const iguales = repetidos(c.valores, (x) => x);
    if (iguales.length && !foraneas.has(c.id)) {
      error(`${lugar}: el valor ${iguales[0]} está repetido.`, {
        campo: c.id,
        arreglo: arreglarCampo(c, 'Quitar los repetidos', { valores: [...new Set(c.valores)] }),
      });
    }
    const defecto = defectoPostgres(c);
    if ('error' in defecto) {
      error(`${lugar}: el valor por defecto ${c.porDefecto} no sirve, ${defecto.error}.`, {
        campo: c.id,
        arreglo: arreglarCampo(c, 'Quitar el valor por defecto', { porDefecto: null }),
      });
    }
  }

  revisarIndices(t, error, agregar);

  for (const r of repetidos(t.restricciones, (r) => r.nombre)) {
    error(`${tabla} tiene más de una restricción llamada ${r.nombre}.`, {
      arreglo: {
        etiqueta: 'Quitarle el nombre',
        aplicar: (c) =>
          cambiarTabla(c, t.id, {
            restricciones: t.restricciones.map((x) => (x.id === r.id ? { ...x, nombre: '' } : x)),
          }),
      },
    });
  }
  for (const r of t.restricciones) {
    const nombre = `${tabla}: la restricción ${r.nombre || r.expresion}`;
    const enNombre = r.nombre && problemaNombre(r.nombre);
    if (enNombre) error(`${nombre} ${enNombre}.`);
    if (!r.expresion.trim()) {
      error(`${tabla}: una restricción no tiene condición.`, {
        arreglo: {
          etiqueta: 'Borrar la restricción',
          aplicar: (c) =>
            cambiarTabla(c, t.id, { restricciones: t.restricciones.filter((x) => x.id !== r.id) }),
        },
      });
      continue;
    }
    for (const mensaje of revisarCondicion(t, r.expresion)) error(`${nombre} ${mensaje}.`);
  }
}

/** Lo que tiene mal la condición de un CHECK o de un índice parcial. */
function revisarCondicion(t: Tabla, expresion: string): string[] {
  if (!expresionCerradaPostgres(expresion)) {
    return ["tiene paréntesis o comillas sin cerrar, un comentario, o un texto como E'…' o $$…$$"];
  }
  const fuera = FUERA_DE_LA_FILA.exec(sinTextos(expresion));
  if (fuera) {
    return [`usa ${(fuera[1] ?? fuera[2] ?? '').toUpperCase()}, y solo puede mirar su propia fila`];
  }
  return [...new Set(camposUsados(expresion))].flatMap((usado) => {
    if (t.campos.some((c) => c.nombre === usado)) return [];
    const parecido = t.campos.find((c) => sinAcentos(c.nombre) === sinAcentos(usado));
    return [
      parecido
        ? `usa ${usado}, y el campo se llama ${parecido.nombre}: escríbelo como "${parecido.nombre}", con comillas`
        : `usa ${usado}, que no es un campo de la tabla`,
    ];
  });
}

const NOMBRE_METODO = { btree: 'B-tree', gin: 'GIN', gist: 'GiST' } as const;

function revisarIndices(
  t: Tabla,
  error: (mensaje: string, extra?: Partial<Problema>) => void,
  agregar: (p: Problema) => void,
): void {
  const tabla = t.nombre || 'Sin nombre';
  const suyos = (ids: string[]) => ids.flatMap((id) => t.campos.find((c) => c.id === id) ?? []);
  const comoTipo = (c: Campo) => `${c.tipo}${campoPostgres(c).lista ? '[]' : ''}`;
  const borrar = (i: Indice) => ({
    etiqueta: 'Borrar el índice',
    aplicar: (c: ContenidoDiagrama) =>
      cambiarTabla(c, t.id, { indices: t.indices.filter((x) => x.id !== i.id) }),
  });

  const pk = t.campos.filter((c) => c.pk);
  const claves = [
    { nombre: 'la clave primaria', campos: pk },
    ...t.campos.filter((c) => c.unico).map((c) => ({ nombre: 'un campo único', campos: [c] })),
  ];
  for (const { nombre, campos } of claves) {
    const malo = campos.find((c) => tipoPostgres(c.tipo) && !admiteIndice(c, 'btree'));
    if (malo) {
      error(
        `${tabla}.${malo.nombre}: un campo ${comoTipo(malo)} no puede ser ${nombre}, porque PostgreSQL no sabe comparar sus valores.`,
        { campo: malo.id },
      );
    }
    if (campos.length > 32) error(`${tabla}: ${nombre} tiene más de 32 campos.`);
  }

  t.indices.forEach((i, n) => {
    const nombre = `${tabla}: el índice ${i.nombre || 'sin nombre'}`;
    const { metodo, donde } = indicePostgres(i);
    const enNombre = problemaNombre(i.nombre);
    if (enNombre) error(`${tabla}: un índice ${enNombre}.`);
    if (!i.campos.length) {
      error(`${nombre} no tiene campos.`, { arreglo: borrar(i) });
      return;
    }
    if (i.campos.length > 32) error(`${nombre} tiene más de 32 campos.`);
    if (donde.trim()) {
      for (const mensaje of revisarCondicion(t, donde)) error(`${nombre} ${mensaje}.`);
      const [variable] = VARIABLE.exec(sinTextos(donde)) ?? [];
      if (variable) {
        error(
          `${nombre} usa ${variable.replace(/\s*\($/, '()')} en su condición, que no siempre da el mismo resultado.`,
        );
      }
    }
    const campos = suyos(i.campos);
    const cambiarMetodo = (nuevo: typeof metodo) => ({
      etiqueta: `Cambiarlo a ${NOMBRE_METODO[nuevo]}`,
      aplicar: (c: ContenidoDiagrama) =>
        cambiarIndice(c, t.id, i.id, { postgres: { metodo: nuevo, donde } }),
    });
    const alternativa = (['btree', 'gin', 'gist'] as const).find((m) =>
      campos.every((c) => admiteIndice(c, m)),
    );
    const malo = campos.find((c) => tipoPostgres(c.tipo) && !admiteIndice(c, metodo));
    if (malo) {
      error(
        `${nombre} es ${NOMBRE_METODO[metodo]}, que no sirve para ${malo.nombre} porque es ${comoTipo(malo)}.`,
        { campo: malo.id, ...(alternativa && { arreglo: cambiarMetodo(alternativa) }) },
      );
      return;
    }
    const especial = campos.every((c) => admiteIndice(c, 'gin'));
    if (metodo === 'btree' && especial && !i.unico) {
      agregar({
        nivel: 'aviso',
        mensaje: `${nombre} es B-tree, que solo encuentra valores idénticos. Para buscar dentro de ${campos[0]?.nombre} usa GIN.`,
        tabla: t.id,
        arreglo: cambiarMetodo('gin'),
      });
    }
    const mismos = (x: string[]) => x.join() === i.campos.join();
    const repetido =
      metodo === 'btree' && !donde.trim() && !i.unico
        ? claves.some((x) => mismos(x.campos.map((c) => c.id))) ||
          t.indices.some((x, m) => {
            const suyo = indicePostgres(x);
            const simple = suyo.metodo === 'btree' && !suyo.donde.trim();
            return x !== i && simple && mismos(x.campos) && (x.unico || m < n);
          })
        : false;
    if (repetido) {
      agregar({
        nivel: 'aviso',
        mensaje: `${nombre} sobra, porque una clave u otro índice ya cubre los mismos campos.`,
        tabla: t.id,
        arreglo: borrar(i),
      });
    }
  });
}
