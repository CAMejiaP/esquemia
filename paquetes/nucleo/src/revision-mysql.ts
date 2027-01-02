import {
  type Campo,
  type ContenidoDiagrama,
  opcionesBase,
  type Relacion,
  type Tabla,
} from './diagrama.ts';
import { tr } from './idioma.ts';
import { nombreMotor } from './motor.ts';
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
import { TIPOS_MARIADB, TIPOS_MYSQL, tipoMysql } from './tipos-mysql.ts';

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
  UUID: 16,
  INET6: 16,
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

/** Si un único de estos campos no cabe entero, y MariaDB guarda solo un resumen. */
export const seResume = (campos: Campo[]) =>
  campos.some(sinIndice) || campos.reduce((n, c) => n + bytes(c), 0) > BYTES_INDICE;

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

/** Funciones y operadores de MySQL que MariaDB no tiene. */
const SOLO_MYSQL = /\b(uuid_to_bin|bin_to_uuid|is_uuid|regexp_like|any_value)\s*\(|->>?/i;

/** Lo que una expresión usa y MariaDB no conoce. */
function soloMysql(contenido: ContenidoDiagrama, expresion: string): string | undefined {
  if (contenido.motor !== 'mariadb') return undefined;
  return SOLO_MYSQL.exec(sinTextos(expresion))?.[0].replace(/\s*\($/, '()');
}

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

function problemaNombre(nombre: string, motor: string): string | null {
  if (!nombre.trim()) return tr('no tiene nombre');
  if (nombre !== nombre.trimEnd()) return tr('termina con un espacio');
  if ([...nombre].length > LARGO_NOMBRE)
    return tr('tiene un nombre de más de {maximo} letras', { maximo: LARGO_NOMBRE });
  if (/[\u{10000}-\u{10ffff}\0]/u.test(nombre))
    return tr('tiene símbolos que {motor} no admite', { motor });
  return null;
}

function revisarParametros(c: Campo, contenido: ContenidoDiagrama): string | null {
  const tipos = contenido.motor === 'mariadb' ? TIPOS_MARIADB : TIPOS_MYSQL;
  const tipo = tipos.find((t) => t.nombre === c.tipo);
  if (!tipo) return tr('no es un tipo de {motor}', { motor: nombreMotor(contenido.motor) });
  if (tipo.parametros === 'valores') {
    if (!c.valores.length) return tr('necesita al menos un valor permitido');
    if (c.tipo === 'SET') {
      if (c.valores.length > 64) return tr('admite 64 valores como máximo');
      if (c.valores.some((v) => v.includes(',')))
        return tr('no admite comas dentro de sus valores');
    }
    return null;
  }
  if (c.valores.length) return tr('no admite una lista de valores');
  if (!c.parametros) return tipo.obligatorio ? tr('necesita una longitud') : null;
  if (c.tipo === 'DECIMAL') {
    const [, p, e = '0'] = /^(\d+)(?:,(\d+))?$/.exec(c.parametros) ?? [];
    const valido = p && +p >= 1 && +p <= 65 && +e <= 30 && +e <= +p;
    return valido
      ? null
      : tr('necesita una precisión de 1 a 65 y hasta 30 decimales, sin pasar de la precisión');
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

/** Busca lo que haría fallar el script en MySQL o en MariaDB, y da algunos consejos. */
export function revisarMysql(contenido: ContenidoDiagrama): Problema[] {
  const problemas: Problema[] = [];
  const { tablas, relaciones } = contenido;
  const base = opcionesBase(contenido);
  const motor = nombreMotor(contenido.motor);
  const agregar = (p: Problema) => problemas.push(p);

  if (base.crear) {
    const problema = problemaNombre(base.nombre, motor);
    if (problema) {
      agregar({
        nivel: 'error',
        mensaje: tr('La base de datos {problema}.', { problema }),
        arreglo: {
          etiqueta: tr('No crear la base en el script'),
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
      mensaje: tr(
        'Hay más de una tabla llamada {nombre}. {motor} en Windows no distingue mayúsculas.',
        { nombre: t.nombre, motor },
      ),
      tabla: t.id,
      arreglo: {
        etiqueta: tr('Llamarla {nombre}', { nombre }),
        aplicar: (c) => cambiarTabla(c, t.id, { nombre }),
      },
    });
  }

  for (const t of tablas) revisarTabla(contenido, t, agregar);

  // En MariaDB, cada tabla lleva los suyos por separado.
  const porTabla = contenido.motor === 'mariadb';
  const checks = tablas.flatMap((t) => t.restricciones.map((r) => ({ t, r })));
  const clave = ({ t, r }: (typeof checks)[number]) =>
    r.nombre && `${porTabla ? t.id : ''}.${minusculas(r.nombre)}`;
  // Y ahí una restricción tampoco puede llamarse como un índice único.
  const comoIndice = checks.filter(
    ({ t, r }) =>
      porTabla &&
      r.nombre &&
      t.indices.some((i) => i.unico && minusculas(i.nombre) === minusculas(r.nombre)),
  );
  for (const { t, r } of new Set([...repetidos(checks, clave), ...comoIndice])) {
    agregar({
      nivel: 'error',
      mensaje: porTabla
        ? tr('{tabla} tiene más de una restricción llamada {nombre}.', {
            tabla: t.nombre,
            nombre: r.nombre,
          })
        : tr(
            'Hay más de una restricción llamada {nombre}. En MySQL no se pueden repetir en toda la base.',
            { nombre: r.nombre },
          ),
      tabla: t.id,
      arreglo: {
        etiqueta: tr('Quitarle el nombre'),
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
  const tabla = t.nombre || tr('Sin nombre');
  const motor = nombreMotor(contenido.motor);
  const error = (mensaje: string, extra: Partial<Problema> = {}) =>
    agregar({ nivel: 'error', mensaje, tabla: t.id, ...extra });
  const arreglarCampo = (c: Campo, etiqueta: string, datos: Partial<Campo>) => ({
    etiqueta,
    aplicar: (x: ContenidoDiagrama) => cambiarCampo(x, t.id, c.id, datos),
  });

  const problema = problemaNombre(t.nombre, motor);
  if (problema)
    error(
      tr('Una tabla {problema}{resto}.', { problema, resto: t.nombre.trim() && `: ${t.nombre}` }),
    );
  if ([...t.comentario].length > 2048)
    error(tr('El comentario de {tabla} pasa de 2048 letras.', { tabla }));
  if (!t.campos.length) {
    error(tr('{tabla} no tiene campos.', { tabla }), {
      arreglo: { etiqueta: tr('Agregar id'), aplicar: (c) => agregarClave(c, t.id) },
    });
    return;
  }
  const pk = t.campos.filter((c) => c.pk);
  if (!pk.length) {
    agregar({
      nivel: 'aviso',
      mensaje: tr('{tabla} no tiene clave primaria.', { tabla }),
      tabla: t.id,
      arreglo: { etiqueta: tr('Agregar una'), aplicar: (c) => agregarClave(c, t.id) },
    });
  }

  for (const c of repetidos(t.campos, (c) => minusculas(c.nombre))) {
    const nombre = nombreLibre(
      c.nombre,
      t.campos.map((x) => x.nombre),
    );
    error(tr('{tabla} tiene más de un campo llamado {nombre}.', { tabla, nombre: c.nombre }), {
      campo: c.id,
      arreglo: arreglarCampo(c, tr('Llamarlo {nombre}', { nombre }), { nombre }),
    });
  }

  const foraneas = clavesForaneas(contenido);
  let fila = Math.ceil(t.campos.filter((c) => c.nulo).length / 8);
  for (const c of t.campos) {
    const lugar = `${tabla}.${c.nombre || tr('sin nombre')}`;
    const enNombre = problemaNombre(c.nombre, motor);
    if (enNombre) error(tr('{lugar}: el campo {enNombre}.', { lugar, enNombre }), { campo: c.id });
    if ([...c.comentario].length > 1024) {
      error(tr('{lugar}: el comentario pasa de 1024 letras.', { lugar }), { campo: c.id });
    }

    const enTipo = revisarParametros(c, contenido);
    if (enTipo) {
      const inicial = tipoMysql(c.tipo)?.inicial;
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
    const iguales = repetidos(c.valores, comparador(contenido));
    if (iguales.length) {
      error(
        tr('{lugar}: {motor} considera repetido el valor {valor}.', {
          lugar,
          motor,
          valor: iguales[0],
        }),
        {
          campo: c.id,
          arreglo: arreglarCampo(c, tr('Quitar los repetidos'), {
            valores: c.valores.filter((v) => !iguales.includes(v)),
          }),
        },
      );
    }
    const defecto = defectoSql(c);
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
    const falta = 'sql' in defecto && soloMysql(contenido, defecto.sql);
    if (falta) {
      error(
        tr('{lugar}: el valor por defecto usa {falta}, que MariaDB no tiene.', { lugar, falta }),
        {
          campo: c.id,
          arreglo: /^uuid_to_bin/i.test(falta)
            ? arreglarCampo(c, tr('Cambiarlo a UUID'), { tipo: 'UUID', porDefecto: 'UUID()' })
            : arreglarCampo(c, tr('Quitar el valor por defecto'), { porDefecto: null }),
        },
      );
    }
    const primero = pk[0] === c || c.unico || t.indices.some((i) => i.campos[0] === c.id);
    if (c.autoincremento && !primero) {
      error(tr('{lugar}: un autoincremento debe ser clave primaria o único.', { lugar }), {
        campo: c.id,
        arreglo: arreglarCampo(c, tr('Marcarlo como único'), { unico: true }),
      });
    }
    fila += /^VAR/.test(c.tipo) ? bytes(c) + (bytes(c) > 255 ? 2 : 1) : bytes(c);
  }
  const solos = t.campos.filter((c) => c.autoincremento);
  for (const c of solos.slice(1)) {
    error(
      tr('{tabla} tiene más de un autoincremento, y {motor} admite uno: {campos}.', {
        tabla,
        motor,
        campos: solos.map((x) => x.nombre).join(', '),
      }),
      {
        campo: c.id,
        arreglo: arreglarCampo(c, tr('Quitar el autoincremento'), { autoincremento: false }),
      },
    );
  }

  if (fila > BYTES_FILA) {
    error(
      tr(
        '{tabla}: sus campos suman más de 65 535 bytes por fila. Usa TEXT en los textos más largos.',
        { tabla },
      ),
    );
  }

  revisarIndices(contenido, t, error, agregar);

  for (const r of t.restricciones) {
    const nombre = tr('{tabla}: la restricción {resto}', { tabla, resto: r.nombre || r.expresion });
    const quitar = {
      etiqueta: tr('Borrar la restricción'),
      aplicar: (c: ContenidoDiagrama) =>
        cambiarTabla(c, t.id, { restricciones: t.restricciones.filter((x) => x.id !== r.id) }),
    };
    const enNombre = r.nombre && problemaNombre(r.nombre, motor);
    if (enNombre) error(`${nombre} ${enNombre}.`);
    if (!r.expresion.trim()) {
      error(tr('{tabla}: una restricción no tiene condición.', { tabla }), { arreglo: quitar });
      continue;
    }
    if (!expresionCerrada(r.expresion)) {
      error(tr('{nombre} tiene paréntesis o comillas sin cerrar, o un comentario.', { nombre }));
      continue;
    }
    const [variable] = VARIABLE.exec(sinTextos(r.expresion)) ?? [];
    if (variable) {
      const usa = variable.replace(/\s*\($/, '()');
      error(
        tr('{nombre} usa {usa}, y {motor} solo admite condiciones con un resultado fijo.', {
          nombre,
          motor,
          usa,
        }),
      );
      continue;
    }
    const falta = soloMysql(contenido, r.expresion);
    if (falta) {
      error(tr('{nombre} usa {falta}, que MariaDB no tiene.', { nombre, falta }));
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
      if (!c) error(tr('{nombre} usa {usado}, que no es un campo de la tabla.', { nombre, usado }));
      else if (c.autoincremento)
        error(tr('{nombre} no puede usar {usado}, que es autoincremento.', { nombre, usado }));
      else if (enCascada.has(c.id)) {
        error(
          tr(
            '{nombre} no puede usar {usado}: su relación lo cambia sola. Pon RESTRICT al borrar y al cambiar la clave.',
            { nombre, usado },
          ),
        );
      }
    }
  }
}

/** Cómo compara dos textos la intercalación elegida. */
function comparador(contenido: ContenidoDiagrama): (texto: string) => string {
  switch (opcionesBase(contenido).intercalacion) {
    case 'utf8mb4_0900_ai_ci':
    case 'utf8mb4_unicode_ci':
    case 'utf8mb4_general_ci':
    case 'utf8mb4_uca1400_ai_ci':
      return sinAcentos;
    case 'utf8mb4_es_0900_ai_ci':
    case 'utf8mb4_spanish_ci':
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
  const tabla = t.nombre || tr('Sin nombre');
  const motor = nombreMotor(contenido.motor);
  const campo = (id: string) => t.campos.find((c) => c.id === id);
  const borrar = (id: string) => ({
    etiqueta: tr('Borrar el índice'),
    aplicar: (c: ContenidoDiagrama) =>
      cambiarTabla(c, t.id, { indices: t.indices.filter((i) => i.id !== id) }),
  });

  for (const i of repetidos(t.indices, (i) => minusculas(i.nombre))) {
    const nombre = nombreLibre(
      i.nombre,
      t.indices.map((x) => x.nombre),
    );
    error(tr('{tabla} tiene más de un índice llamado {nombre}.', { tabla, nombre: i.nombre }), {
      arreglo: {
        etiqueta: tr('Llamarlo {nombre}', { nombre }),
        aplicar: (c) => cambiarIndice(c, t.id, i.id, { nombre }),
      },
    });
  }
  for (const i of t.indices) {
    const enNombre = /^primary$/i.test(i.nombre)
      ? tr('no puede llamarse PRIMARY')
      : problemaNombre(i.nombre, motor);
    if (enNombre) error(tr('{tabla}: un índice {enNombre}.', { tabla, enNombre }));
    if (!i.campos.length) {
      error(tr('{tabla}: el índice {nombre} no tiene campos.', { tabla, nombre: i.nombre }), {
        arreglo: borrar(i.id),
      });
    }
  }

  const pk = t.campos.filter((c) => c.pk).map((c) => c.id);
  const claves = [
    { nombre: tr('la clave primaria'), campos: pk, id: null, foranea: false },
    ...t.campos
      .filter((c) => c.unico)
      .map((c) => ({
        nombre: tr('el campo único {nombre}', { nombre: c.nombre }),
        campos: [c.id],
        id: null,
        foranea: false,
      })),
    ...t.indices.map((i) => ({
      nombre: tr('el índice {nombre}', { nombre: i.nombre }),
      campos: i.campos,
      id: i.id,
      foranea: false,
    })),
    ...contenido.relaciones
      .filter((r) => r.origen === t.id)
      .map((r) => ({
        nombre: tr('una clave foránea'),
        campos: r.pares.map((p) => p.origen),
        id: null,
        foranea: true,
      })),
  ];
  const foraneas = clavesForaneas(contenido);
  const apuntados = contenido.relaciones
    .filter((r) => r.destino === t.id)
    .map((r) => r.pares.map((p) => p.destino));
  /**
   * MariaDB resume lo que no cabe en un índice único, y recorta el de un solo campo. No lo hace en
   * una clave primaria, ni en una foránea o en el campo al que apunta.
   */
  const seAdapta = ({ campos, id, foranea }: (typeof claves)[number]) => {
    if (contenido.motor !== 'mariadb' || foranea || campos === pk) return false;
    const unico = id === null || t.indices.some((i) => i.id === id && i.unico);
    if (!unico) return campos.length === 1;
    // Lo que se numera solo no puede ir en un índice resumido.
    if (campos.length > 1 && campos.some((x) => campo(x)?.autoincremento)) return false;
    return !apuntados.some((x) => x.length === campos.length && x.every((y) => campos.includes(y)));
  };
  const avisados = new Set<string>();
  for (const clave of claves) {
    const { nombre, campos, id } = clave;
    const adaptado = seAdapta(clave);
    const suyos = campos.flatMap((x) => campo(x) ?? []);
    const malo = !adaptado && suyos.find(sinIndice);
    if (malo) {
      if (avisados.has(malo.id)) continue;
      avisados.add(malo.id);
      const esTexto = malo.tipo.endsWith('TEXT');
      error(
        tr('{tabla}.{nombre}: un campo {tipo} no puede estar en {nombre2}.', {
          tabla,
          nombre: malo.nombre,
          tipo: malo.tipo,
          nombre2: nombre,
        }),
        {
          campo: malo.id,
          ...(esTexto &&
            !foraneas.has(malo.id) && {
              arreglo: {
                etiqueta: tr('Cambiarlo a VARCHAR(255)'),
                aplicar: (c) =>
                  cambiarCampo(c, t.id, malo.id, { tipo: 'VARCHAR', parametros: '255' }),
              },
            }),
        },
      );
    } else if (!adaptado && suyos.reduce((n, c) => n + bytes(c), 0) > BYTES_INDICE) {
      const largo = suyos.reduce((a, b) => (bytes(b) > bytes(a) ? b : a));
      error(
        tr(
          '{tabla}: {nombre} es demasiado largo. {motor} admite 3072 bytes, y {largoNombre} usa {bytes}.',
          { tabla, nombre, motor, largoNombre: largo.nombre, bytes: bytes(largo) },
        ),
        { campo: largo.id },
      );
    } else if (campos.length > 16) {
      error(tr('{tabla}: {nombre} tiene más de 16 campos.', { tabla, nombre }));
    }
    // Al rehacer la tabla, MariaDB compara solo el principio de estos valores: le parecen repetidos.
    const figura = suyos.find((c) => /^(GEOMETRY|LINESTRING|POLYGON)$/.test(c.tipo));
    if (adaptado && figura && (id === null || t.indices.some((i) => i.id === id && i.unico))) {
      agregar({
        nivel: 'aviso',
        mensaje: tr(
          '{tabla}.{nombre}: MariaDB no deja cambiar después una tabla con filas y un campo {tipo} que no se repite. Si tienes que cambiarla, quita antes esa regla.',
          { tabla, nombre: figura.nombre, tipo: figura.tipo },
        ),
        tabla: t.id,
        campo: figura.id,
      });
    }
    const repetido = claves.find(
      (x) => x.campos.length > 0 && x.id !== id && x.campos.join() === campos.join(),
    );
    const indice = t.indices.find((i) => i.id === id);
    if (indice && !indice.unico && repetido && !repetido.foranea) {
      agregar({
        nivel: 'aviso',
        mensaje: tr(
          '{tabla}: {nombre} sobra, porque {repetidoNombre} ya cubre los mismos campos.',
          { tabla, nombre, repetidoNombre: repetido.nombre },
        ),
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
  if (r.pares.every((p) => p.origen === p.destino)) {
    agregar({
      nivel: 'error',
      mensaje: tr('{nombre} tiene una relación de un campo con él mismo.', {
        nombre: origen.nombre,
      }),
      relacion: r.id,
      arreglo: { etiqueta: tr('Borrar la relación'), aplicar: (c) => borrarRelacion(c, r.id) },
    });
    return;
  }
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
      mensaje: tr(
        '{nombre}.{campoNombre} apunta a campos de tipos distintos, y solo puede tener uno.',
        { nombre: origen.nombre, campoNombre: campo?.nombre },
      ),
      relacion: r.id,
      arreglo: { etiqueta: tr('Borrar la relación'), aplicar: (c) => borrarRelacion(c, r.id) },
    });
  }
  const vacio = r.pares.find((p) => {
    const campo = origen.campos.find((c) => c.id === p.origen);
    const clave = destino.campos.find((c) => c.id === p.destino);
    return campo && clave && !campo.nulo && clave.nulo && !clave.pk;
  });
  if (contenido.motor === 'mariadb' && r.alActualizar === 'CASCADE' && vacio) {
    const de = origen.campos.find((c) => c.id === vacio.origen);
    const a = destino.campos.find((c) => c.id === vacio.destino);
    agregar({
      nivel: 'error',
      mensaje: tr(
        '{nombre}.{campo} es obligatorio y apunta a {destino}.{clave}, que puede quedar vacío: MariaDB no admite CASCADE al cambiar la clave.',
        { nombre: origen.nombre, campo: de?.nombre, destino: destino.nombre, clave: a?.nombre },
      ),
      relacion: r.id,
      arreglo: {
        etiqueta: tr('Poner RESTRICT al cambiar la clave'),
        aplicar: (c) => ({
          ...c,
          relaciones: c.relaciones.map((x) =>
            x.id === r.id ? { ...x, alActualizar: 'RESTRICT' } : x,
          ),
        }),
      },
    });
  }
  if (apuntaAClave) return;
  const nombres = destino.campos.filter((c) => ids.includes(c.id)).map((c) => c.nombre);
  agregar({
    nivel: 'error',
    mensaje: tr(
      '{nombre} apunta a {destinoNombre} ({nombres}), que no es toda su clave primaria ni es único.',
      { nombre: origen.nombre, destinoNombre: destino.nombre, nombres: nombres.join(', ') },
    ),
    relacion: r.id,
    arreglo:
      new Set(ids).size === ids.length
        ? {
            etiqueta: tr('Marcar {nombres} como único', { nombres: nombres.join(', ') }),
            aplicar: (c) => marcarDestinoUnico(c, r.id),
          }
        : { etiqueta: tr('Borrar la relación'), aplicar: (c) => borrarRelacion(c, r.id) },
  });
}
