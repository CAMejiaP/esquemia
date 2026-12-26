import { tipoDe } from './cambios/campos.ts';
import {
  type Area,
  type Campo,
  CLASES_OBJETO,
  type ClaseObjeto,
  type ContenidoDiagrama,
  type Indice,
  type Objeto,
  type Relacion,
  type Tabla,
  type TipoPropio,
} from './diagrama.ts';
import { areaDe, cajaTabla } from './geometria.ts';
import { type Frase, tr } from './idioma.ts';
import { type Motor, nombreMotor } from './motor.ts';
import { nombreClase, sqlDe, vistaMongo } from './objetos.ts';
import { esUnica } from './operaciones.ts';
import { tipoRelacion } from './operaciones-relacion.ts';
import { rutaCampo } from './tipos-mongo.ts';
import { campoPostgres, indicePostgres } from './tipos-postgres.ts';
import { esHeredado, madresDe, nombreConParametros, nombreDeTipo } from './tipos-propios.ts';

/** El documento que explica una base: qué dice, sin decidir cómo se ve. */
export interface Documentacion {
  titulo: string;
  descripcion: string;
  /** «MySQL · 6 tablas · 5 relaciones». */
  resumen: string;
  /** De una propuesta que nadie aprobó todavía. */
  sinAprobar: boolean;
  grupos: GrupoTablas[];
  /** Los que alguien creó en PostgreSQL. */
  tipos: TipoDocumentado[];
  relaciones: { columnas: string[]; filas: string[][] };
  objetos: { titulo: string; objetos: ObjetoDocumentado[] }[];
  notas: string[];
}

export interface GrupoTablas {
  /** Las tablas de un área van juntas. Si no hay áreas, hay un solo grupo. */
  nombre: string;
  tablas: TablaDocumentada[];
}
export interface TablaDocumentada {
  nombre: string;
  comentario: string;
  campos: CampoDocumentado[];
  /** Condiciones, índices y lo demás que vale para la tabla entera. */
  reglas: string[];
}
export interface CampoDocumentado {
  nombre: string;
  tipo: string;
  obligatorio: boolean;
  comentario: string;
  /** Lo que el diagrama ya dice del campo. */
  detalles: string[];
}
export interface TipoDocumentado {
  nombre: string;
  comentario: string;
  /** Qué es, y lo que lleva o exige. */
  reglas: string[];
}
export interface ObjetoDocumentado {
  nombre: string;
  descripcion: string;
  /** Vacío si no se pidió. */
  codigo: string;
}

export interface OpcionesDocumentacion {
  titulo: string;
  conCodigo: boolean;
  conNotas: boolean;
  sinAprobar: boolean;
}

/** Una lista cerrada puede tener miles de valores: en el documento van los primeros. */
const MAXIMO_VALORES = 60;
function valoresEscritos(valores: string[]): string {
  const primeros = valores.slice(0, MAXIMO_VALORES).join(', ');
  const mas = valores.length - MAXIMO_VALORES;
  return mas > 0 ? tr('{valores} y {n} más', { valores: primeros, n: mas }) : primeros;
}

const llamar = (nombre: string) => nombre || tr('Sin nombre');

/** Cuántos hay: «1 tabla», «6 tablas». */
const contar = (n: number, uno: Frase, varios: Frase) => `${n} ${tr(n === 1 ? uno : varios)}`;

const TITULO_OBJETOS: Record<ClaseObjeto, Frase> = {
  vista: 'Vistas',
  funcion: 'Funciones',
  procedimiento: 'Procedimientos',
  trigger: 'Triggers',
};
const CUENTA_OBJETOS: Record<ClaseObjeto, [Frase, Frase]> = {
  vista: ['vista', 'vistas'],
  funcion: ['función', 'funciones'],
  procedimiento: ['procedimiento', 'procedimientos'],
  trigger: ['trigger', 'triggers'],
};

const enOrdenDeClase = (c: ContenidoDiagrama): [ClaseObjeto, Objeto[]][] =>
  CLASES_OBJETO.flatMap((clase): [ClaseObjeto, Objeto[]][] => {
    const suyos = (c.objetos ?? []).filter((o) => o.clase === clase);
    return suyos.length ? [[clase, suyos]] : [];
  });

export function resumir(motor: Motor, c: ContenidoDiagrama): string {
  const mongo = motor === 'mongodb';
  return [
    nombreMotor(motor),
    mongo
      ? contar(c.tablas.length, 'colección', 'colecciones')
      : contar(c.tablas.length, 'tabla', 'tablas'),
    mongo
      ? contar(c.relaciones.length, 'referencia', 'referencias')
      : contar(c.relaciones.length, 'relación', 'relaciones'),
    ...(c.tipos?.length ? [contar(c.tipos.length, 'tipo propio', 'tipos propios')] : []),
    ...enOrdenDeClase(c).map(([clase, o]) => contar(o.length, ...CUENTA_OBJETOS[clase])),
  ].join(' · ');
}

