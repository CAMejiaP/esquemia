import { porTabla, Redactor } from './redactor.ts';

const citar = (nombre: string) => `"${nombre.replaceAll('"', '""')}"`;
const texto = (valor: string) => `'${valor.replaceAll("'", "''")}'`;

interface Columna {
  tabla: string;
  nombre: string;
  tipo: string;
  obligatorio: boolean;
  identidad: string;
  generada: string;
  defecto: string | null;
  colacion: string | null;
  comentario: string | null;
}

/** Ejecuta una consulta y devuelve sus filas, cada una con los nombres de sus columnas. */
export type Consultar = <T extends object>(sql: string, valores: string[]) => Promise<T[]>;

/**
 * La estructura de un esquema de PostgreSQL, escrita como un script. Todo sale de pg_catalog:
 * information_schema solo muestra lo que se puede usar. Devuelve nulo si no existe ese esquema.
 */
export async function leerEsquemaPostgres(
  pedir: Consultar,
  esquema: string,
  alContar: (tablas: number) => void = () => {},
): Promise<string | null> {
  const consultar = <T extends object>(sql: string) =>
    pedir<T>(sql, sql.includes('$1') ? [esquema] : []);
  const [existe] = await consultar<{ oid: number }>(
    'SELECT oid FROM pg_catalog.pg_namespace WHERE nspname = $1',
  );
  if (!existe) return null;
  // Así los nombres de tipos salen sin el esquema cuando son de este.
  await consultar(`SET search_path TO ${citar(esquema)}, pg_catalog`);
  await consultar("SET TIME ZONE 'UTC'");
  const deEsquema = `JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace AND n.nspname = $1`;

  const tablas = await consultar<{ tabla: string; clase: string; comentario: string | null }>(
    `SELECT c.relname AS tabla, CASE WHEN c.relispartition THEN 'parte' ELSE c.relkind::text END AS clase,
       pg_catalog.obj_description(c.oid, 'pg_class') AS comentario
     FROM pg_catalog.pg_class c ${deEsquema}
     WHERE c.relkind IN ('r', 'p', 'f') ORDER BY c.oid`,
  );
  const propias = tablas.filter((t) => t.clase === 'r' || t.clase === 'p');
  alContar(propias.length);
  const deTabla = `${deEsquema} WHERE c.relkind IN ('r', 'p') AND NOT c.relispartition`;
  const columnas = porTabla(
    await consultar<Columna>(
      `SELECT c.relname AS tabla, a.attname AS nombre,
         pg_catalog.format_type(a.atttypid, a.atttypmod) AS tipo, a.attnotnull AS obligatorio,
         a.attidentity::text AS identidad, a.attgenerated::text AS generada,
         pg_catalog.pg_get_expr(ad.adbin, ad.adrelid) AS defecto,
         CASE WHEN a.attcollation <> t.typcollation THEN co.collname END AS colacion,
         pg_catalog.col_description(c.oid, a.attnum) AS comentario
       FROM pg_catalog.pg_attribute a
       JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
       JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
       LEFT JOIN pg_catalog.pg_collation co ON co.oid = a.attcollation
       LEFT JOIN pg_catalog.pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
       ${deTabla} AND a.attnum > 0 AND NOT a.attisdropped ORDER BY c.oid, a.attnum`,
    ),
  );
  const restricciones = await consultar<{
    tabla: string;
    nombre: string;
    clase: string;
    definicion: string;
  }>(
    `SELECT c.relname AS tabla, r.conname AS nombre, r.contype::text AS clase,
       pg_catalog.pg_get_constraintdef(r.oid) AS definicion
     FROM pg_catalog.pg_constraint r JOIN pg_catalog.pg_class c ON c.oid = r.conrelid
     ${deTabla} AND r.contype IN ('p', 'u', 'c', 'f', 'x')
       AND (r.contype <> 'c' OR r.coninhcount = 0)
     ORDER BY (r.contype = 'f'), c.oid, (r.contype <> 'p'), r.conname`,
  );
  const indices = await consultar<{ definicion: string }>(
    `SELECT pg_catalog.pg_get_indexdef(i.indexrelid) AS definicion
     FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class c ON c.oid = i.indrelid
     ${deTabla} AND NOT EXISTS (
       SELECT 1 FROM pg_catalog.pg_constraint r
       WHERE r.conindid = i.indexrelid AND r.contype IN ('p', 'u', 'x'))
     ORDER BY i.indexrelid`,
  );
  const tipos = await consultar<{
    oid: number;
    nombre: string;
    clase: string;
    valores: string[] | null;
    base: string | null;
    defecto: string | null;
    obligatorio: boolean;
    comentario: string | null;
  }>(
    `SELECT t.oid::int8 AS oid, t.typname AS nombre, t.typtype::text AS clase,
       CASE WHEN t.typtype = 'd' THEN pg_catalog.format_type(t.typbasetype, t.typtypmod) END AS base,
       t.typdefault AS defecto, t.typnotnull AS obligatorio,
       pg_catalog.obj_description(t.oid, 'pg_type') AS comentario,
       (SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder) FROM pg_catalog.pg_enum e
        WHERE e.enumtypid = t.oid) AS valores
     FROM pg_catalog.pg_type t JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
     WHERE (t.typtype IN ('e', 'd') OR (t.typtype = 'c' AND EXISTS (
         SELECT 1 FROM pg_catalog.pg_class k WHERE k.oid = t.typrelid AND k.relkind = 'c')))
       AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend x
         WHERE x.classid = 'pg_catalog.pg_type'::regclass AND x.objid = t.oid AND x.deptype = 'e')
       AND (n.nspname = $1 OR EXISTS (
       SELECT 1 FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
       WHERE c.relnamespace = (SELECT oid FROM pg_catalog.pg_namespace WHERE nspname = $1)
         AND a.atttypid IN (t.oid, t.typarray)))
     ORDER BY t.oid`,
  );
  const partes = Map.groupBy(
    await consultar<{ de: number; nombre: string; tipo: string; usa: number }>(
      `SELECT k.reltype::int8 AS de, a.attname AS nombre,
         pg_catalog.format_type(a.atttypid, a.atttypmod) AS tipo,
         (CASE WHEN s.typelem <> 0 AND s.typlen = -1 THEN s.typelem ELSE s.oid END)::int8 AS usa
       FROM pg_catalog.pg_class k JOIN pg_catalog.pg_attribute a ON a.attrelid = k.oid
       JOIN pg_catalog.pg_type s ON s.oid = a.atttypid
       WHERE k.relkind = 'c' AND a.attnum > 0 AND NOT a.attisdropped
       ORDER BY k.oid, a.attnum`,
    ),
    (p) => String(p.de),
  );
  const reglas = Map.groupBy(
    await consultar<{ de: number; nombre: string; definicion: string }>(
      `SELECT r.contypid::int8 AS de, r.conname AS nombre,
         pg_catalog.pg_get_constraintdef(r.oid) AS definicion
       FROM pg_catalog.pg_constraint r
       WHERE r.contypid <> 0 AND r.contype = 'c' ORDER BY r.contypid, r.conname`,
    ),
    (x) => String(x.de),
  );
  const madres = await consultar<{ tabla: string; madre: string }>(
    `SELECT c.relname AS tabla, m.relname AS madre
     FROM pg_catalog.pg_inherits h JOIN pg_catalog.pg_class c ON c.oid = h.inhrelid
     JOIN pg_catalog.pg_class m ON m.oid = h.inhparent AND m.relnamespace = c.relnamespace
     ${deTabla} ORDER BY c.oid, h.inhseqno`,
  );
  const funciones = await consultar<{ nombre: string; clase: string; definicion: string | null }>(
    `SELECT p.proname AS nombre, p.prokind::text AS clase,
       CASE WHEN p.prokind <> 'a' THEN pg_catalog.pg_get_functiondef(p.oid) END AS definicion
     FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = $1 AND NOT EXISTS (
       SELECT 1 FROM pg_catalog.pg_depend x WHERE x.objid = p.oid AND x.deptype = 'e')
     ORDER BY p.oid`,
  );
  const disparadores = await consultar<{ definicion: string }>(
    `SELECT pg_catalog.pg_get_triggerdef(g.oid, true) AS definicion
     FROM pg_catalog.pg_trigger g JOIN pg_catalog.pg_class c ON c.oid = g.tgrelid
     ${deEsquema} WHERE c.relkind IN ('r', 'p', 'v') AND NOT c.relispartition
       AND NOT g.tgisinternal ORDER BY g.oid`,
  );
  const vistas = await consultar<{
    nombre: string;
    guardada: boolean;
    definicion: string | null;
  }>(
    `SELECT c.relname AS nombre, c.relkind = 'm' AS guardada,
       pg_catalog.pg_get_viewdef(c.oid, true) AS definicion
     FROM pg_catalog.pg_class c ${deEsquema}
     WHERE c.relkind IN ('v', 'm') AND NOT EXISTS (
       SELECT 1 FROM pg_catalog.pg_depend x WHERE x.objid = c.oid AND x.deptype = 'e')
     ORDER BY c.oid`,
  );

  const redactor = new Redactor();
  // Un grupo puede usar un tipo que se creó después: el orden lo dice lo que lleva dentro.
  const porOid = new Map(tipos.map((t) => [String(t.oid), t]));
  const puestos = new Set<string>();
  const ponerTipo = (oid: string) => {
    const t = porOid.get(oid);
    if (!t || puestos.has(oid)) return;
    puestos.add(oid);
    const suyas = partes.get(oid) ?? [];
    for (const p of suyas) ponerTipo(String(p.usa));
    const nombre = citar(t.nombre);
    if (t.clase === 'e') {
      redactor.poner(`CREATE TYPE ${nombre} AS ENUM (${(t.valores ?? []).map(texto).join(', ')});`);
    } else if (t.clase === 'c') {
      const campos = suyas.map((p) => `${citar(p.nombre)} ${p.tipo}`);
      redactor.poner(`CREATE TYPE ${nombre} AS (${campos.join(', ')});`);
    } else {
      const extras = [
        t.defecto && `DEFAULT ${t.defecto}`,
        t.obligatorio && 'NOT NULL',
        ...(reglas.get(oid) ?? []).map((x) => `CONSTRAINT ${citar(x.nombre)} ${x.definicion}`),
      ].filter(Boolean);
      redactor.poner(`CREATE DOMAIN ${nombre} AS ${[t.base, ...extras].join(' ')};`);
    }
    if (t.comentario) {
      const clase = t.clase === 'd' ? 'DOMAIN' : 'TYPE';
      redactor.poner(`COMMENT ON ${clase} ${nombre} IS ${texto(t.comentario)};`);
    }
  };
  for (const oid of porOid.keys()) ponerTipo(oid);
  for (const t of propias) {
    const lineas = (columnas.get(t.tabla) ?? []).map((c) =>
      [
        `  ${citar(c.nombre)} ${c.tipo}`,
        c.colacion && `COLLATE ${citar(c.colacion)}`,
        c.obligatorio && 'NOT NULL',
        c.identidad && 'GENERATED BY DEFAULT AS IDENTITY',
        c.defecto &&
          (c.generada ? `GENERATED ALWAYS AS (${c.defecto}) STORED` : `DEFAULT ${c.defecto}`),
      ]
        .filter(Boolean)
        .join(' '),
    );
    redactor.poner(`CREATE TABLE ${citar(t.tabla)} (\n${lineas.join(',\n')}\n);`);
  }
  // Cada tabla ya dice todos sus campos, así que no importa cuál se creó antes.
  redactor.poner(...madres.map((x) => `ALTER TABLE ${citar(x.tabla)} INHERIT ${citar(x.madre)};`));
  for (const r of restricciones) {
    redactor.poner(
      `ALTER TABLE ${citar(r.tabla)} ADD CONSTRAINT ${citar(r.nombre)} ${r.definicion};`,
    );
  }
  redactor.poner(...indices.map((i) => `${i.definicion};`));
  for (const f of funciones) {
    redactor.poner(
      f.definicion
        ? `${f.definicion.trimEnd()};`
        : `CREATE ${f.clase === 'p' ? 'PROCEDURE' : 'FUNCTION'} ${citar(f.nombre)};`,
    );
  }
  for (const v of vistas) {
    const consulta = v.definicion?.trim().replace(/;$/, '');
    redactor.poner(
      `CREATE ${v.guardada ? 'MATERIALIZED ' : ''}VIEW ${citar(v.nombre)}${consulta ? ` AS\n${consulta}` : ''};`,
    );
  }
  redactor.poner(...disparadores.map((x) => `${x.definicion};`));
  for (const t of tablas) {
    if (t.clase === 'parte') redactor.poner(`CREATE TABLE ${citar(t.tabla)} PARTITION OF x;`);
    if (!/^[rp]$/.test(t.clase)) continue;
    if (t.comentario) {
      redactor.poner(`COMMENT ON TABLE ${citar(t.tabla)} IS ${texto(t.comentario)};`);
    }
    for (const c of columnas.get(t.tabla) ?? []) {
      if (!c.comentario) continue;
      redactor.poner(
        `COMMENT ON COLUMN ${citar(t.tabla)}.${citar(c.nombre)} IS ${texto(c.comentario)};`,
      );
    }
  }
  return redactor.texto;
}
