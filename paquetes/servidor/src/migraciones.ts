import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tr } from '@esquemia/nucleo';
import type { Database } from 'better-sqlite3';

const CARPETA = join(import.meta.dirname, '..', 'migraciones');

const enCarpeta = (carpeta: string) =>
  readdirSync(carpeta)
    .filter((archivo) => /^\d{3}_.+\.sql$/.test(archivo))
    .sort()
    .map((archivo) => ({ version: Number(archivo.slice(0, 3)), archivo }));

/** Verdadero si es una base con datos de una versión anterior. */
export function hayPendientes(db: Database, carpeta = CARPETA): boolean {
  const existe = db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'migracion'").get();
  if (!existe) return false;
  const actual = db.prepare('SELECT max(version) FROM migracion').pluck().get() as number | null;
  return actual !== null && actual < (enCarpeta(carpeta).at(-1)?.version ?? 0);
}

/**
 * Aplica en orden los archivos `NNN_nombre.sql` que falten, cada uno en su propia transacción.
 * Devuelve la versión en la que queda la base.
 */
export function migrar(db: Database, carpeta = CARPETA): number {
  db.exec(`CREATE TABLE IF NOT EXISTS migracion (
    version INTEGER PRIMARY KEY,
    nombre TEXT NOT NULL,
    fecha_aplicacion TEXT NOT NULL
  ) STRICT`);

  const disponibles = enCarpeta(carpeta);
  const ultima = disponibles.at(-1)?.version ?? 0;
  const actual = db
    .prepare('SELECT coalesce(max(version), 0) FROM migracion')
    .pluck()
    .get() as number;

  if (actual > ultima) {
    throw new Error(
      tr(
        'La base está en la versión {actual} y esta versión de Esquemia solo conoce hasta la {ultima}. Actualiza Esquemia o restaura una copia anterior.',
        { actual, ultima },
      ),
    );
  }

  const registrar = db.prepare(
    'INSERT INTO migracion (version, nombre, fecha_aplicacion) VALUES (?, ?, ?)',
  );
  for (const { version, archivo } of disponibles) {
    if (version <= actual) continue;
    const sql = readFileSync(join(carpeta, archivo), 'utf8');
    db.transaction(() => {
      db.exec(sql);
      registrar.run(version, archivo, new Date().toISOString());
    })();
  }
  return ultima;
}