/** Las tablas en los mismos grupos que se ven en el lienzo. */
export function gruposDe(c: ContenidoDiagrama): { nombre: string; area?: Area; tablas: Tabla[] }[] {
  const areas = c.areas ?? [];
  const porArea = Map.groupBy(c.tablas, (t) => areaDe(areas, cajaTabla(t)));
  const grupos = areas.flatMap((a) => {
    const tablas = porArea.get(a);
    return tablas ? [{ nombre: llamar(a.nombre), area: a, tablas }] : [];
  });
  const sueltas = porArea.get(undefined);
  if (!sueltas) return grupos;
  const mongo = c.tablas.some((t) => t.campos.some((x) => x.mongo));
  const nombre = grupos.length
    ? mongo
      ? tr('Otras colecciones')
      : tr('Otras tablas')
    : mongo
      ? tr('Colecciones')
      : tr('Tablas');
  return [...grupos, { nombre, tablas: sueltas }];
}

/** El tipo como se escribe en el motor. Los valores de una lista cerrada van aparte, si no se piden. */
export function tipoDocumentado(
  motor: Motor,
  d: ContenidoDiagrama,
  c: Campo,
  conValores = false,
): string {
  if (motor === 'mongodb') return `${c.tipo}${c.mongo?.lista ? '[]' : ''}`;
  const propio = nombreDeTipo(d, c);
  if (propio) return propio;
  const tipo = tipoDe(motor, c);
  return !conValores && c.valores.length && tipo.includes("'")
    ? `${c.tipo}${campoPostgres(c).lista ? '[]' : ''}`
    : tipo;
}

/** Lo que MongoDB comprueba en un campo, además de su tipo. */
export function limitesDe(c: Campo): string[] {
  const m = c.mongo;
  const texto = c.tipo === 'string';
  const limites: [string | undefined, Frase, Frase][] = [
    [m?.minimo, 'Largo mínimo: {n}', 'Mínimo: {n}'],
    [m?.maximo, 'Largo máximo: {n}', 'Máximo: {n}'],
  ];
  return [
    ...limites.map(([n, letras, valor]) => n && tr(texto ? letras : valor, { n })),
    m?.patron && tr('Cumple el patrón {patron}', { patron: m.patron }),
    m?.minElementos && tr('Mínimo de elementos: {n}', { n: m.minElementos }),
    m?.maxElementos && tr('Máximo de elementos: {n}', { n: m.maxElementos }),
    m?.sinRepetir && tr('Sin elementos repetidos'),
    m?.aceptaNull && tr('Puede ser null'),
  ].filter((x): x is string => !!x);
}

function detallesDe(
  motor: Motor,
  t: Tabla,
  c: Campo,
  apunta: string[],
  vieneDe: string | undefined,
): string[] {
  const claves = t.campos.filter((x) => x.pk).length;
  return [
    c.pk &&
      (motor === 'mongodb'
        ? tr('Identifica cada documento')
        : claves > 1
          ? tr('Parte de la clave primaria')
          : tr('Clave primaria')),
    vieneDe !== undefined && tr('Heredado de {tabla}', { tabla: vieneDe }),
    c.autoincremento && tr('Se numera solo'),
    ...apunta.map((tabla) =>
      motor === 'mongodb'
        ? c.mongo?.lista
          ? tr('Guarda varios _id de {tabla}', { tabla })
          : tr('Guarda el _id de {tabla}', { tabla })
        : tr('Apunta a {tabla}', { tabla }),
    ),
    c.unico && tr('No se repite'),
    // Los de un tipo propio se dicen una vez, donde se explica ese tipo.
    c.valores.length > 0 &&
      !campoPostgres(c).propio &&
      tr('Valores: {valores}', { valores: valoresEscritos(c.valores) }),
    ...limitesDe(c),
    c.porDefecto !== null && tr('Por defecto: {valor}', { valor: c.porDefecto || "''" }),
    campoPostgres(c).actualizar && tr('Cambia solo cada vez que se modifica la fila'),
  ].filter((x): x is string => !!x);
}

