import type { Lectura, PiezaSqlite } from '../conexion.ts';
import { type ContenidoDiagrama, diagramaVacio } from '../diagrama.ts';
import { tr } from '../idioma.ts';
import { importarSql } from '../importar/sql.ts';
import type { Motor } from '../motor.ts';
import { alinear } from './alinear.ts';
import type { FotoBase } from './foto.ts';
import { leerMongo } from './leer-mongo.ts';

/** Convierte lo que se leyó de una base en su foto, con los ids del diagrama que ya había. */
export function fotoDe(
  motor: Motor,
  lectura: Lectura,
  origen: string,
  diagrama: ContenidoDiagrama,
  anterior: FotoBase | null = null,
): FotoBase {
  const { contenido, reales, avisos } =
    'script' in lectura
      ? importarSql(motor, lectura.script, diagramaVacio(motor))
      : 'piezas' in lectura
        ? leerSqlite(lectura.piezas)
        : leerMongo(lectura.colecciones, lectura.vistas);
  const foto: FotoBase = {
    contenido,
    reales,
    avisos: [
      ...avisos,
      ...(lectura.sinCondiciones
        ? [
            {
              mensaje: tr(
                'Esta versión de MySQL acepta las condiciones (CHECK), pero no las guarda: no se comparan.',
              ),
            },
          ]
        : []),
      ...(lectura.sinRutinas
        ? [
            {
              mensaje: tr(
                'Con esta cuenta no se sabe si la base tiene funciones, procedimientos o triggers. Si los tiene, importa un script de la base para traerlos.',
              ),
            },
          ]
        : []),
    ],
    origen,
    base: lectura.base,
    esquema: lectura.esquema,
    ...(lectura.tablasEnMinusculas && { tablasEnMinusculas: true }),
    ...(lectura.sinCondiciones && { sinCondiciones: true }),
    ...(lectura.fechasSolas && { fechasSolas: true }),
    ...(lectura.sinRutinas && { sinRutinas: true }),
    fecha: new Date().toISOString(),
  };
  return alinear(foto, diagrama, anterior?.contenido ?? null, motor);
}

const ORDEN = ['table', 'index', 'trigger', 'view'];

/** SQLite guarda las sentencias con las que se creó cada cosa: con ellas se lee la base. */
function leerSqlite(piezas: PiezaSqlite[]) {
  const propias = piezas
    .filter((p) => p.sql && !/^sqlite_/i.test(p.name))
    .sort((a, b) => ORDEN.indexOf(a.type) - ORDEN.indexOf(b.type));
  const script = propias.map((p) => `${p.sql};`).join('\n');
  const { contenido, reales, avisos } = importarSql('sqlite', script, diagramaVacio('sqlite'));
  const nombres = new Set(
    [...Object.values(reales.nombres), ...(contenido.objetos ?? []).map((o) => o.nombre)].map((x) =>
      x.toLowerCase(),
    ),
  );
  const tablas = new Map(contenido.tablas.map((t) => [t.nombre.toLowerCase(), t.id]));
  for (const { type, name, tbl_name, sql } of propias) {
    const id = tablas.get(tbl_name.toLowerCase());
    if (!id || !sql) continue;
    // Para cambiar una tabla casi siempre hay que volver a crearla, y esto se iría con ella.
    if ((type === 'index' || type === 'trigger') && !nombres.has(name.toLowerCase())) {
      reales.otros[id] = [...(reales.otros[id] ?? []), sql];
    }
    const [, opciones] = /\)\s*((?:STRICT|WITHOUT\s+ROWID|,|\s)+)$/i.exec(sql) ?? [];
    if (type === 'table' && opciones?.trim()) reales.opciones[id] = opciones.trim();
  }
  return { contenido, reales, avisos };
}
