import {
  type Campo,
  type ContenidoDiagrama,
  type Indice,
  opcionesBase,
  type Tabla,
} from './diagrama.ts';
import { tr } from './idioma.ts';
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
import { revisarSetDefault, revisarTipos } from './revision-tipos.ts';
import { admiteIndice, campoPostgres, indicePostgres, tipoPostgres } from './tipos-postgres.ts';
import { esHeredado } from './tipos-propios.ts';

const LARGO_MAXIMO: Record<string, [number, number]> = {
  varchar: [1, 10485760],
  char: [1, 10485760],
  bit: [1, 83886080],
  varbit: [1, 83886080],
  timestamptz: [0, 6],
  timestamp: [0, 6],
  time: [0, 6],
  timetz: [0, 6],
  vector: [1, 16000],
  halfvec: [1, 16000],
  sparsevec: [1, 1_000_000_000],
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
export const FUERA_DE_LA_FILA =
  /\b(?:(select)\b|(count|sum|avg|min|max|array_agg|string_agg|bool_and|bool_or)\s*\()/i;

/** La condición de un índice tiene que dar siempre el mismo resultado. */
const VARIABLE =
  /\b(?:(now|clock_timestamp|statement_timestamp|transaction_timestamp|timeofday|random|gen_random_uuid|uuidv4|uuidv7|to_char|to_timestamp)\s*\(|(current_date|current_time|current_timestamp|localtime|localtimestamp|current_user|session_user|current_role|user)\b)/i;

/** Nombres que una condición usa como campos. Sin comillas, PostgreSQL los pasa a minúsculas. */
export function camposUsados(expresion: string): string[] {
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

export function problemaNombre(nombre: string): string | null {
  if (!nombre) return tr('no tiene nombre');
  if (nombre.includes('\0')) return tr('tiene símbolos que PostgreSQL no admite');
  if (bytesDe(nombre) > BYTES_NOMBRE) {
    return tr('tiene un nombre de más de {maximo} letras, contando doble las que llevan acento', {
      maximo: BYTES_NOMBRE,
    });
  }
  return null;
}

/** Lo que tienen mal los valores de una lista cerrada. */
export function revisarValores(valores: string[]): string | null {
  if (!valores.length) return tr('necesita al menos un valor permitido');
  const largo = valores.find((v) => bytesDe(v) > BYTES_NOMBRE);
  return largo
    ? tr('admite valores de hasta {maximo} letras, y {largo} es más largo', {
        maximo: BYTES_NOMBRE,
        largo,
      })
    : null;
}

export function revisarParametros(
  c: Pick<Campo, 'tipo' | 'parametros' | 'valores'>,
): string | null {
  const tipo = tipoPostgres(c.tipo);
  if (!tipo) return tr('no es un tipo de PostgreSQL');
  if (tipo.parametros === 'valores') return revisarValores(c.valores);
  if (c.valores.length) return tr('no admite una lista de valores');
  if (!c.parametros) return null;
  if (c.tipo === 'numeric') {
    const [, p, e = '0'] = /^(\d+)(?:,(\d+))?$/.exec(c.parametros) ?? [];
    return p && +p >= 1 && +p <= 1000 && +e <= +p
      ? null
      : tr('necesita una precisión de 1 a 1000, y no más decimales que la precisión');
  }
  const limites = LARGO_MAXIMO[c.tipo];
  if (!limites || !/^\d+$/.test(c.parametros))
    return tr('no admite ({parametros})', { parametros: c.parametros });
  const [minimo, maximo] = limites;
  const n = Number(c.parametros);
  return n >= minimo && n <= maximo
    ? null
    : tr('admite de {minimo} a {maximo}', { minimo, maximo });
}

/** Busca lo que haría fallar el script en PostgreSQL 15 a 19, y da algunos consejos. */
export function revisarPostgres(contenido: ContenidoDiagrama): Problema[] {
  const problemas: Problema[] = [];
  const { tablas, relaciones } = contenido;
  const base = opcionesBase(contenido);
  const agregar = (p: Problema) => problemas.push(p);

  if (base.crear) {
    const problema = /^pg_/.test(base.nombre)
      ? tr('no puede empezar con pg_, que es de PostgreSQL')
      : problemaNombre(base.nombre);
    if (problema) {
      agregar({
        nivel: 'error',
        mensaje: tr('El esquema {problema}.', { problema }),
        arreglo: {
          etiqueta: tr('No crear un esquema en el script'),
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
          ? tr('Hay más de una tabla llamada {nombre}.', { nombre: t.nombre })
          : tr('La tabla {nombre} se llama como una clave o secuencia de otra tabla.', {
              nombre: t.nombre,
            }),
        tabla: t.id,
        arreglo: {
          etiqueta: tr('Llamarla {nombre}', { nombre }),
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
  revisarTipos(contenido, agregar);

  const ocupados = new Set([...vistas, ...automaticos]);
  for (const t of tablas) {
    for (const i of t.indices) {
      if (i.nombre && ocupados.has(i.nombre)) {
        const nombre = nombreLibre(i.nombre, [...nombresDeIndices(contenido, t), ...automaticos]);
        agregar({
          nivel: 'error',
          mensaje: tr(
            '{nombre}: el nombre del índice {iNombre} ya lo usa una tabla, una clave u otro índice. En PostgreSQL no se puede repetir en todo el esquema.',
            { nombre: t.nombre, iNombre: i.nombre },
          ),
          tabla: t.id,
          arreglo: {
            etiqueta: tr('Llamarlo {nombre}', { nombre }),
            aplicar: (c) => cambiarIndice(c, t.id, i.id, { nombre }),
          },
        });
      }
      ocupados.add(i.nombre);
    }
  }

  for (const r of relaciones) revisarRelacion(contenido, r, agregar);
  revisarSetDefault(contenido, agregar);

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
      mensaje: tr(
        '{de} se llama como una palabra reservada de PostgreSQL. En cada consulta tendrás que escribir "{nombre}", con comillas.',
        { de, nombre },
      ),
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
    mensaje: tr(
      '{de} lleva mayúsculas, espacios o guiones. En cada consulta tendrás que escribir "{nombre}", con comillas.',
      { de, nombre },
    ),
    ...(/^[\p{Ll}_][\p{Ll}\d_]*$/u.test(limpio) && {
      arreglo: {
        etiqueta: tr('Llamarlo {limpio}', { limpio }),
        aplicar: (c) => renombrar(c, limpio),
      },
    }),
  };
}

function revisarTabla(
  contenido: ContenidoDiagrama,
  t: Tabla,
  agregar: (p: Problema) => void,
): void {
  const tabla = t.nombre || tr('Sin nombre');
  const error = (mensaje: string, extra: Partial<Problema> = {}) =>
    agregar({ nivel: 'error', mensaje, tabla: t.id, ...extra });
  const arreglarCampo = (c: Campo, etiqueta: string, datos: Partial<Campo>) => ({
    etiqueta,
    aplicar: (x: ContenidoDiagrama) => cambiarCampo(x, t.id, c.id, datos),
  });

  const problema = problemaNombre(t.nombre);
  if (problema)
    error(tr('Una tabla {problema}{resto}.', { problema, resto: t.nombre && `: ${t.nombre}` }));
  const aviso = avisarNombre(
    t.nombre,
    tr('La tabla {tabla}', { tabla }),
    contenido.tablas.map((x) => x.nombre),
    (c, nombre) => cambiarTabla(c, t.id, { nombre }),
  );
  if (aviso) agregar({ ...aviso, tabla: t.id });
  if (!t.campos.some((c) => c.pk)) {
    agregar({
      nivel: 'aviso',
      mensaje: tr('{tabla} no tiene clave primaria.', { tabla }),
      tabla: t.id,
      arreglo: { etiqueta: tr('Agregar una'), aplicar: (c) => agregarClave(c, t.id) },
    });
  }

  const nombres = t.campos.map((x) => x.nombre);
  for (const c of repetidos(t.campos, (c) => c.nombre)) {
    const nombre = nombreLibre(c.nombre, nombres);
    error(tr('{tabla} tiene más de un campo llamado {nombre}.', { tabla, nombre: c.nombre }), {
      campo: c.id,
      arreglo: arreglarCampo(c, tr('Llamarlo {nombre}', { nombre }), { nombre }),
    });
  }

  const foraneas = clavesForaneas(contenido);
  for (const c of t.campos) {
    // Se arregla en la tabla de la que viene.
    if (esHeredado(c)) continue;
    const lugar = `${tabla}.${c.nombre || tr('sin nombre')}`;
    const enNombre = DEL_SISTEMA.has(c.nombre)
      ? tr('se llama como uno que PostgreSQL agrega a todas las tablas')
      : problemaNombre(c.nombre);
    if (enNombre) error(tr('{lugar}: el campo {enNombre}.', { lugar, enNombre }), { campo: c.id });
    const aviso = avisarNombre(c.nombre, tr('El campo {lugar}', { lugar }), nombres, (x, nombre) =>
      cambiarCampo(x, t.id, c.id, { nombre }),
    );
    if (aviso) agregar({ ...aviso, tabla: t.id, campo: c.id });

    // Lo que tiene mal un tipo propio se dice una vez, en el tipo.
    const enTipo = c.postgres?.propio === undefined ? revisarParametros(c) : null;
    if (enTipo) {
      const inicial = tipoPostgres(c.tipo)?.inicial;
      error(`${lugar}: ${c.tipo} ${enTipo}.`, {
        campo: c.id,
        // El tipo de una clave foránea lo pone el campo al que apunta: se arregla allí.
        ...(inicial &&
          !foraneas.has(c.id) && {
            arreglo: arreglarCampo(c, tr('Usar {tipo}({inicial})', { tipo: c.tipo, inicial }), {
              parametros: inicial,
            }),
          }),
      });
      continue;
    }
    const iguales = c.postgres?.propio === undefined ? repetidos(c.valores, (x) => x) : [];
    if (iguales.length && !foraneas.has(c.id)) {
      error(tr('{lugar}: el valor {valor} está repetido.', { lugar, valor: iguales[0] }), {
        campo: c.id,
        arreglo: arreglarCampo(c, tr('Quitar los repetidos'), { valores: [...new Set(c.valores)] }),
      });
    }
    const defecto = defectoPostgres(c);
    if ('error' in defecto) {
      error(
        tr('{lugar}: el valor por defecto {porDefecto} no sirve, {error}.', {
          lugar,
          porDefecto: c.porDefecto,
          error: defecto.error,
        }),
        {
          campo: c.id,
          arreglo: arreglarCampo(c, tr('Quitar el valor por defecto'), { porDefecto: null }),
        },
      );
    }
  }

  revisarIndices(t, error, agregar);

  for (const r of repetidos(t.restricciones, (r) => r.nombre)) {
    error(
      tr('{tabla} tiene más de una restricción llamada {nombre}.', { tabla, nombre: r.nombre }),
      {
        arreglo: {
          etiqueta: tr('Quitarle el nombre'),
          aplicar: (c) =>
            cambiarTabla(c, t.id, {
              restricciones: t.restricciones.map((x) => (x.id === r.id ? { ...x, nombre: '' } : x)),
            }),
        },
      },
    );
  }
  for (const r of t.restricciones) {
    const nombre = tr('{tabla}: la restricción {resto}', { tabla, resto: r.nombre || r.expresion });
    const enNombre = r.nombre && problemaNombre(r.nombre);
    if (enNombre) error(`${nombre} ${enNombre}.`);
    if (!r.expresion.trim()) {
      error(tr('{tabla}: una restricción no tiene condición.', { tabla }), {
        arreglo: {
          etiqueta: tr('Borrar la restricción'),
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
    return [
      tr("tiene paréntesis o comillas sin cerrar, un comentario, o un texto como E'…' o $$…$$"),
    ];
  }
  const fuera = FUERA_DE_LA_FILA.exec(sinTextos(expresion));
  if (fuera) {
    return [
      tr('usa {valor}, y solo puede mirar su propia fila', {
        valor: (fuera[1] ?? fuera[2] ?? '').toUpperCase(),
      }),
    ];
  }
  return [...new Set(camposUsados(expresion))].flatMap((usado) => {
    if (t.campos.some((c) => c.nombre === usado)) return [];
    const parecido = t.campos.find((c) => sinAcentos(c.nombre) === sinAcentos(usado));
    return [
      parecido
        ? tr(
            'usa {usado}, y el campo se llama {nombre}: escríbelo como "{parecidoNombre}", con comillas',
            { usado, nombre: parecido.nombre, parecidoNombre: parecido.nombre },
          )
        : tr('usa {usado}, que no es un campo de la tabla', { usado }),
    ];
  });
}

const NOMBRE_METODO = { btree: 'B-tree', gin: 'GIN', gist: 'GiST' } as const;

function revisarIndices(
  t: Tabla,
  error: (mensaje: string, extra?: Partial<Problema>) => void,
  agregar: (p: Problema) => void,
): void {
  const tabla = t.nombre || tr('Sin nombre');
  const suyos = (ids: string[]) => ids.flatMap((id) => t.campos.find((c) => c.id === id) ?? []);
  const comoTipo = (c: Campo) => `${c.tipo}${campoPostgres(c).lista ? '[]' : ''}`;
  const borrar = (i: Indice) => ({
    etiqueta: tr('Borrar el índice'),
    aplicar: (c: ContenidoDiagrama) =>
      cambiarTabla(c, t.id, { indices: t.indices.filter((x) => x.id !== i.id) }),
  });

  const pk = t.campos.filter((c) => c.pk);
  const claves = [
    { nombre: tr('la clave primaria'), campos: pk },
    ...t.campos.filter((c) => c.unico).map((c) => ({ nombre: tr('un campo único'), campos: [c] })),
  ];
  for (const { nombre, campos } of claves) {
    const malo = campos.find((c) => tipoPostgres(c.tipo) && !admiteIndice(c, 'btree'));
    if (malo) {
      error(
        tr(
          '{tabla}.{nombre}: un campo {comoTipo} no puede ser {nombre2}, porque PostgreSQL no sabe comparar sus valores.',
          { tabla, nombre: malo.nombre, comoTipo: comoTipo(malo), nombre2: nombre },
        ),
        { campo: malo.id },
      );
    }
    if (campos.length > 32)
      error(tr('{tabla}: {nombre} tiene más de 32 campos.', { tabla, nombre }));
  }

  t.indices.forEach((i, n) => {
    const nombre = tr('{tabla}: el índice {resto}', { tabla, resto: i.nombre || tr('sin nombre') });
    const { metodo, donde } = indicePostgres(i);
    const enNombre = problemaNombre(i.nombre);
    if (enNombre) error(tr('{tabla}: un índice {enNombre}.', { tabla, enNombre }));
    if (!i.campos.length) {
      error(tr('{nombre} no tiene campos.', { nombre }), { arreglo: borrar(i) });
      return;
    }
    if (i.campos.length > 32) error(tr('{nombre} tiene más de 32 campos.', { nombre }));
    if (donde.trim()) {
      for (const mensaje of revisarCondicion(t, donde)) error(`${nombre} ${mensaje}.`);
      const [variable] = VARIABLE.exec(sinTextos(donde)) ?? [];
      if (variable) {
        error(
          tr('{nombre} usa {variable} en su condición, que no siempre da el mismo resultado.', {
            nombre,
            variable: variable.replace(/\s*\($/, '()'),
          }),
        );
      }
    }
    const campos = suyos(i.campos);
    const cambiarMetodo = (nuevo: typeof metodo) => ({
      etiqueta: tr('Cambiarlo a {valor}', { valor: NOMBRE_METODO[nuevo] }),
      aplicar: (c: ContenidoDiagrama) =>
        cambiarIndice(c, t.id, i.id, { postgres: { metodo: nuevo, donde } }),
    });
    const alternativa = (['btree', 'gin', 'gist'] as const).find((m) =>
      campos.every((c) => admiteIndice(c, m)),
    );
    const malo = campos.find((c) => tipoPostgres(c.tipo) && !admiteIndice(c, metodo));
    if (malo) {
      error(
        tr('{nombre} es {valor}, que no sirve para {maloNombre} porque es {comoTipo}.', {
          nombre,
          valor: NOMBRE_METODO[metodo],
          maloNombre: malo.nombre,
          comoTipo: comoTipo(malo),
        }),
        { campo: malo.id, ...(alternativa && { arreglo: cambiarMetodo(alternativa) }) },
      );
      return;
    }
    const especial = campos.every((c) => admiteIndice(c, 'gin'));
    if (metodo === 'btree' && especial && !i.unico) {
      agregar({
        nivel: 'aviso',
        mensaje: tr(
          '{nombre} es B-tree, que solo encuentra valores idénticos. Para buscar dentro de {nombre2} usa GIN.',
          { nombre, nombre2: campos[0]?.nombre },
        ),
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
        mensaje: tr('{nombre} sobra, porque una clave u otro índice ya cubre los mismos campos.', {
          nombre,
        }),
        tabla: t.id,
        arreglo: borrar(i),
      });
    }
  });
}