function indiceEscrito(t: Tabla, i: Indice): string {
  const { metodo, donde } = indicePostgres(i);
  const nombres = i.campos.flatMap((id) => {
    const campo = t.campos.find((c) => c.id === id);
    if (!campo) return [];
    const baja = i.mongo?.descendentes.includes(id);
    return `${rutaCampo(t.campos, campo)}${baja ? ` (${tr('de mayor a menor')})` : ''}`;
  });
  const extras = [
    i.unico && tr('no se repite'),
    i.mongo?.texto && tr('para buscar palabras'),
    metodo !== 'btree' && metodo.toUpperCase(),
    donde && tr('solo donde {condicion}', { condicion: donde }),
    i.mongo?.caduca && tr('se borra a los {n} segundos', { n: i.mongo.caduca }),
  ].filter(Boolean);
  const nombre = i.nombre ? tr('Índice {nombre}', { nombre: i.nombre }) : tr('Índice');
  return `${nombre}: ${nombres.join(', ')}${extras.length ? ` (${extras.join(', ')})` : ''}`;
}

/** Qué hace una colección con un documento que no cumple. */
export const reglasMongo = (t: Tabla): string[] => [
  ...(t.mongo?.cerrada ? [tr('Rechaza los campos que no están en esta lista')] : []),
  ...(t.mongo?.accion === 'warn'
    ? [tr('Un documento que no cumple se guarda igual, y queda un aviso en el servidor')]
    : []),
];

const reglasDe = (t: Tabla, madres: string[]): string[] => [
  ...(madres.length
    ? [
        tr('Hereda de {tablas}: sus filas también aparecen al consultar ahí', {
          tablas: madres.join(', '),
        }),
      ]
    : []),
  ...reglasMongo(t),
  ...t.restricciones.map((x) => tr('Se comprueba que {condicion}', { condicion: x.expresion })),
  ...t.indices.map((i) => indiceEscrito(t, i)),
];

/** Qué lleva dentro un tipo propio, o qué comprueba. */
export function reglasDeTipo(c: ContenidoDiagrama, t: TipoPropio): string[] {
  if (t.clase === 'lista') {
    return [tr('Valores: {valores}', { valores: valoresEscritos(t.valores) })];
  }
  if (t.clase === 'regla') {
    const tipo = `${t.tipo}${t.parametros && `(${t.parametros})`}`;
    return [
      tr('Se guarda como {tipo}', { tipo }),
      ...(t.regla.trim()
        ? [tr('Se comprueba que {condicion}', { condicion: t.regla.trim() })]
        : []),
    ];
  }
  if (t.clase === 'otro') return [tr('Ya está en la base: Esquemia no lo crea')];
  return t.campos.map((p) => {
    const suelto = `${p.tipo}${p.parametros && `(${p.parametros})`}${p.lista ? '[]' : ''}`;
    return `${llamar(p.nombre)}: ${nombreDeTipo(c, p) ?? suelto}`;
  });
}

const AL_BORRAR: Record<Relacion['alBorrar'], Frase> = {
  RESTRICT: 'No deja, si está en uso',
  'NO ACTION': 'No deja, si está en uso',
  CASCADE: 'Se borran también',
  'SET NULL': 'Quedan sin ese dato',
  'SET DEFAULT': 'Quedan con su valor por defecto',
};

function relacionesDe(motor: Motor, c: ContenidoDiagrama): Documentacion['relaciones'] {
  const mongo = motor === 'mongodb';
  const tablas = new Map(c.tablas.map((t) => [t.id, t]));
  const lado = (t: Tabla, ids: string[]) =>
    `${llamar(t.nombre)}.${ids
      .map((id) => {
        const campo = t.campos.find((x) => x.id === id);
        return campo ? rutaCampo(t.campos, campo) : '?';
      })
      .join(', ')}`;
  const filas = c.relaciones.flatMap((r) => {
    const [origen, destino] = [tablas.get(r.origen), tablas.get(r.destino)];
    if (!origen || !destino) return [];
    const datos = { a: llamar(destino.nombre), b: llamar(origen.nombre) };
    const unica = esUnica(c, r);
    const significa = mongo
      ? tipoRelacion(c, r) === 'muchos-muchos'
        ? tr('Cada documento de {b} guarda varios de {a}', datos)
        : tr('Cada documento de {b} guarda uno de {a}', datos)
      : unica
        ? tr('Una fila de {a}, una de {b}', datos)
        : tr('Una fila de {a}, varias de {b}', datos);
    return [
      [
        lado(
          origen,
          r.pares.map((p) => p.origen),
        ),
        lado(
          destino,
          r.pares.map((p) => p.destino),
        ),
        significa,
        ...(mongo ? [] : [tr(AL_BORRAR[r.alBorrar])]),
      ],
    ];
  });
  return {
    columnas: [
      tr('Desde'),
      tr('Hacia'),
      tr('Qué significa'),
      ...(mongo ? [] : [tr('Al borrar el destino')]),
    ],
    filas,
  };
}

