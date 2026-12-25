import { existsSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tr } from '@esquemia/nucleo';
import Database from 'better-sqlite3';
import { ARCHIVO_BASE } from './base.ts';
import { migrar } from './migraciones.ts';
import { DIA } from './seguridad.ts';

export const ANTERIOR = 'esquemia-anterior.db';
const TEMPORAL = 'esquemia-copia-';

/** Error que se le muestra tal cual a quien ejecuta el comando. */
export class ErrorComando extends Error {}

/** Deja en un archivo temporal una copia completa. Funciona aunque Esquemia esté en uso. */
export function copiar(carpetaDatos: string): { archivo: string; borrar: () => void } {
  if (!existsSync(join(carpetaDatos, ARCHIVO_BASE))) {
    throw new ErrorComando(tr('No hay datos de Esquemia en {carpeta}.', { carpeta: carpetaDatos }));
  }
  const db = new Database(join(carpetaDatos, ARCHIVO_BASE), { fileMustExist: true });
  // Va junto a la base: en el contenedor es el único sitio donde se puede escribir.
  borrarAbandonadas(carpetaDatos);
  const temporal = mkdtempSync(join(carpetaDatos, TEMPORAL));
  const borrar = () => rmSync(temporal, { recursive: true, force: true });
  try {
    const archivo = join(temporal, ARCHIVO_BASE);
    db.prepare('VACUUM INTO ?').run(archivo);
    return { archivo, borrar };
  } catch (error) {
    borrar();
    throw error;
  } finally {
    db.close();
  }
}

/** Lo que dejó una copia que se cortó a la mitad. */
function borrarAbandonadas(carpetaDatos: string) {
  for (const nombre of readdirSync(carpetaDatos)) {
    const ruta = join(carpetaDatos, nombre);
    if (nombre.startsWith(TEMPORAL) && statSync(ruta).mtimeMs < Date.now() - DIA) {
      rmSync(ruta, { recursive: true, force: true });
    }
  }
}

/**
 * Pone la copia en el lugar de la base y conserva la base que había como `esquemia-anterior.db`.
 * La copia debe estar en `carpetaDatos`, para que el cambio sea un simple renombrado.
 */
export function restaurar(carpetaDatos: string, copia: string): { habiaDatos: boolean } {
  revisar(copia);
  exigirDetenida(join(carpetaDatos, ARCHIVO_BASE));
  const habiaDatos = existsSync(join(carpetaDatos, ARCHIVO_BASE));
  for (const parte of ['', '-wal', '-shm']) {
    const anterior = join(carpetaDatos, ANTERIOR + parte);
    rmSync(anterior, { force: true });
    try {
      renameSync(join(carpetaDatos, ARCHIVO_BASE + parte), anterior);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  renameSync(copia, join(carpetaDatos, ARCHIVO_BASE));
  return { habiaDatos };
}

/** Comprueba que sea una copia sana de Esquemia y la pone al día con esta versión. */
function revisar(copia: string) {
  const db = new Database(copia, { fileMustExist: true });
  try {
    const esEsquemia = db
      .prepare("SELECT count(*) = 2 FROM sqlite_master WHERE name IN ('migracion', 'diagrama')")
      .pluck()
      .get();
    if (!esEsquemia) throw new ErrorComando(tr('El archivo no es una copia de Esquemia.'));
    if (db.pragma('integrity_check', { simple: true }) !== 'ok') {
      throw new ErrorComando(tr('La copia está dañada.'));
    }
    try {
      migrar(db);
    } catch (error) {
      throw new ErrorComando((error as Error).message);
    }
  } catch (error) {
    if (esDano(error)) throw new ErrorComando(tr('El archivo está dañado o no es una copia.'));
    throw error;
  } finally {
    db.close();
  }
}

/** SQLite solo deja salir del modo WAL cuando nadie más tiene abierta la base. */
function exigirDetenida(archivo: string) {
  let db: Database.Database | undefined;
  try {
    db = new Database(archivo, { fileMustExist: true, timeout: 0 });
    db.pragma('journal_mode = DELETE');
  } catch (error) {
    const codigo = (error as { code?: string }).code ?? '';
    if (codigo.startsWith('SQLITE_BUSY')) {
      throw new ErrorComando(tr('Esquemia está en marcha. Detenla antes de restaurar.'));
    }
    // Si la base falta o está dañada, justamente por eso se restaura.
    if (codigo !== 'SQLITE_CANTOPEN' && !esDano(error)) throw error;
  } finally {
    db?.close();
  }
}

const esDano = (error: unknown) =>
  /^SQLITE_(CORRUPT|NOTADB)/.test((error as { code?: string }).code ?? '');
