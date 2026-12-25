import type { Campo } from '../diagrama.ts';
import { tr } from '../idioma.ts';
import { defectoSqlite, FUNCIONES_SQLITE } from '../sqlite.ts';
import { TIPOS_SQLITE } from '../tipos-sqlite.ts';
import {
  ATRIBUTOS,
  comoLista,
  leerDefectoComun,
  nombreDisparador,
  pasarALista,
  sinCitar,
} from './comun.ts';
import type { Lector } from './lector.ts';
import type { Dialecto, Mesa } from './sql.ts';

/**
 * SQLite admite cualquier palabra como tipo, y decide por partes de su nombre. Aquí se sigue la
 * misma idea, y de lo que no dice nada conocido se avisa.
 */
function leerTipo(l: Lector, avisar: (mensaje: string) => void): Partial<Campo> {
  const palabras: string[] = [];
  while (!l.fin && !l.esSigno('(') && !ATRIBUTOS.includes(l.palabra())) {
    if (l.palabra() === 'AUTOINCREMENT') break;
    palabras.push(l.nombre().toUpperCase());
  }
  const parametros = l.esSigno('(') ? l.grupo().expresion().replace(/\s+/g, '') : '';
  const escrito = palabras.join(' ');
  const [largo = ''] = /^\d+$/.exec(parametros) ?? [];
  if (/INT/.test(escrito) && !/INTERVAL/.test(escrito)) return { tipo: 'INTEGER' };
  if (/^BOOL/.test(escrito)) return { tipo: 'BOOLEAN' };
  if (/^(DATETIME|TIMESTAMP)/.test(escrito)) return { tipo: 'DATETIME' };
  if (/^(DATE|TIME)$/.test(escrito)) return { tipo: escrito };
  if (escrito === 'JSON') return { tipo: 'JSON' };
  if (escrito === 'VARCHAR' || (/CHAR/.test(escrito) && largo))
    return { tipo: 'VARCHAR', parametros: largo };
  if (/CHAR|CLOB|TEXT/.test(escrito)) return { tipo: 'TEXT' };
  if (/BLOB/.test(escrito)) return { tipo: 'BLOB' };
  if (/REAL|FLOA|DOUB/.test(escrito)) return { tipo: 'REAL' };
  if (/^(NUMERIC|DECIMAL|NUMBER|MONEY)$/.test(escrito)) {
    return { tipo: 'NUMERIC', parametros: /^\d+(,\d+)?$/.test(parametros) ? parametros : '' };
  }
  avisar(
    escrito
      ? tr('el tipo {escrito} no está en Esquemia, y queda como TEXT', { escrito })
      : tr('no dice su tipo, y queda como TEXT'),
  );
  return { tipo: 'TEXT' };
}

/** Un disparador que solo pone la fecha al cambiar la fila es un atributo del campo. */
function leerDisparador(l: Lector, mesa: Mesa): boolean {
  const nombre = String.raw`(?:"((?:[^"]|"")+)"|([\p{L}_][\p{L}\p{N}_]*))`;
  const m = new RegExp(
    String.raw`^CREATE\s+TRIGGER\s.*\sAFTER\s+UPDATE\s+ON\s.*\sBEGIN\s+UPDATE\s+${nombre}\s+SET\s+${nombre}\s*=\s*(?:CURRENT_TIMESTAMP|CURRENT_DATE|datetime\s*\(\s*'now'\s*\))\s+WHERE\s[^;]*;\s*END$`,
    'isu',
  ).exec(l.expresion());
  const [, citada, tabla, citado, simple] = m ?? [];
  const t = mesa.buscar(citada?.replaceAll('""', '"') ?? tabla ?? '');
  const cual = (citado?.replaceAll('""', '"') ?? simple ?? '').toLowerCase();
  const campo = t?.campos.find((c) => c.nombre.toLowerCase() === cual);
  if (!campo || !TIPOS_SQLITE.find((x) => x.nombre === campo.tipo)?.fecha) return false;
  campo.postgres = { lista: false, actualizar: true };
  mesa.nombrar(`tr:${campo.id}`, nombreDisparador(l));
  return true;
}

export const dialectoSqlite = (): Dialecto => ({
  lexico: {
    comillaNombre: '"`',
    corchetes: true,
    escapes: false,
    comentariosMysql: false,
    psql: false,
    rutina: /CREATE\s+(?:TEMP\s+|TEMPORARY\s+)?TRIGGER\b/iy,
  },
  parciales: true,
  restricciones: ['CONSTRAINT', 'PRIMARY', 'UNIQUE', 'CHECK', 'FOREIGN'],
  sinAccion: 'NO ACTION',
  indicesConLargo: false,
  clave: (nombre) => nombre.toLowerCase(),
  tipo: leerTipo,

  defecto(l, campo) {
    const valor = l.esSigno('(') ? l.grupo() : l.valor();
    return leerDefectoComun(valor, campo, {
      tipo: TIPOS_SQLITE.find((t) => t.nombre === campo.tipo),
      defecto: defectoSqlite,
      funciones: FUNCIONES_SQLITE,
    });
  },

  atributo(l, campo, t, mesa) {
    if (l.tomar('AUTOINCREMENT')) campo.autoincremento = true;
    else if (l.tomar('COLLATE')) {
      const nombre = l.nombre().toUpperCase();
      if (nombre !== 'BINARY')
        mesa.agrupar(tr('sus campos quedan sin COLLATE {nombre}', { nombre }), t);
    } else if (l.tomar('ON', 'CONFLICT')) l.avanzar();
    else return !!l.una('ASC', 'DESC');
    return true;
  },

  condicion(expresion, tabla) {
    const lista = comoLista(expresion, tabla, (c) => c.tipo === 'TEXT');
    if (lista) {
      pasarALista(lista.campo, 'ENUM', lista.valores);
      return true;
    }
    const [, vacio, nombre] =
      /^(?:("(?:[^"]|"")+"|[^"\s]+)\s+IS\s+NULL\s+OR\s+)?json_valid\s*\(\s*("(?:[^"]|"")+"|[^"\s]+)\s*\)$/i.exec(
        expresion,
      ) ?? [];
    if (vacio && vacio !== nombre) return false;
    const campo = tabla.campos.find(
      (c) => nombre && c.nombre === sinCitar(nombre) && c.tipo === 'TEXT',
    );
    if (campo) campo.tipo = 'JSON';
    return !!campo;
  },

  sentencia(l, mesa) {
    if (l.palabra() !== 'CREATE') return false;
    // Las que SQLite crea para él, como sqlite_sequence, salen también en sus copias.
    if (l.palabra(1) === 'TABLE' && /^sqlite_/i.test(l.ver(2)?.valor ?? '')) return true;
    return l.palabra(1) === 'TRIGGER' && leerDisparador(l, mesa);
  },
});
