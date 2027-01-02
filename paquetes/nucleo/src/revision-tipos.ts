import { opcionesDe } from './cambios/campos.ts';
import { expresionCanonica } from './cambios/expresion.ts';
import type { Campo, ContenidoDiagrama, TipoPropio } from './diagrama.ts';
import { tr } from './idioma.ts';
import { crearId, nombreLibre, normalizar } from './operaciones.ts';
import { expresionCerradaPostgres, sinTextos } from './postgres.ts';
import { type Problema, repetidos } from './problema.ts';
import {
  camposUsados,
  FUERA_DE_LA_FILA,
  problemaNombre,
  revisarParametros,
  revisarValores,
} from './revision-postgres.ts';
import { tipoPostgres } from './tipos-postgres.ts';
import {
  cambiarTipo,
  esHeredado,
  extensionesDe,
  madresDe,
  nombresDeTipos,
  todasSusMadres,
} from './tipos-propios.ts';

/** Otras formas de escribir los tipos de PostgreSQL. */
const ALIAS = new Set(
  `int int2 int4 int8 float float4 float8 bool decimal dec character bpchar name serial bigserial
  smallserial oid record void trigger any anyelement`.split(/\s+/),
);

const FORMA_PARAMETROS = /^[\p{L}\p{N}_ ,.-]*$/u;

/** Lo que haría fallar los tipos propios y lo que se hereda. */
export function revisarTipos(contenido: ContenidoDiagrama, agregar: (p: Problema) => void): void {
  const { tipos = [], tablas } = contenido;
  const deTablas = new Set(tablas.map((t) => t.nombre));
  const vistos = new Set<string>();
  for (const t of tipos) {
    const error = (mensaje: string, arreglo?: Problema['arreglo']) =>
      agregar({ nivel: 'error', mensaje, tipo: t.id, ...(arreglo && { arreglo }) });
    const lugar = tr('El tipo {nombre}', { nombre: t.nombre || tr('sin nombre') });
    const problema = problemaNombre(t.nombre);
    if (problema) error(tr('Un tipo {problema}.', { problema }));
    else if (
      vistos.has(t.nombre) ||
      deTablas.has(t.nombre) ||
      (t.clase !== 'otro' && (ALIAS.has(t.nombre) || tipoPostgres(t.nombre)))
    ) {
      const nombre = nombreLibre(`${t.nombre}_2`, nombresDeTipos(contenido), (x) => x);
      error(
        vistos.has(t.nombre)
          ? tr('Hay más de un tipo llamado {nombre}.', { nombre: t.nombre })
          : deTablas.has(t.nombre)
            ? tr('{lugar} se llama como una tabla, y PostgreSQL no lo admite.', { lugar })
            : tr('{lugar} se llama como uno que PostgreSQL ya tiene.', { lugar }),
        {
          etiqueta: tr('Llamarlo {nombre}', { nombre }),
          aplicar: (c) => cambiarTipo(c, t.id, { nombre }),
        },
      );
    }
    // `geometry(Point)` y `geometry(Polygon)` son dos, y ninguno lo crea Esquemia.
    if (t.clase !== 'otro') vistos.add(t.nombre);
    for (const mensaje of revisarClase(t)) error(`${lugar} ${mensaje}.`);
    const repetido = t.clase === 'lista' && repetidos(t.valores, (x) => x)[0];
    if (repetido) {
      error(tr('{lugar} tiene repetido el valor {valor}.', { lugar, valor: repetido }), {
        etiqueta: tr('Quitar los repetidos'),
        aplicar: (c) => cambiarTipo(c, t.id, { valores: [...new Set(t.valores)] }),
      });
    }
  }
  revisarHerencia(contenido, agregar);
  if (extensionesDe(contenido).includes('vector')) {
    agregar({
      nivel: 'aviso',
      mensaje: tr(
        'Los tipos vector, halfvec y sparsevec son de pgvector, que tiene que estar instalado en tu servidor.',
      ),
    });
  }
}