export function documentar(
  motor: Motor,
  c: ContenidoDiagrama,
  { titulo, conCodigo, conNotas, sinAprobar }: OpcionesDocumentacion,
): Documentacion {
  const nombres = new Map(c.tablas.map((t) => [t.id, llamar(t.nombre)]));
  const tablaDe = new Map(c.tablas.flatMap((t) => t.campos.map((x) => [x.id, llamar(t.nombre)])));
  const apunta = new Map<string, Set<string>>();
  for (const r of c.relaciones) {
    for (const p of r.pares) {
      const suyas = apunta.get(p.origen) ?? new Set();
      apunta.set(p.origen, suyas.add(nombres.get(r.destino) ?? '?'));
    }
  }
  return {
    titulo: titulo.trim() || tr('Sin nombre'),
    descripcion: c.descripcion?.trim() ?? '',
    resumen: resumir(motor, c),
    sinAprobar,
    grupos: gruposDe(c).map(({ nombre, tablas }) => ({
      nombre,
      tablas: tablas.map((t) => ({
        nombre: llamar(t.nombre),
        comentario: t.comentario.trim(),
        campos: t.campos.map((x) => ({
          nombre: motor === 'mongodb' ? rutaCampo(t.campos, x) : llamar(x.nombre),
          tipo: tipoDocumentado(motor, c, x),
          obligatorio: !x.nulo,
          comentario: x.comentario.trim(),
          detalles: detallesDe(
            motor,
            t,
            x,
            [...(apunta.get(x.id) ?? [])],
            tablaDe.get(campoPostgres(x).heredado ?? ''),
          ),
        })),
        reglas: reglasDe(
          t,
          madresDe(t).map((id) => nombres.get(id) ?? '?'),
        ),
      })),
    })),
    tipos: (c.tipos ?? []).map((t) => ({
      nombre: nombreConParametros({ ...t, nombre: llamar(t.nombre) }),
      comentario: t.comentario.trim(),
      reglas: reglasDeTipo(c, t),
    })),
    relaciones: relacionesDe(motor, c),
    objetos: enOrdenDeClase(c).map(([clase, objetos]) => ({
      titulo: tr(TITULO_OBJETOS[clase]),
      objetos: objetos.map((o) => ({
        nombre: llamar(o.nombre),
        descripcion: o.descripcion?.trim() ?? '',
        codigo: !conCodigo ? '' : motor === 'mongodb' ? vistaMongo(c, o) : sqlDe(motor, c, o, true),
      })),
    })),
    notas: conNotas ? (c.notas ?? []).map((n) => n.texto.trim()).filter(Boolean) : [],
  };
}

// --- Lo que falta por describir ---

export interface PorDescribir {
  clase: 'tabla' | 'campo' | 'objeto';
  id: string;
  /** En un campo, la tabla que lo lleva. */
  tabla: string;
  nombre: string;
  /** Qué es: el tipo de un campo, o si es una vista. */
  que: string;
  falta: boolean;
}

/**
 * Lo que necesita que una persona diga para qué sirve. Una clave o una referencia no: el documento ya
 * dice qué son. Lo heredado se describe en la tabla de la que viene.
 */
export function porDescribir(motor: Motor, c: ContenidoDiagrama): PorDescribir[] {
  const enlazan = new Set(c.relaciones.flatMap((r) => r.pares.map((p) => p.origen)));
  return [
    ...c.tablas.flatMap((t): PorDescribir[] => [
      {
        clase: 'tabla',
        id: t.id,
        tabla: t.id,
        nombre: llamar(t.nombre),
        que: motor === 'mongodb' ? tr('Colección') : tr('Tabla'),
        falta: !t.comentario.trim(),
      },
      ...t.campos
        .filter((x) => !x.pk && !enlazan.has(x.id) && !esHeredado(x))
        .map(
          (x): PorDescribir => ({
            clase: 'campo',
            id: x.id,
            tabla: t.id,
            nombre: `${llamar(t.nombre)}.${rutaCampo(t.campos, x)}`,
            que: tipoDocumentado(motor, c, x),
            falta: !x.comentario.trim(),
          }),
        ),
    ]),
    ...(c.objetos ?? []).map(
      (o): PorDescribir => ({
        clase: 'objeto',
        id: o.id,
        tabla: '',
        nombre: llamar(o.nombre),
        que: nombreClase(o.clase),
        falta: !o.descripcion?.trim(),
      }),
    ),
  ];
}
