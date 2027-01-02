import type { Campo, ContenidoDiagrama, ParteTipo, Tabla, TipoPropio } from '../diagrama.ts';
import { tr } from '../idioma.ts';
import {
  comentarioTipo,
  conParametros,
  extensionPostgres,
  nombrePostgres,
  partePostgres,
  textoPostgres,
  tipoPropioPostgres,
} from '../postgres.ts';
import { campoPostgres } from '../tipos-postgres.ts';
import { extensionesDe, madresDe, nuevoTipo, tiposEnOrden } from '../tipos-propios.ts';
import { opcionesDe } from './campos.ts';
import { expresionCanonica } from './expresion.ts';
import { type FotoBase, nombresReales } from './foto.ts';

/** Qué cambia en los tipos propios de PostgreSQL y en lo que heredan las tablas. */

export interface CambioTipo {
  antes: TipoPropio;
  despues: TipoPropio;
  nombre: boolean;
  /** Sus valores, sus campos, o la regla y el tipo del que parte. */
  contenido: boolean;
  comentario: boolean;
}

export interface CambioTipos {
  nuevos: TipoPropio[];
  /** Los que solo están en la base. */
  sobran: TipoPropio[];
  cambian: CambioTipo[];
}

const deParte = (p: ParteTipo) =>
  JSON.stringify([p.propio ?? conParametros(p).replace(/\s/g, ''), p.lista]);

/** El tipo del que parte y sus parámetros, sin lo que depende de cómo se escriba. */
const baseDe = (t: TipoPropio) => conParametros(t).replace(/\s/g, '');
const reglaDe = (t: TipoPropio) =>
  t.regla.trim() && expresionCanonica(t.regla, opcionesDe('postgresql'));

function contenidoDe(t: TipoPropio): string {
  if (t.clase === 'lista') return JSON.stringify(t.valores);
  if (t.clase === 'regla') return JSON.stringify([baseDe(t), reglaDe(t)]);
  if (t.clase === 'otro') return t.parametros.replace(/\s/g, '');
  // PostgreSQL no puede cambiar de orden los campos de un grupo.
  return JSON.stringify(t.campos.map((p) => [p.id, p.nombre, deParte(p)].join('\0')).sort());
}

export function compararTipos(antes: ContenidoDiagrama, despues: ContenidoDiagrama): CambioTipos {
  const viejos = new Map(antes.tipos?.map((t) => [t.id, t]));
  const r: CambioTipos = { nuevos: [], sobran: [], cambian: [] };
  for (const t of despues.tipos ?? []) {
    const suyo = viejos.get(t.id);
    viejos.delete(t.id);
    if (!suyo) {
      r.nuevos.push(t);
      continue;
    }
    const cambio = {
      antes: suyo,
      despues: t,
      nombre: suyo.nombre !== t.nombre,
      contenido: suyo.clase !== t.clase || contenidoDe(suyo) !== contenidoDe(t),
      // De uno que no crea Esquemia, el comentario no se lee.
      comentario: t.clase !== 'otro' && suyo.comentario !== t.comentario,
    };
    if (cambio.nombre || cambio.contenido || cambio.comentario) r.cambian.push(cambio);
  }
  r.sobran.push(...viejos.values());
  return r;
}

const sinEsquema = (escrito: string) => {
  const [, citado, simple] =
    /(?:^|\.)(?:"((?:[^"]|"")+)"|([^".]+))$/.exec(escrito.replace(/(\[\])+$/, '')) ?? [];
  return citado?.replaceAll('""', '"') ?? simple ?? '';
};

/**
 * Una lista de valores puede estar en cada campo o ser un tipo aparte, y en la base no se distingue:
 * se lee como la tenga el diagrama.
 */
