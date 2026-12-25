import type { ContenidoDiagrama } from './diagrama.ts';
import { tr } from './idioma.ts';
import type { Problema } from './problema.ts';
import { type ReglasRevision, revisarComun } from './revision-comun.ts';
import { defectoSqlite, nombreSqlite } from './sqlite.ts';
import { TIPOS_SQLITE } from './tipos-sqlite.ts';

const REGLAS: ReglasRevision = {
  motor: 'sqlite',
  tipos: TIPOS_SQLITE,
  comillas: 'todas',
  nombrar: nombreSqlite,
  nombre: (nombre) => {
    if (/^sqlite_/i.test(nombre)) return tr('no puede empezar con sqlite_, que es de SQLite');
    return /[\0\r\n]/.test(nombre)
      ? tr('tiene símbolos que {motor} no admite', { motor: 'SQLite' })
      : null;
  },
  defecto: defectoSqlite,
  maximoCampos: 1000,
  variable: /\b(select)\b|\bregexp\b/i,
  variableIndice:
    /\b(?:(random|randomblob|date|time|datetime|julianday|unixepoch|strftime|changes|last_insert_rowid)\s*\(|(current_date|current_time|current_timestamp|select|regexp)\b)/i,
  autoincrementoSoloEnClave: true,
  indicesEnTodaLaBase: true,
  indicesComoTablas: true,
};

/** Busca lo que haría fallar el script en SQLite, y da algunos consejos. */
export const revisarSqlite = (contenido: ContenidoDiagrama): Problema[] =>
  revisarComun(contenido, REGLAS);
