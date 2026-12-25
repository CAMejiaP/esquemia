import {
  type Campo,
  type ContenidoDiagrama,
  opcionesBase,
  type Relacion,
  type Tabla,
} from './diagrama.ts';
import { defectoSql, expresionCerrada, LARGO_NOMBRE } from './mysql.ts';
import {
  agregarClave,
  borrarRelacion,
  cambiarBase,
  cambiarCampo,
  cambiarIndice,
  cambiarTabla,
  clavesForaneas,
  evitaRepetidos,
  marcarDestinoUnico,
  mismoTipo,
  nombreLibre,
  sinAcentos,
} from './operaciones.ts';
import { type Problema, repetidos } from './problema.ts';
import { tipoMysql } from './tipos-mysql.ts';

const TEXTOS = /'(?:[^'\\]|\\.|'')*'|"(?:[^"\\]|\\.|"")*"/gs;
const sinTextos = (expresion: string) => expresion.replace(TEXTOS, "''").replace(/`[^`]+`/g, 'x');

const minusculas = (texto: string) => texto.toLowerCase();

const LARGO_MAXIMO: Record<string, [number, number]> = {
  VARCHAR: [1, 16383],
  CHAR: [1, 255],
  VARBINARY: [1, 65532],
  BINARY: [1, 255],
  BIT: [1, 64],
  DATETIME: [0, 6],
  TIMESTAMP: [0, 6],
  TIME: [0, 6],
};

const BYTES: Record<string, number> = {
  TINYINT: 1,
  BOOLEAN: 1,
  YEAR: 1,
  SMALLINT: 2,
  ENUM: 2,
  MEDIUMINT: 3,
  DATE: 3,
  INT: 4,
  FLOAT: 4,
};

const BYTES_INDICE = 3072;
const BYTES_FILA = 65535;
const sinIndice = (c: Campo) => /TEXT$|BLOB$/.test(c.tipo) || tipoMysql(c.tipo)?.grupo === 'Otros';

/** Bytes que ocupa el campo, con los cuatro que reserva utf8mb4 por letra. */
function bytes(c: Campo): number {
  const largo = Number(c.parametros || 1);
  if (c.tipo === 'VARCHAR' || c.tipo === 'CHAR') return largo * 4;
  if (c.tipo === 'VARBINARY' || c.tipo === 'BINARY') return largo;
  return BYTES[c.tipo] ?? 8;
}

/** Palabras que pueden aparecer en una condición sin ser el nombre de un campo. */
const PALABRAS = new Set(
  `and or not xor in is null like between true false unknown div mod regexp rlike escape case when
  then else end interval as binary collate member of sounds signed unsigned char decimal date time
  datetime year json double float real integer microsecond second minute hour day week month quarter
  leading trailing both from for using any some all exists distinct array timestamp`.split(/\s+/),
);

/** MySQL solo admite en una condición lo que siempre da el mismo resultado. */
const VARIABLE =
  /@|\b(?:(now|sysdate|curdate|curtime|rand|uuid|uuid_short|random_bytes|unix_timestamp|utc_date|utc_time|utc_timestamp|localtime|localtimestamp|current_date|current_time|current_timestamp|current_user|user|session_user|system_user|current_role|connection_id|database|schema|version|last_insert_id|found_rows|row_count|get_lock|sleep|benchmark|load_file)\s*\(|(current_date|current_time|current_timestamp|current_user|localtime|localtimestamp|utc_date|utc_time|utc_timestamp|select)\b)/i;

/** Nombres que una condición usa como campos. */
function camposUsados(expresion: string): string[] {
  const limpia = expresion.replace(TEXTOS, "''").replace(/\bcollate\s+\w+/gi, ' ');
  const nombres: string[] = [];
  for (const m of limpia.matchAll(
    /`([^`]+)`|(?<![\p{L}\p{N}_$])([\p{L}_$][\p{L}\p{N}_$]*)(\s*\()?/gu,
  )) {
    if (m[1]) nombres.push(m[1]);
    else if (m[2] && !m[3] && !PALABRAS.has(m[2].toLowerCase()) && !/^_(utf8|binary)/i.test(m[2])) {
      nombres.push(m[2]);
    }
  }
  return nombres;
}