export function comoEnElDiagrama(
  foto: FotoBase,
  diagrama: ContenidoDiagrama,
  anterior: ContenidoDiagrama | null,
): FotoBase {
  const { contenido, reales } = foto;
  const deCampo = new Map(diagrama.tablas.flatMap((t) => t.campos.map((c) => [c.id, c] as const)));
  const enDiagrama = new Set(diagrama.tipos?.map((t) => t.id));
  const tipos = new Map(contenido.tipos?.map((t) => [t.id, t]));
  const propios = contenido.tablas.flatMap((t) => t.campos);
  const enCampos = new Set(
    propios.flatMap((c) => {
      const d = deCampo.get(c.id);
      const propio = c.postgres?.propio ?? '';
      const suelta = d?.tipo === 'enum' && d.postgres?.propio === undefined;
      return suelta && tipos.get(propio)?.clase === 'lista' && !enDiagrama.has(propio)
        ? [propio]
        : [];
    }),
  );
  for (const id of enCampos) tipos.delete(id);
  const porId = new Map(propios.map((c) => [c.id, c]));
  const nombreReal = (c: Campo): string => {
    // Los que se siguen no se repiten: una lectura estropeada podría dar vueltas.
    const cadena = new Set([c]);
    for (const x of cadena) {
      const escrito = reales.tipos[x.id];
      if (escrito) return sinEsquema(escrito);
      const madre = porId.get(x.postgres?.heredado ?? '');
      if (madre) cadena.add(madre);
    }
    return '';
  };
  const cambiar = (c: Campo): Campo => {
    const { propio, ...resto } = campoPostgres(c);
    if (propio !== undefined) return enCampos.has(propio) ? { ...c, postgres: resto } : c;
    if (c.tipo !== 'enum' || deCampo.get(c.id)?.postgres?.propio === undefined) return c;
    const nombre = nombreReal(c);
    const suyo = [anterior, diagrama]
      .flatMap((x) => x?.tipos ?? [])
      .find((t) => t.clase === 'lista' && t.nombre === nombre && enDiagrama.has(t.id));
    if (!suyo) return c;
    if (!tipos.has(suyo.id)) {
      const { id } = suyo;
      tipos.set(id, nuevoTipo({ id, clase: 'lista', nombre, valores: c.valores }));
    }
    return { ...c, postgres: { ...resto, propio: suyo.id } };
  };
  const tablas = contenido.tablas.map((t) => ({ ...t, campos: t.campos.map(cambiar) }));
  const { tipos: _, ...sinTipos } = contenido;
  return {
    ...foto,
    contenido: { ...sinTipos, tablas, ...(tipos.size && { tipos: [...tipos.values()] }) },
  };
}

// --- Herencia ---

/** Las tablas de las que deja de heredar, y de las que empieza a hacerlo. */
export const cambioDeMadres = (antes: Tabla, despues: Tabla) => ({
  quitar: madresDe(antes).filter((id) => !madresDe(despues).includes(id)),
  poner: madresDe(despues).filter((id) => !madresDe(antes).includes(id)),
});

/** Dice si lo que le pasa a un campo ya llega desde una tabla madre que lo sigue siendo. */
export function llegaDeMadre(antes: ContenidoDiagrama, despues: ContenidoDiagrama) {
  const dueno = new Map<string, string>();
  for (const t of [...antes.tablas, ...despues.tablas]) {
    for (const c of t.campos) dueno.set(c.id, t.id);
  }
  const madres = (c: ContenidoDiagrama) => new Map(c.tablas.map((t) => [t.id, madresDe(t)]));
  const [viejas, nuevas] = [madres(antes), madres(despues)];
  return (tabla: string, viejo: Campo | undefined, nuevo: Campo | undefined): boolean => {
    const heredados = [viejo, nuevo].flatMap((c) => (c ? [c.postgres?.heredado] : []));
    const [uno] = heredados;
    if (uno === undefined || heredados.some((x) => x !== uno)) return false;
    const madre = dueno.get(uno) ?? '';
    return !!viejas.get(tabla)?.includes(madre) && !!nuevas.get(tabla)?.includes(madre);
  };
}

// --- El script ---

interface Ayuda {
  nombreNuevo(...partes: string[]): string;
  renombres(pares: { de: string; a: string }[]): { de: string; a: string }[];
  advertir(mensaje: string): void;
}

export interface PlanTipos {
  /** Va fuera de la transacción: un valor recién agregado no se puede usar en la misma. */
  anadir: string[];
  /** Antes de crear tablas. */
  poner: string[];
  /** Los que se vuelven a crear: hay que pasar a cada campo que los usa. */
  rehechos: Set<string>;
  /** Cuando ya ningún campo los usa. */
  quitar: string[];
  /** Los campos que un grupo ya no tiene, y otras tablas guardan. */
  quitarPartes: string[];
  /** Los usa algo que la persona decide si borra. */
  borrar: string[];
  comentarios: string[];
}

