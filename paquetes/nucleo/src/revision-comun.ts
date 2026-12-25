import { type Comillas, expresionCerradaComun, sinTextosComun } from './defecto-comun.ts';
import {
  type Campo,
  type ContenidoDiagrama,
  type Indice,
  opcionesBase,
  type Tabla,
} from './diagrama.ts';
import { tr } from './idioma.ts';
import { type Motor, nombreMotor } from './motor.ts';
import type { Defecto } from './mysql.ts';
import {
  agregarClave,
  cambiarBase,
  cambiarCampo,
  cambiarIndice,
  cambiarTabla,
  clavesForaneas,
  nombreLibre,
  nombresDeIndices,
} from './operaciones.ts';
import { type Problema, repetidos } from './problema.ts';
import { revisarRelacion } from './revision-mysql.ts';
import type { TipoComun } from './tipos-comun.ts';
import { indicePostgres } from './tipos-postgres.ts';

/** Lo que distingue a un motor al revisar un diagrama. Lo demás es común a SQL. */
export interface ReglasRevision {
  motor: Motor;
  tipos: readonly TipoComun[];
  comillas: Comillas;
  /** Escribe un nombre como en el script, con comillas si las necesita. */
  nombrar(nombre: string): string;
  /** Entre comillas hay que escribirlo así, si no da igual cómo. */
  guardado?(nombre: string): string;
  /** Qué tiene mal un nombre, además de estar vacío. */
  nombre(nombre: string): string | null;
  defecto(campo: Campo): Defecto;
  /** Cuántos campos admiten una clave y un índice. */
  maximoCampos: number;
  /** Lo que una condición no puede usar, porque no da siempre el mismo resultado. */
  variable?: RegExp;
  /** Lo mismo en la condición de un índice. Si falta, los índices no llevan condición. */
  variableIndice?: RegExp;
  /** Solo la clave primaria, y de un campo, puede numerarse sola. */
  autoincrementoSoloEnClave?: boolean;
  /** Repetir los campos de otro índice es un error, y no solo un desperdicio. */
  repetirIndiceFalla?: boolean;
  /** Dos nombres de índice iguales chocan en toda la base, y no solo en su tabla. */
  indicesEnTodaLaBase?: boolean;
  /** Un índice no puede llamarse como una tabla. */
  indicesComoTablas?: boolean;
  /** Los nombres de las restricciones no se repiten en toda la base. */
  restriccionesEnTodaLaBase?: boolean;
  /** Una restricción no puede llamarse como una tabla. */
  restriccionesComoTablas?: boolean;
  /** Si el motor sabe crear la base en el script. */
  conBase?: boolean;
  /** Lo que solo pasa en este motor. */
  propio?(contenido: ContenidoDiagrama, agregar: (p: Problema) => void): void;
}

const minusculas = (texto: string) => texto.toLowerCase();

/** Palabras que pueden aparecer en una condición sin ser el nombre de un campo. */
const PALABRAS = new Set(
  `and or not in is null isnull notnull like glob match between escape true false unknown distinct from
  case when then else end as cast collate nocase binary rtrim any some all exists select where
  integer int bigint smallint tinyint decimal numeric number real float double precision text varchar
  nvarchar varchar2 nvarchar2 char nchar byte max blob clob boolean bit date time datetime datetime2
  datetimeoffset timestamp interval year month day hour minute second weekday quarter week iso_week
  dayofyear to zone local with leading trailing both json object array scalar value strict lax
  regexp current_date current_time current_timestamp sysdate systimestamp mod div raw rowid`.split(
    /\s+/,
  ),
);