function problemaNombre(nombre: string): string | null {
  if (!nombre.trim()) return 'no tiene nombre';
  if (nombre !== nombre.trimEnd()) return 'termina con un espacio';
  if ([...nombre].length > LARGO_NOMBRE) return `tiene un nombre de más de ${LARGO_NOMBRE} letras`;
  if (/[\u{10000}-\u{10ffff}\0]/u.test(nombre)) return 'tiene símbolos que MySQL no admite';
  return null;
}

function revisarParametros(c: Campo): string | null {
  const tipo = tipoMysql(c.tipo);
  if (!tipo) return 'no es un tipo de MySQL';
  if (tipo.parametros === 'valores') {
    if (!c.valores.length) return 'necesita al menos un valor permitido';
    if (c.tipo === 'SET') {
      if (c.valores.length > 64) return 'admite 64 valores como máximo';
      if (c.valores.some((v) => v.includes(','))) return 'no admite comas dentro de sus valores';
    }
    return null;
  }
  if (c.valores.length) return 'no admite una lista de valores';
  if (!c.parametros) return tipo.obligatorio ? 'necesita una longitud' : null;
  if (c.tipo === 'DECIMAL') {
    const [, p, e = '0'] = /^(\d+)(?:,(\d+))?$/.exec(c.parametros) ?? [];
    const valido = p && +p >= 1 && +p <= 65 && +e <= 30 && +e <= +p;
    return valido
      ? null
      : 'necesita una precisión de 1 a 65 y hasta 30 decimales, sin pasar de la precisión';
  }
  const limites = LARGO_MAXIMO[c.tipo];
  if (!limites || !/^\d+$/.test(c.parametros)) return `no admite (${c.parametros})`;
  const [minimo, maximo] = limites;
  const n = Number(c.parametros);
  return n >= minimo && n <= maximo ? null : `admite de ${minimo} a ${maximo}`;
}