export function planearTipos(
  { nuevos, sobran, cambian }: CambioTipos,
  foto: FotoBase,
  despues: ContenidoDiagrama,
  ayuda: Ayuda,
): PlanTipos {
  const antes = foto.contenido;
  const viejos = antes.tipos ?? [];
  const r: PlanTipos = {
    anadir: [],
    poner: [],
    rehechos: new Set(),
    quitar: [],
    quitarPartes: [],
    borrar: [],
    comentarios: [],
  };
  const palabra = (t: TipoPropio) => (t.clase === 'regla' ? 'DOMAIN' : 'TYPE');
  const usanA = (ids: Set<string>) => {
    const todos = new Set(ids);
    for (const t of tiposEnOrden(viejos)) {
      if (t.campos.some((p) => p.propio && todos.has(p.propio))) todos.add(t.id);
    }
    return todos;
  };
  const enCampos = (campos: Campo[]) => new Set(campos.map((c) => c.postgres?.propio ?? ''));
  const deTablas = enCampos(antes.tablas.flatMap((t) => t.campos));
  /** Si algún campo de una tabla lo guarda, directamente o dentro de un grupo. */
  const seGuarda = (t: TipoPropio) => [...usanA(new Set([t.id]))].some((id) => deTablas.has(id));

  for (const { antes: a, despues: d } of cambian) {
    const quedan = d.valores.filter((v) => a.valores.includes(v));
    const cambiaParte = d.campos.some((p) => {
      const vieja = a.campos.find((x) => x.id === p.id);
      return vieja && deParte(vieja) !== deParte(p);
    });
    if (
      (d.clase === 'lista' && JSON.stringify(quedan) !== JSON.stringify(a.valores)) ||
      (d.clase === 'regla' && baseDe(a) !== baseDe(d)) ||
      (d.clase === 'grupo' && cambiaParte && seGuarda(a)) ||
      (d.clase === 'otro' && (a.nombre !== d.nombre || contenidoDe(a) !== contenidoDe(d)))
    ) {
      r.rehechos.add(d.id);
    }
  }
  // Un grupo con un tipo que se rehace seguiría usando el de antes.
  r.rehechos = new Set(
    [...usanA(r.rehechos)].filter((id) => despues.tipos?.some((t) => t.id === id)),
  );

  const conNombre = new Set([...(despues.tipos ?? []), ...despues.tablas].map((t) => t.nombre));
  const aparte = new Map<string, string>();
  for (const t of viejos) {
    if (t.clase === 'otro') continue;
    const estorba = sobran.includes(t) && conNombre.has(t.nombre);
    if (r.rehechos.has(t.id) || estorba) aparte.set(t.id, ayuda.nombreNuevo(t.nombre, 'antes'));
  }
  const pares = [
    ...viejos.flatMap((t) => {
      const a = aparte.get(t.id);
      return a ? [{ t, de: t.nombre, a }] : [];
    }),
    ...cambian.flatMap(({ antes: t, despues: d, nombre }) =>
      nombre && !r.rehechos.has(d.id) && t.clase !== 'otro'
        ? [{ t, de: t.nombre, a: d.nombre }]
        : [],
    ),
  ];
  // El nombre puede cambiar en dos pasos: se sigue a cada tipo por el que tiene en ese momento.
  const actual = new Map(pares.map((p) => [p.de, p.t]));
  for (const { de, a } of ayuda.renombres(pares.map((p) => ({ de: p.de, a: p.a })))) {
    const t = actual.get(de);
    if (!t) continue;
    actual.delete(de);
    actual.set(a, t);
    r.poner.push(`ALTER ${palabra(t)} ${nombrePostgres(de)} RENAME TO ${nombrePostgres(a)};`);
  }

  const nombres = new Map(despues.tipos?.map((t) => [t.id, t.nombre]));
  const nombreDe = (id: string) => nombres.get(id);
  const cambios = new Map(cambian.map((c) => [c.despues.id, c]));
  const recientes = new Set(nuevos.map((t) => t.id));
  for (const t of tiposEnOrden(despues.tipos ?? [])) {
    const crea = recientes.has(t.id) || r.rehechos.has(t.id);
    const cambio = cambios.get(t.id);
    if (crea) r.poner.push(tipoPropioPostgres(t, nombreDe));
    else if (cambio?.contenido) alterarTipo(cambio);
    if (t.clase === 'otro' || !(crea ? t.comentario : cambio?.comentario)) continue;
    r.comentarios.push(comentarioTipo(t, t.comentario ? textoPostgres(t.comentario) : 'NULL'));
  }

  function alterarTipo({ antes: a, despues: d }: CambioTipo) {
    const enTipo = `ALTER ${palabra(d)} ${nombrePostgres(d.nombre)}`;
    if (d.clase === 'lista') {
      d.valores.forEach((v, n) => {
        if (a.valores.includes(v)) return;
        const anterior = d.valores[n - 1];
        const [primero] = a.valores;
        const lugar =
          anterior === undefined
            ? primero === undefined
              ? ''
              : ` BEFORE ${textoPostgres(primero)}`
            : ` AFTER ${textoPostgres(anterior)}`;
        // Todavía se llama como antes.
        r.anadir.push(
          `ALTER TYPE ${nombrePostgres(a.nombre)} ADD VALUE IF NOT EXISTS ${textoPostgres(v)}${lugar};`,
        );
      });
      return;
    }
    if (d.clase === 'regla') {
      const suyas = nombresReales(foto.reales, `dom:${a.id}`);
      if (a.regla.trim()) {
        for (const x of suyas.length ? suyas : [`${a.nombre}_check`]) {
          r.poner.push(`${enTipo} DROP CONSTRAINT ${nombrePostgres(x)};`);
        }
      }
      if (d.regla.trim()) {
        r.poner.push(`${enTipo} ADD CHECK (${d.regla.trim()});`);
        ayuda.advertir(
          tr(
            'El tipo {nombre} tiene una regla nueva: falla si algún valor guardado no la cumple.',
            {
              nombre: d.nombre,
            },
          ),
        );
      }
      return;
    }
    const quedan = new Set(d.campos.map((p) => p.id));
    for (const p of a.campos) {
      if (quedan.has(p.id)) continue;
      const quita = `${enTipo} DROP ATTRIBUTE ${nombrePostgres(p.nombre)};`;
      (seGuarda(a) ? r.quitarPartes : r.poner).push(quita);
    }
    const suyos = d.campos.flatMap((p) => {
      const vieja = a.campos.find((x) => x.id === p.id);
      return vieja ? [{ vieja, p }] : [];
    });
    const otros = suyos.filter(({ vieja, p }) => vieja.nombre !== p.nombre);
    for (const x of ayuda.renombres(
      otros.map(({ vieja, p }) => ({ de: vieja.nombre, a: p.nombre })),
    )) {
      r.poner.push(`${enTipo} RENAME ATTRIBUTE ${nombrePostgres(x.de)} TO ${nombrePostgres(x.a)};`);
    }
    for (const { vieja, p } of suyos) {
      if (deParte(vieja) === deParte(p)) continue;
      const [, tipo] = [p.nombre, partePostgres({ ...p, nombre: 'x' }, nombreDe).slice(2)];
      r.poner.push(`${enTipo} ALTER ATTRIBUTE ${nombrePostgres(p.nombre)} TYPE ${tipo};`);
    }
    for (const p of d.campos) {
      if (a.campos.some((x) => x.id === p.id)) continue;
      r.poner.push(`${enTipo} ADD ATTRIBUTE ${partePostgres(p, nombreDe)};`);
    }
  }

  const deAhora = new Map(despues.tablas.map((t) => [t.id, new Set(t.campos.map((c) => c.id))]));
  const seQuedan = usaA(
    new Set([
      ...enCampos(
        antes.tablas.flatMap((t) => t.campos.filter((c) => !deAhora.get(t.id)?.has(c.id))),
      ),
      // Uno que nadie guardaba lo borra la persona: mientras, sigue usando los que lleva dentro.
      ...sobran.filter((t) => !seGuarda(t)).map((t) => t.id),
    ]),
  );
  /** Los tipos que hay dentro de esos. */
  function usaA(ids: Set<string>) {
    const todos = new Set(ids);
    for (const t of tiposEnOrden(viejos).reverse()) {
      if (todos.has(t.id)) for (const p of t.campos) if (p.propio) todos.add(p.propio);
    }
    return todos;
  }
  const ocupa = foto.reales.ocupados.length > 0;
  for (const t of tiposEnOrden(viejos).reverse()) {
    if (t.clase === 'otro' || !(sobran.includes(t) || r.rehechos.has(t.id))) continue;
    const suelto = `DROP ${palabra(t)} ${nombrePostgres(aparte.get(t.id) ?? t.nombre)};`;
    // Si no se sabe quién más lo usa, lo decide la persona.
    const espera = ocupa || seQuedan.has(t.id) || (!seGuarda(t) && sobran.includes(t));
    (espera ? r.borrar : r.quitar).push(suelto);
  }
  const habia = new Set(extensionesDe(antes));
  r.poner = [
    ...extensionesDe(despues)
      .filter((x) => !habia.has(x))
      .map(extensionPostgres),
    ...r.poner.filter(Boolean),
  ];
  return r;
}

