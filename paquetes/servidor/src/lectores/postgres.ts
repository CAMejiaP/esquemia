import type { Lectura } from '@esquemia/nucleo';
import { tr } from '@esquemia/nucleo';
import pg from 'pg';
import {
  type Destino,
  EnchufeFijo,
  ErrorBase,
  ESPERA_CONEXION,
  ESPERA_CONSULTA,
  limitarTablas,
  opcionesTls,
  porTabla,
  Redactor,
} from './comun.ts';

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

/** Todo sale de pg_catalog: information_schema solo muestra lo que se puede usar. */
export async function leerPostgres(
  d: Destino,
  alCerrar: (cerrar: () => unknown) => void,
): Promise<Lectura> {
  const enchufe = new EnchufeFijo(d);
  alCerrar(() => enchufe.destroy());
  const cliente = new pg.Client({
    host: d.servidor,
    port: d.puerto,
    stream: () => enchufe,
    user: d.usuario,
    password: d.contrasena,
    database: d.base,
    connectionTimeoutMillis: ESPERA_CONEXION,
    query_timeout: ESPERA_CONSULTA,
    statement_timeout: ESPERA_CONSULTA,
    options: '-c default_transaction_read_only=on',
    ssl: opcionesTls(d) ?? false,
  });
  // Si el servidor corta la conexión, falla la consulta: no hace falta caer con ella.
  cliente.on('error', () => {});
  await cliente.connect();
  const esquema = d.esquema || 'public';
  try {
    const consultar = async <T extends object>(sql: string) =>
      (await cliente.query<T>(sql, sql.includes('$1') ? [esquema] : [])).rows;
    const [existe] = await consultar<{ oid: number }>(
      'SELECT oid FROM pg_catalog.pg_namespace WHERE nspname = $1',
    );
    if (!existe) throw new ErrorBase(tr('Esa base no tiene el esquema {esquema}.', { esquema }));
    // Así los nombres de tipos salen sin el esquema cuando son de este.
    await cliente.query(`SET search_path TO ${citar(esquema)}, pg_catalog`);
    await cliente.query("SET TIME ZONE 'UTC'");
    const deEsquema = `JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace AND n.nspname = $1`;

    const tablas = await consultar<{ tabla: string; clase: string; comentario: string | null }>(
      `SELECT c.relname AS tabla, CASE WHEN c.relispartition THEN 'parte' ELSE c.relkind::text END AS clase,
         pg_catalog.obj_description(c.oid, 'pg_class') AS comentario
       FROM pg_catalog.pg_class c ${deEsquema}
       WHERE c.relkind IN ('r', 'p', 'f') ORDER BY c.oid`,
    );
    const propias = tablas.filter((t) => t.clase === 'r' || t.clase === 'p');
    limitarTablas(propias.length);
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
      nombre: string;
      valores: string[] | null;
      base: string | null;
    }>(
      `SELECT t.typname AS nombre,
         CASE WHEN t.typtype = 'd' THEN pg_catalog.format_type(t.typbasetype, t.typtypmod) END AS base,
         (SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder) FROM pg_catalog.pg_enum e
          WHERE e.enumtypid = t.oid) AS valores
       FROM pg_catalog.pg_type t JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
       WHERE t.typtype IN ('e', 'd') AND (n.nspname = $1 OR EXISTS (
         SELECT 1 FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
         WHERE c.relnamespace = (SELECT oid FROM pg_catalog.pg_namespace WHERE nspname = $1)
           AND a.atttypid IN (t.oid, t.typarray)))
       ORDER BY t.oid`,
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
    for (const t of tipos) {
      if (t.valores) {
        redactor.poner(
          `CREATE TYPE ${citar(t.nombre)} AS ENUM (${t.valores.map(texto).join(', ')});`,
        );
      } else if (t.base) redactor.poner(`CREATE DOMAIN ${citar(t.nombre)} AS ${t.base};`);
    }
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
    return { script: redactor.texto, base: d.base, esquema };
  } finally {
    enchufe.destroy();
  }
}