/** Busca lo que haría fallar el script en MySQL 8.4 y 9.7, y da algunos consejos. */
export function revisarMysql(contenido: ContenidoDiagrama): Problema[] {
  const problemas: Problema[] = [];
  const { tablas, relaciones } = contenido;
  const base = opcionesBase(contenido);
  const agregar = (p: Problema) => problemas.push(p);

  if (base.crear) {
    const problema = problemaNombre(base.nombre);
    if (problema) {
      agregar({
        nivel: 'error',
        mensaje: `La base de datos ${problema}.`,
        arreglo: {
          etiqueta: 'No crear la base en el script',
          aplicar: (c) => cambiarBase(c, { crear: false }),
        },
      });
    }
  }

  for (const t of repetidos(tablas, (t) => minusculas(t.nombre))) {
    const nombre = nombreLibre(
      t.nombre,
      tablas.map((x) => x.nombre),
    );
    agregar({
      nivel: 'error',
      mensaje: `Hay más de una tabla llamada ${t.nombre}. MySQL en Windows no distingue mayúsculas.`,
      tabla: t.id,
      arreglo: {
        etiqueta: `Llamarla ${nombre}`,
        aplicar: (c) => cambiarTabla(c, t.id, { nombre }),
      },
    });
  }

  for (const t of tablas) revisarTabla(contenido, t, agregar);

  const checks = tablas.flatMap((t) => t.restricciones.map((r) => ({ t, r })));
  for (const { t, r } of repetidos(checks, ({ r }) => minusculas(r.nombre))) {
    agregar({
      nivel: 'error',
      mensaje: `Hay más de una restricción llamada ${r.nombre}. En MySQL no se pueden repetir en toda la base.`,
      tabla: t.id,
      arreglo: {
        etiqueta: 'Quitarle el nombre',
        aplicar: (c) =>
          cambiarTabla(c, t.id, {
            restricciones: t.restricciones.map((x) => (x.id === r.id ? { ...x, nombre: '' } : x)),
          }),
      },
    });
  }

  for (const r of relaciones) revisarRelacion(contenido, r, agregar);

  return problemas.sort((a, b) => Number(a.nivel === 'aviso') - Number(b.nivel === 'aviso'));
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
  if (problema) error(`Una tabla ${problema}${t.nombre.trim() && `: ${t.nombre}`}.`);
  if ([...t.comentario].length > 2048) error(`El comentario de ${tabla} pasa de 2048 letras.`);
  if (!t.campos.length) {
    error(`${tabla} no tiene campos.`, {
      arreglo: { etiqueta: 'Agregar id', aplicar: (c) => agregarClave(c, t.id) },
    });
    return;
  }
  const pk = t.campos.filter((c) => c.pk);
  if (!pk.length) {
    agregar({
      nivel: 'aviso',
      mensaje: `${tabla} no tiene clave primaria.`,
      tabla: t.id,
      arreglo: { etiqueta: 'Agregar una', aplicar: (c) => agregarClave(c, t.id) },
    });
  }

  for (const c of repetidos(t.campos, (c) => minusculas(c.nombre))) {
    const nombre = nombreLibre(
      c.nombre,
      t.campos.map((x) => x.nombre),
    );
    error(`${tabla} tiene más de un campo llamado ${c.nombre}.`, {
      campo: c.id,
      arreglo: arreglarCampo(c, `Llamarlo ${nombre}`, { nombre }),
    });
  }

  const foraneas = clavesForaneas(contenido);
  let fila = Math.ceil(t.campos.filter((c) => c.nulo).length / 8);
  for (const c of t.campos) {
    const lugar = `${tabla}.${c.nombre || 'sin nombre'}`;
    const enNombre = problemaNombre(c.nombre);
    if (enNombre) error(`${lugar}: el campo ${enNombre}.`, { campo: c.id });
    if ([...c.comentario].length > 1024) {
      error(`${lugar}: el comentario pasa de 1024 letras.`, { campo: c.id });
    }

    const enTipo = revisarParametros(c);
    if (enTipo) {
      const inicial = tipoMysql(c.tipo)?.inicial;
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
    const iguales = repetidos(c.valores, comparador(contenido));
    if (iguales.length) {
      error(`${lugar}: MySQL considera repetido el valor ${iguales[0]}.`, {
        campo: c.id,
        arreglo: arreglarCampo(c, 'Quitar los repetidos', {
          valores: c.valores.filter((v) => !iguales.includes(v)),
        }),
      });
    }
    const defecto = defectoSql(c);
    if ('error' in defecto) {
      error(`${lugar}: el valor por defecto ${c.porDefecto} no sirve, ${defecto.error}.`, {
        campo: c.id,
        arreglo: arreglarCampo(c, 'Quitar el valor por defecto', { porDefecto: null }),
      });
    }
    const primero = pk[0] === c || c.unico || t.indices.some((i) => i.campos[0] === c.id);
    if (c.autoincremento && !primero) {
      error(`${lugar}: un autoincremento debe ser clave primaria o único.`, {
        campo: c.id,
        arreglo: arreglarCampo(c, 'Marcarlo como único', { unico: true }),
      });
    }
    fila += /^VAR/.test(c.tipo) ? bytes(c) + (bytes(c) > 255 ? 2 : 1) : bytes(c);
  }
  if (fila > BYTES_FILA) {
    error(
      `${tabla}: sus campos suman más de 65 535 bytes por fila. Usa TEXT en los textos más largos.`,
    );
  }

  revisarIndices(contenido, t, error, agregar);

  for (const r of t.restricciones) {
    const nombre = `${tabla}: la restricción ${r.nombre || r.expresion}`;
    const quitar = {
      etiqueta: 'Borrar la restricción',
      aplicar: (c: ContenidoDiagrama) =>
        cambiarTabla(c, t.id, { restricciones: t.restricciones.filter((x) => x.id !== r.id) }),
    };
    const enNombre = r.nombre && problemaNombre(r.nombre);
    if (enNombre) error(`${nombre} ${enNombre}.`);
    if (!r.expresion.trim()) {
      error(`${tabla}: una restricción no tiene condición.`, { arreglo: quitar });
      continue;
    }
    if (!expresionCerrada(r.expresion)) {
      error(`${nombre} tiene paréntesis o comillas sin cerrar, o un comentario.`);
      continue;
    }
    const [variable] = VARIABLE.exec(sinTextos(r.expresion)) ?? [];
    if (variable) {
      const usa = variable.replace(/\s*\($/, '()');
      error(`${nombre} usa ${usa}, y MySQL solo admite condiciones con un resultado fijo.`);
      continue;
    }
    // MySQL no deja comprobar lo que una relación puede cambiar por su cuenta.
    const enCascada = new Set(
      contenido.relaciones
        .filter(
          (x) =>
            x.origen === t.id &&
            [x.alBorrar, x.alActualizar].some((a) => a === 'CASCADE' || a === 'SET NULL'),
        )
        .flatMap((x) => x.pares.map((p) => p.origen)),
    );
    for (const usado of new Set(camposUsados(r.expresion))) {
      const c = t.campos.find((c) => minusculas(c.nombre) === minusculas(usado));
      if (!c) error(`${nombre} usa ${usado}, que no es un campo de la tabla.`);
      else if (c.autoincremento) error(`${nombre} no puede usar ${usado}, que es autoincremento.`);
      else if (enCascada.has(c.id)) {
        error(
          `${nombre} no puede usar ${usado}: su relación lo cambia sola. Pon RESTRICT al borrar y al cambiar la clave.`,
        );
      }
    }
  }
}

/** Cómo compara dos textos la intercalación elegida. */
function comparador(contenido: ContenidoDiagrama): (texto: string) => string {
  switch (opcionesBase(contenido).intercalacion) {
    case 'utf8mb4_0900_ai_ci':
      return sinAcentos;
    case 'utf8mb4_es_0900_ai_ci':
      // En español la ñ es otra letra.
      return (x) => sinAcentos(x.toLowerCase().replaceAll('ñ', '\u0001'));
    default:
      return (x) => x;
  }
}

function revisarIndices(
  contenido: ContenidoDiagrama,
  t: Tabla,
  error: (mensaje: string, extra?: Partial<Problema>) => void,
  agregar: (p: Problema) => void,
): void {
  const tabla = t.nombre || 'Sin nombre';
  const campo = (id: string) => t.campos.find((c) => c.id === id);
  const borrar = (id: string) => ({
    etiqueta: 'Borrar el índice',
    aplicar: (c: ContenidoDiagrama) =>
      cambiarTabla(c, t.id, { indices: t.indices.filter((i) => i.id !== id) }),
  });

  for (const i of repetidos(t.indices, (i) => minusculas(i.nombre))) {
    const nombre = nombreLibre(
      i.nombre,
      t.indices.map((x) => x.nombre),
    );
    error(`${tabla} tiene más de un índice llamado ${i.nombre}.`, {
      arreglo: {
        etiqueta: `Llamarlo ${nombre}`,
        aplicar: (c) => cambiarIndice(c, t.id, i.id, { nombre }),
      },
    });
  }
  for (const i of t.indices) {
    const enNombre = /^primary$/i.test(i.nombre)
      ? 'no puede llamarse PRIMARY'
      : problemaNombre(i.nombre);
    if (enNombre) error(`${tabla}: un índice ${enNombre}.`);
    if (!i.campos.length) {
      error(`${tabla}: el índice ${i.nombre} no tiene campos.`, { arreglo: borrar(i.id) });
    }
  }

  const pk = t.campos.filter((c) => c.pk).map((c) => c.id);
  const claves = [
    { nombre: 'la clave primaria', campos: pk, id: null },
    ...t.campos
      .filter((c) => c.unico)
      .map((c) => ({ nombre: `el campo único ${c.nombre}`, campos: [c.id], id: null })),
    ...t.indices.map((i) => ({ nombre: `el índice ${i.nombre}`, campos: i.campos, id: i.id })),
    ...contenido.relaciones
      .filter((r) => r.origen === t.id)
      .map((r) => ({
        nombre: 'una clave foránea',
        campos: r.pares.map((p) => p.origen),
        id: null,
      })),
  ];
  const foraneas = clavesForaneas(contenido);
  const avisados = new Set<string>();
  for (const { nombre, campos, id } of claves) {
    const suyos = campos.flatMap((x) => campo(x) ?? []);
    const malo = suyos.find(sinIndice);
    if (malo) {
      if (avisados.has(malo.id)) continue;
      avisados.add(malo.id);
      const esTexto = malo.tipo.endsWith('TEXT');
      error(`${tabla}.${malo.nombre}: un campo ${malo.tipo} no puede estar en ${nombre}.`, {
        campo: malo.id,
        ...(esTexto &&
          !foraneas.has(malo.id) && {
            arreglo: {
              etiqueta: 'Cambiarlo a VARCHAR(255)',
              aplicar: (c) =>
                cambiarCampo(c, t.id, malo.id, { tipo: 'VARCHAR', parametros: '255' }),
            },
          }),
      });
    } else if (suyos.reduce((n, c) => n + bytes(c), 0) > BYTES_INDICE) {
      const largo = suyos.reduce((a, b) => (bytes(b) > bytes(a) ? b : a));
      error(
        `${tabla}: ${nombre} es demasiado largo. MySQL admite 3072 bytes, y ${largo.nombre} usa ${bytes(largo)}.`,
        { campo: largo.id },
      );
    } else if (campos.length > 16) {
      error(`${tabla}: ${nombre} tiene más de 16 campos.`);
    }
    const repetido = claves.find(
      (x) => x.campos.length > 0 && x.id !== id && x.campos.join() === campos.join(),
    );
    const indice = t.indices.find((i) => i.id === id);
    if (indice && !indice.unico && repetido && !repetido.nombre.includes('foránea')) {
      agregar({
        nivel: 'aviso',
        mensaje: `${tabla}: ${nombre} sobra, porque ${repetido.nombre} ya cubre los mismos campos.`,
        tabla: t.id,
        arreglo: borrar(indice.id),
      });
    }
  }
}

/** Lo que comparten los motores SQL: a qué apunta una clave foránea. */
export function revisarRelacion(
  contenido: ContenidoDiagrama,
  r: Relacion,
  agregar: (p: Problema) => void,
): void {
  const origen = contenido.tablas.find((t) => t.id === r.origen);
  const destino = contenido.tablas.find((t) => t.id === r.destino);
  if (!origen || !destino) return;
  const ids = r.pares.map((p) => p.destino);
  const iguales = (campos: string[]) =>
    campos.length === ids.length && ids.every((id) => campos.includes(id));
  const apuntaAClave =
    iguales(destino.campos.filter((c) => c.pk).map((c) => c.id)) ||
    destino.indices.some((i) => evitaRepetidos(i) && iguales(i.campos)) ||
    (ids.length === 1 && destino.campos.some((c) => c.id === ids[0] && c.unico));
  const distinto = r.pares.find((p) => {
    const campo = origen.campos.find((c) => c.id === p.origen);
    const clave = destino.campos.find((c) => c.id === p.destino);
    return campo && clave && !mismoTipo(campo, clave);
  });
  if (distinto) {
    const campo = origen.campos.find((c) => c.id === distinto.origen);
    agregar({
      nivel: 'error',
      mensaje: `${origen.nombre}.${campo?.nombre} apunta a campos de tipos distintos, y solo puede tener uno.`,
      relacion: r.id,
      arreglo: { etiqueta: 'Borrar la relación', aplicar: (c) => borrarRelacion(c, r.id) },
    });
  }
  if (apuntaAClave) return;
  const nombres = destino.campos.filter((c) => ids.includes(c.id)).map((c) => c.nombre);
  agregar({
    nivel: 'error',
    mensaje: `${origen.nombre} apunta a ${destino.nombre} (${nombres.join(', ')}), que no es toda su clave primaria ni es único.`,
    relacion: r.id,
    arreglo:
      new Set(ids).size === ids.length
        ? {
            etiqueta: `Marcar ${nombres.join(', ')} como único`,
            aplicar: (c) => marcarDestinoUnico(c, r.id),
          }
        : { etiqueta: 'Borrar la relación', aplicar: (c) => borrarRelacion(c, r.id) },
  });
}