/** Los grupos dentro de grupos se escriben campo por campo hasta aquí: si no, crecería sin fin. */
const MAXIMO_PARTES = 1000;

/** Cómo pasar un grupo guardado al nuevo, campo por campo, también los que lleva dentro. */
export function conversionDeGrupo(
  nombre: string,
  id: string,
  antes: ContenidoDiagrama,
  despues: ContenidoDiagrama,
  destino: string,
): string {
  const viejos = new Map(antes.tipos?.map((t) => [t.id, t]));
  const nuevos = new Map(despues.tipos?.map((t) => [t.id, t]));
  let escritas = 0;
  const pasar = (valor: string, tipo: string, suyo: string, sigue: boolean): string => {
    const [viejo, nuevo] = [viejos.get(suyo), nuevos.get(suyo)];
    if (
      !sigue ||
      viejo?.clase !== 'grupo' ||
      nuevo?.clase !== 'grupo' ||
      escritas > MAXIMO_PARTES
    ) {
      return `${valor}::text::${tipo}`;
    }
    escritas += nuevo.campos.length;
    const partes = nuevo.campos.map((p) => {
      const vieja = viejo.campos.find((x) => x.id === p.id);
      if (!vieja) return 'NULL';
      const deParte = partePostgres({ ...p, nombre: 'x' }, (x) => nuevos.get(x)?.nombre).slice(2);
      const igual = vieja.propio === p.propio && !vieja.lista && !p.lista;
      return pasar(`(${valor}).${nombrePostgres(vieja.nombre)}`, deParte, p.propio ?? '', igual);
    });
    return `CASE WHEN ${valor} IS NOT DISTINCT FROM NULL THEN NULL ELSE ROW(${partes.join(', ')})::${tipo} END`;
  };
  return ` USING ${pasar(nombre, destino, id, true)}`;
}