function revisarClase(t: TipoPropio): string[] {
  if (t.clase === 'lista') return [revisarValores(t.valores) ?? []].flat();
  if (t.clase === 'otro') {
    return FORMA_PARAMETROS.test(t.parametros)
      ? []
      : [tr('no admite ({parametros})', { parametros: t.parametros })];
  }
  if (t.clase === 'regla') {
    const enTipo = revisarParametros({ ...t, valores: [] });
    if (enTipo) return [`${t.tipo} ${enTipo}`];
    if (tipoPostgres(t.tipo)?.oculto || t.tipo === 'enum') {
      return [tr('tiene que partir de un tipo de PostgreSQL')];
    }
    return t.regla.trim() ? revisarRegla(t.regla) : [];
  }
  if (!t.campos.length) return [tr('no tiene campos')];
  const repetido = repetidos(t.campos, (p) => p.nombre)[0];
  return [
    ...(repetido
      ? [tr('tiene más de un campo llamado {nombre}', { nombre: repetido.nombre })]
      : []),
    ...t.campos.flatMap((p) => {
      const enNombre = problemaNombre(p.nombre);
      if (enNombre) return [tr('tiene un campo que {enNombre}', { enNombre })];
      const enTipo = p.propio === undefined && revisarParametros({ ...p, valores: [] });
      return enTipo ? [`(${p.nombre}): ${p.tipo} ${enTipo}`] : [];
    }),
  ];
}

/** Va entre los paréntesis de un CHECK: no puede cerrarlos antes de tiempo. */
function revisarRegla(regla: string): string[] {
  if (!expresionCerradaPostgres(regla)) {
    return [
      tr("tiene paréntesis o comillas sin cerrar, un comentario, o un texto como E'…' o $$…$$"),
    ];
  }
  const fuera = FUERA_DE_LA_FILA.exec(sinTextos(regla));
  if (fuera) {
    return [
      tr('usa {valor}, y solo puede mirar su propio valor', {
        valor: (fuera[1] ?? fuera[2] ?? '').toUpperCase(),
      }),
    ];
  }
  const [otro] = camposUsados(regla);
  return otro ? [tr('usa {otro}: en su regla, el valor se llama VALUE', { otro })] : [];
}