/** `:x`, `@x`, `$x` y `?` esperan un valor que nadie da. Y sin comillas, un nombre no empieza con un número ni lleva un emoji. */
const PARAMETRO =
  /(?<![\p{L}\p{N}_$#@])(?:[?:]|[@$](?=[\p{L}_@]))[\p{L}\p{N}_$#@]*|(?<![\p{L}\p{N}_$#@.])\d+(?!e[+-]?\d|x[\da-f])(?=[\p{L}_])[\p{L}\p{N}_]*|\p{So}/iu;

interface Usado {
  usado: string;
  citado: boolean;
  /** También es una palabra de SQL: solo cuenta si hay un campo que se llama así. */
  palabra?: boolean;
}

/** Lo que se puede comparar con algo sin ser un campo. */
const CON_VALOR =
  /^(?:and|or|not|null|true|false|unknown|end|current_date|current_time|current_timestamp|sysdate|systimestamp|year|month|day|hour|minute|second|distinct|from|is|like|collate)$/i;

/** Nombres que una condición usa como campos. */
function camposUsados(expresion: string, comillas: Comillas): Usado[] {
  const citados: string[] = [];
  const limpia = sinTextosComun(expresion, comillas, (n) => ` "${citados.push(n) - 1}" `).replace(
    /\bcollate\s+(?:"\d+"|\w+)/gi,
    ' ',
  );
  return [
    ...limpia.matchAll(
      /"(\d+)"|(?<![\p{L}\p{N}_$#@"])([\p{L}_][\p{L}\p{N}_$#]*)(?![\p{L}\p{N}_$#']|\s*[(])/gu,
    ),
  ].flatMap((m): Usado[] => {
    if (m[1]) return [{ usado: citados[Number(m[1])] ?? '', citado: true }];
    const usado = m[2] ?? '';
    if (!PALABRAS.has(minusculas(usado))) return [{ usado, citado: false }];
    const sigue = limpia.slice(m.index + usado.length);
    // `date > 0` compara un campo; `date '2026-01-31'` es una fecha.
    return /^\s*(?:[<>=!]|(?:in|is|like|between)\b)/i.test(sigue)
      ? [{ usado, citado: false, palabra: true }]
      : [];
  });
}

function revisarParametros(c: Campo, tipo: TipoComun): string | null {
  if (tipo.parametros === 'valores') {
    return c.valores.length ? null : tr('necesita al menos un valor permitido');
  }
  if (c.valores.length) return tr('no admite una lista de valores');
  if (!c.parametros) return tipo.obligatorio ? tr('necesita una longitud') : null;
  const [minimo, maximo] = tipo.limites ?? [0, 0];
  if (tipo.parametros === 'precision') {
    const [, p, e = '0'] = /^(\d+)(?:,(\d+))?$/.exec(c.parametros) ?? [];
    return p && +p >= minimo && +p <= maximo && +e <= +p
      ? null
      : tr('necesita una precisión de 1 a {maximo}, y no más decimales que la precisión', {
          maximo,
        });
  }
  if (tipo.parametros !== 'longitud' || !/^\d+$/.test(c.parametros)) {
    return tr('no admite ({parametros})', { parametros: c.parametros });
  }
  const n = Number(c.parametros);
  return n >= minimo && n <= maximo
    ? null
    : tr('admite de {minimo} a {maximo}', { minimo, maximo });
}

/** Busca lo que haría fallar el script en el motor, y da algunos consejos. */
export function revisarComun(contenido: ContenidoDiagrama, reglas: ReglasRevision): Problema[] {
  const problemas: Problema[] = [];
  const { tablas } = contenido;
  const base = opcionesBase(contenido);
  const agregar = (p: Problema) => problemas.push(p);
  const problemaNombre = (nombre: string) =>
    nombre.trim() ? reglas.nombre(nombre) : tr('no tiene nombre');

  if (reglas.conBase && base.crear) {
    const problema = problemaNombre(base.nombre);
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
      mensaje: tr('Hay más de una tabla llamada {nombre}.', { nombre: t.nombre }),
      tabla: t.id,
      arreglo: {
        etiqueta: tr('Llamarla {nombre}', { nombre }),
        aplicar: (c) => cambiarTabla(c, t.id, { nombre }),
      },
    });
  }

  for (const t of tablas) revisarTabla(contenido, t, reglas, problemaNombre, agregar);

  const todos = tablas.flatMap((t) => t.indices.map((i) => ({ t, i })));
  const deTablas = new Set(reglas.indicesComoTablas ? tablas.map((t) => minusculas(t.nombre)) : []);
  const choca = new Set(
    repetidos(
      todos,
      ({ t, i }) => i.nombre && `${reglas.indicesEnTodaLaBase ? '' : t.id}.${minusculas(i.nombre)}`,
    ),
  );
  for (const x of todos) {
    const comoTabla = deTablas.has(minusculas(x.i.nombre));
    if (!choca.has(x) && !comoTabla) continue;
    const nombre = nombreLibre(x.i.nombre, nombresDeIndices(contenido, x.t));
    agregar({
      nivel: 'error',
      mensaje: comoTabla
        ? tr('{tabla}: el índice {nombre} se llama como una tabla.', {
            tabla: x.t.nombre,
            nombre: x.i.nombre,
          })
        : tr('{tabla}: ya hay otro índice llamado {nombre}.', {
            tabla: x.t.nombre,
            nombre: x.i.nombre,
          }),
      tabla: x.t.id,
      arreglo: {
        etiqueta: tr('Llamarlo {nombre}', { nombre }),
        aplicar: (c) => cambiarIndice(c, x.t.id, x.i.id, { nombre }),
      },
    });
  }

  if (reglas.restriccionesEnTodaLaBase) {
    const checks = tablas.flatMap((t) => t.restricciones.map((r) => ({ t, r })));
    const nombres = new Set(tablas.map((t) => minusculas(t.nombre)));
    const comoTabla = checks.filter(
      ({ r }) => reglas.restriccionesComoTablas && nombres.has(minusculas(r.nombre)),
    );
    for (const { t, r } of new Set([
      ...repetidos(checks, ({ r }) => minusculas(r.nombre)),
      ...comoTabla,
    ])) {
      agregar({
        nivel: 'error',
        mensaje: tr(
          'Otra restricción o una tabla ya se llama {nombre}, y en {motor} no se pueden repetir.',
          { nombre: r.nombre, motor: nombreMotor(reglas.motor) },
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
  }

  for (const r of contenido.relaciones) revisarRelacion(contenido, r, agregar);
  reglas.propio?.(contenido, agregar);

  return problemas.sort((a, b) => Number(a.nivel === 'aviso') - Number(b.nivel === 'aviso'));
}

function revisarTabla(
  contenido: ContenidoDiagrama,
  t: Tabla,
  reglas: ReglasRevision,
  problemaNombre: (nombre: string) => string | null,
  agregar: (p: Problema) => void,
): void {
  const tabla = t.nombre || tr('Sin nombre');
  const motor = nombreMotor(reglas.motor);
  const error = (mensaje: string, extra: Partial<Problema> = {}) =>
    agregar({ nivel: 'error', mensaje, tabla: t.id, ...extra });
  const arreglarCampo = (c: Campo, etiqueta: string, datos: Partial<Campo>) => ({
    etiqueta,
    aplicar: (x: ContenidoDiagrama) => cambiarCampo(x, t.id, c.id, datos),
  });

  const problema = problemaNombre(t.nombre);
  if (problema) {
    error(
      tr('Una tabla {problema}{resto}.', { problema, resto: t.nombre.trim() && `: ${t.nombre}` }),
    );
  }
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
  for (const c of t.campos) {
    const lugar = `${tabla}.${c.nombre || tr('sin nombre')}`;
    const enNombre = problemaNombre(c.nombre);
    if (enNombre) error(tr('{lugar}: el campo {enNombre}.', { lugar, enNombre }), { campo: c.id });

    const tipo = reglas.tipos.find((x) => x.nombre === c.tipo);
    const enTipo = tipo ? revisarParametros(c, tipo) : tr('no es un tipo de {motor}', { motor });
    if (enTipo) {
      const inicial = tipo?.inicial;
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
    const iguales = repetidos(c.valores, (x) => x);
    if (iguales.length && !foraneas.has(c.id)) {
      error(tr('{lugar}: el valor {valor} está repetido.', { lugar, valor: iguales[0] }), {
        campo: c.id,
        arreglo: arreglarCampo(c, tr('Quitar los repetidos'), { valores: [...new Set(c.valores)] }),
      });
    }
    const defecto = reglas.defecto(c);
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
    if (c.autoincremento && reglas.autoincrementoSoloEnClave && !(c.pk && pk.length === 1)) {
      error(
        tr('{lugar}: en {motor}, un autoincremento debe ser toda la clave primaria.', {
          lugar,
          motor,
        }),
        {
          campo: c.id,
          arreglo: arreglarCampo(c, tr('Quitar el autoincremento'), { autoincremento: false }),
        },
      );
    }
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

  revisarIndices(contenido, t, reglas, problemaNombre, error, agregar);

  if (!reglas.restriccionesEnTodaLaBase) {
    for (const r of repetidos(t.restricciones, (r) => minusculas(r.nombre))) {
      error(
        tr('{tabla} tiene más de una restricción llamada {nombre}.', { tabla, nombre: r.nombre }),
        {
          arreglo: {
            etiqueta: tr('Quitarle el nombre'),
            aplicar: (c) =>
              cambiarTabla(c, t.id, {
                restricciones: t.restricciones.map((x) =>
                  x.id === r.id ? { ...x, nombre: '' } : x,
                ),
              }),
          },
        },
      );
    }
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
    for (const mensaje of revisarCondicion(t, r.expresion, reglas, reglas.variable)) {
      error(`${nombre} ${mensaje}.`);
    }
  }
}

/** Lo que tiene mal la condición de un CHECK o de un índice parcial. */
function revisarCondicion(
  t: Tabla,
  expresion: string,
  { comillas, motor, nombrar, guardado }: ReglasRevision,
  prohibido: RegExp | undefined,
): string[] {
  if (!expresionCerradaComun(expresion, comillas)) {
    return [tr('tiene paréntesis o comillas sin cerrar, o un comentario')];
  }
  const limpia = sinTextosComun(expresion, comillas);
  // Solo SQL Server admite `#x` como nombre.
  const almohadilla = motor === 'sqlserver' ? null : /(?<![\p{L}\p{N}_$])#\S*/u.exec(limpia);
  const [variable] = prohibido?.exec(limpia) ?? PARAMETRO.exec(limpia) ?? almohadilla ?? [];
  if (variable) {
    return [
      tr('usa {usa}, y {motor} no lo admite ahí', {
        usa: variable.replace(/\s*\($/, '()'),
        motor: nombreMotor(motor),
      }),
    ];
  }
  const malos = camposUsados(expresion, comillas).flatMap(({ usado, citado, palabra }) => {
    const campo = t.campos.find((c) => minusculas(c.nombre) === minusculas(usado));
    if (!campo && palabra && CON_VALOR.test(usado)) return [];
    if (!campo) return [tr('usa {usado}, que no es un campo de la tabla', { usado })];
    const escrito = nombrar(campo.nombre);
    const bien = citado
      ? !guardado || guardado(campo.nombre) === usado
      : minusculas(escrito) === minusculas(usado);
    return bien ? [] : [tr('usa {usado}, que ahí se escribe {escrito}', { usado, escrito })];
  });
  return [...new Set(malos)];
}

function revisarIndices(
  contenido: ContenidoDiagrama,
  t: Tabla,
  reglas: ReglasRevision,
  problemaNombre: (nombre: string) => string | null,
  error: (mensaje: string, extra?: Partial<Problema>) => void,
  agregar: (p: Problema) => void,
): void {
  const tabla = t.nombre || tr('Sin nombre');
  const borrar = (i: Indice) => ({
    etiqueta: tr('Borrar el índice'),
    aplicar: (c: ContenidoDiagrama) =>
      cambiarTabla(c, t.id, { indices: t.indices.filter((x) => x.id !== i.id) }),
  });
  const claves = [
    { nombre: tr('la clave primaria'), campos: t.campos.filter((c) => c.pk).map((c) => c.id) },
    ...t.campos
      .filter((c) => c.unico)
      .map((c) => ({
        nombre: tr('el campo único {nombre}', { nombre: c.nombre }),
        campos: [c.id],
      })),
  ];
  const indices = t.indices.map((i) => ({
    nombre: tr('el índice {nombre}', { nombre: i.nombre }),
    campos: i.campos,
  }));
  const foraneas = contenido.relaciones
    .filter((r) => r.origen === t.id)
    .map((r) => ({ nombre: tr('una clave foránea'), campos: r.pares.map((p) => p.origen) }));

  const tipoDe = (c: Campo) => reglas.tipos.find((x) => x.nombre === c.tipo);
  const sinIndice = (c: Campo) => {
    const no = tipoDe(c)?.sinIndice;
    return no === 'sin largo' ? !c.parametros : no;
  };
  const avisados = new Set<string>();
  for (const { nombre, campos, clave } of [
    ...claves.map((x) => ({ ...x, clave: true })),
    ...[...indices, ...foraneas].map((x) => ({ ...x, clave: false })),
  ]) {
    const malo = t.campos.find(
      (c) =>
        campos.includes(c.id) &&
        (sinIndice(c) || (clave && tipoDe(c)?.sinClave)) &&
        !avisados.has(c.id),
    );
    if (malo) {
      avisados.add(malo.id);
      error(
        tr('{tabla}.{nombre}: un campo {tipo} no puede estar en {nombre2}.', {
          tabla,
          nombre: malo.nombre,
          tipo: malo.tipo,
          nombre2: nombre,
        }),
        {
          campo: malo.id,
          // El tipo de una clave foránea lo pone el campo al que apunta: se arregla allí.
          ...(!clavesForaneas(contenido).has(malo.id) &&
            tipoDe(malo)?.inicial && {
              arreglo: {
                etiqueta: tr('Usar {tipo}({inicial})', {
                  tipo: malo.tipo,
                  inicial: tipoDe(malo)?.inicial,
                }),
                aplicar: (c) =>
                  cambiarCampo(c, t.id, malo.id, { parametros: tipoDe(malo)?.inicial ?? '' }),
              },
            }),
        },
      );
    }
    if (campos.length > reglas.maximoCampos) {
      error(
        tr('{tabla}: {nombre} tiene más de {maximo} campos.', {
          tabla,
          nombre,
          maximo: reglas.maximoCampos,
        }),
      );
    }
  }

  t.indices.forEach((i, n) => {
    const enNombre = problemaNombre(i.nombre);
    if (enNombre) error(tr('{tabla}: un índice {enNombre}.', { tabla, enNombre }));
    const nombre = tr('{tabla}: el índice {resto}', { tabla, resto: i.nombre || tr('sin nombre') });
    if (!i.campos.length) {
      error(tr('{nombre} no tiene campos.', { nombre }), { arreglo: borrar(i) });
      return;
    }
    const { donde } = indicePostgres(i);
    if (donde.trim()) {
      for (const mensaje of revisarCondicion(t, donde, reglas, reglas.variableIndice)) {
        error(`${nombre} ${mensaje}.`);
      }
      return;
    }
    const mismos = (x: string[]) => x.join() === i.campos.join();
    const comoClave = claves.some((x) => mismos(x.campos));
    const comoIndice = t.indices.some(
      (x, m) =>
        x !== i &&
        !indicePostgres(x).donde.trim() &&
        mismos(x.campos) &&
        (m < n || (x.unico && !i.unico)),
    );
    if (!comoClave && !comoIndice) return;
    if (i.unico && !reglas.repetirIndiceFalla) return;
    agregar({
      nivel: reglas.repetirIndiceFalla ? 'error' : 'aviso',
      mensaje: tr('{nombre} sobra, porque una clave u otro índice ya cubre los mismos campos.', {
        nombre,
      }),
      tabla: t.id,
      arreglo: borrar(i),
    });
  });
}