/** Agrega a una tabla los campos que su nueva madre todavía tiene y el diagrama ya no. */
export function camposDeMadre(hija: string, madre: string): string {
  const [h, m] = [hija, madre].map((x) => `${textoPostgres(nombrePostgres(x))}::regclass`);
  return `
DECLARE
  r record;
BEGIN
  FOR r IN SELECT attname, format_type(atttypid, atttypmod) AS tipo,
      CASE WHEN attnotnull THEN ' NOT NULL' ELSE '' END AS nulo
    FROM pg_attribute WHERE attrelid = ${m} AND attnum > 0 AND NOT attisdropped
      AND attname NOT IN (SELECT attname FROM pg_attribute WHERE attrelid = ${h} AND NOT attisdropped)
    ORDER BY attnum
  LOOP
    EXECUTE format('ALTER TABLE %s ADD COLUMN %I %s%s', ${h}, r.attname, r.tipo, r.nulo);
  END LOOP;
END
`;
}

/** Copia o quita de una tabla las condiciones de otra, que PostgreSQL pide iguales para heredar. */
export function condicionesDeMadre(hija: string, madre: string, poner: boolean): string {
  const [h, m] = [hija, madre].map((x) => `${textoPostgres(nombrePostgres(x))}::regclass`);
  const suyas = poner
    ? `SELECT conname, coninhcount, pg_get_constraintdef(oid) AS regla FROM pg_constraint
    WHERE conrelid = ${m} AND contype = 'c' AND NOT connoinherit
      AND conname NOT IN (SELECT conname FROM pg_constraint WHERE conrelid = ${h})`
    : `SELECT c.conname FROM pg_constraint c
    JOIN pg_constraint x ON x.conname = c.conname AND x.conrelid = ${m} AND x.contype = 'c'
    WHERE c.conrelid = ${h} AND c.contype = 'c' AND c.coninhcount = 0`;
  const orden = poner
    ? `format('ALTER TABLE %s ADD CONSTRAINT %I %s', ${h}, r.conname, r.regla)`
    : `format('ALTER TABLE %s DROP CONSTRAINT %I', ${h}, r.conname)`;
  return `
DECLARE
  r record;
BEGIN
  FOR r IN ${suyas}
  LOOP
    EXECUTE ${orden};${poner ? igualar(h as string, m as string) : ''}
  END LOOP;
END
`;
}

/**
 * PostgreSQL compara el texto de las dos condiciones, y una escrita de nuevo a partir de su texto puede
 * quedar distinta (pasa con `IN` en un `varchar`). Entonces se escribe también la de la madre, que así
 * queda igual. Si ella la tiene de otra no se puede: PostgreSQL lo dice al heredar.
 */
const igualar = (h: string, m: string) => `
    IF r.coninhcount = 0 AND r.regla <> (SELECT pg_get_constraintdef(oid) FROM pg_constraint
        WHERE conrelid = ${h} AND conname = r.conname) THEN
      EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I, ADD CONSTRAINT %I %s', ${m}, r.conname, r.conname, r.regla);
    END IF;`;