function revisarHerencia(c: ContenidoDiagrama, agregar: (p: Problema) => void): void {
  const conHijas = new Set(c.tablas.flatMap(madresDe));
  if (!conHijas.size) return;
  const porId = new Map(c.tablas.map((t) => [t.id, t]));
  for (const t of c.tablas) {
    const vistos = new Map<string, Campo>();
    for (const m of madresDe(t).flatMap((id) => porId.get(id)?.campos ?? [])) {
      const otro = vistos.get(m.nombre);
      if (otro && !mismoGuardado(otro, m)) {
        agregar({
          nivel: 'error',
          mensaje: tr(
            '{tabla} hereda dos campos llamados {nombre} con tipos distintos, y PostgreSQL no lo admite.',
            { tabla: t.nombre, nombre: m.nombre },
          ),
          tabla: t.id,
        });
      }
      vistos.set(m.nombre, m);
    }
    const regla = (x: string) => expresionCanonica(x, opcionesDe('postgresql'));
    for (const r of t.restricciones) {
      if (!r.nombre) continue;
      const madre = todasSusMadres(c.tablas, t).find((m) =>
        m.restricciones.some(
          (x) => x.nombre === r.nombre && regla(x.expresion) !== regla(r.expresion),
        ),
      );
      if (!madre) continue;
      agregar({
        nivel: 'error',
        mensaje: tr(
          '{tabla} tiene una condición llamada {nombre}, igual que otra distinta que hereda de {madre}, y PostgreSQL no lo admite.',
          { tabla: t.nombre, nombre: r.nombre, madre: madre.nombre },
        ),
        tabla: t.id,
      });
    }
    const suyos = new Map(
      t.campos.flatMap((x) => (esHeredado(x) ? [[x.postgres?.heredado ?? '', x.id]] : [])),
    );
    for (const r of c.relaciones) {
      if (!madresDe(t).includes(r.origen)) continue;
      const pares = r.pares.flatMap((p) => {
        const origen = suyos.get(p.origen);
        return origen ? [{ origen, destino: p.destino }] : [];
      });
      const origenes = new Set(pares.map((p) => p.origen));
      const yaEsta = c.relaciones.some(
        (x) => x.origen === t.id && x.pares.some((p) => origenes.has(p.origen)),
      );
      if (yaEsta || pares.length < r.pares.length) continue;
      agregar({
        nivel: 'aviso',
        mensaje: tr(
          '{tabla} hereda los campos de {madre}, pero no su relación con {destino}: PostgreSQL no hereda las claves foráneas.',
          {
            tabla: t.nombre,
            madre: porId.get(r.origen)?.nombre,
            destino: porId.get(r.destino)?.nombre,
          },
        ),
        tabla: t.id,
        arreglo: {
          etiqueta: tr('Repetir la relación aquí'),
          aplicar: (x) =>
            normalizar({
              ...x,
              relaciones: [...x.relaciones, { ...r, id: crearId(), origen: t.id, pares }],
            }),
        },
      });
    }
  }
  for (const r of c.relaciones) {
    const destino = porId.get(r.destino);
    if (!destino || !conHijas.has(r.destino)) continue;
    agregar({
      nivel: 'aviso',
      mensaje: tr(
        '{origen} apunta a {destino}, pero PostgreSQL solo acepta las filas de {destino}, y no las de las tablas que heredan de ella.',
        { origen: porId.get(r.origen)?.nombre, destino: destino.nombre },
      ),
      relacion: r.id,
    });
  }
}

const mismoGuardado = (a: Campo, b: Campo) =>
  a.tipo === b.tipo &&
  a.parametros === b.parametros &&
  a.valores.join('\0') === b.valores.join('\0') &&
  a.postgres?.propio === b.postgres?.propio &&
  !!a.postgres?.lista === !!b.postgres?.lista;

/** Al borrar la fila a la que apunta queda su valor por defecto: sin uno, queda vacío. */
export function revisarSetDefault(c: ContenidoDiagrama, agregar: (p: Problema) => void): void {
  for (const r of c.relaciones) {
    if (r.alBorrar !== 'SET DEFAULT' && r.alActualizar !== 'SET DEFAULT') continue;
    const t = c.tablas.find((x) => x.id === r.origen);
    const campo = t?.campos.find(
      (x) => r.pares.some((p) => p.origen === x.id) && x.porDefecto === null,
    );
    if (!t || !campo) continue;
    agregar({
      nivel: 'aviso',
      mensaje: campo.nulo
        ? tr('{tabla}.{campo} no tiene valor por defecto: SET DEFAULT lo dejará vacío.', {
            tabla: t.nombre,
            campo: campo.nombre,
          })
        : tr(
            '{tabla}.{campo} es obligatorio y no tiene valor por defecto: SET DEFAULT dará un error.',
            { tabla: t.nombre, campo: campo.nombre },
          ),
      tabla: t.id,
      campo: campo.id,
      relacion: r.id,
      ...(campo.nulo && {
        arreglo: {
          etiqueta: tr('Usar SET NULL'),
          aplicar: (x) => ({
            ...x,
            relaciones: x.relaciones.map((y) => {
              const nulo = (a: typeof y.alBorrar) => (a === 'SET DEFAULT' ? 'SET NULL' : a);
              return y.id === r.id
                ? { ...y, alBorrar: nulo(y.alBorrar), alActualizar: nulo(y.alActualizar) }
                : y;
            }),
          }),
        },
      }),
    });
  }
}
