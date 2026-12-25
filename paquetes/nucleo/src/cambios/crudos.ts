import { expresionCerradaComun } from '../defecto-comun.ts';
import type { Motor } from '../motor.ts';
import { expresionCerrada } from '../mysql.ts';
import type { FotoBase } from './foto.ts';

/**
 * Hay partes de la lectura que van al script tal como las escribió la base. La lectura la guarda
 * cualquiera que edite el diagrama, así que antes se comprueba que ninguna traiga otra sentencia
 * escondida.
 */

/** Los textos, los nombres entre comillas y los comentarios de SQLite, que pueden decir lo que sea. */
const APARTE =
  /'(?:[^']|'')*'|"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]*\]|--[^\n]*|\/\*(?:(?!\*\/)[\s\S])*\*\//g;

/** Un solo `CREATE INDEX` o `CREATE TRIGGER`. */
export function unaSentenciaSqlite(sql: string): boolean {
  const limpia = sql.replace(APARTE, ' ').trim().replace(/;$/, '');
  if (/['"`[\]\0]|\/\*/.test(limpia)) return false;
  if (/^CREATE\s+(UNIQUE\s+)?INDEX\b/i.test(limpia)) return !limpia.includes(';');
  if (!/^CREATE\s+(TEMP\s+|TEMPORARY\s+)?TRIGGER\b/i.test(limpia)) return false;
  // Lo que un disparador ejecuta va entre BEGIN y END, y después no puede haber nada.
  let nivel = 0;
  let empezo = false;
  for (const { 0: palabra, index } of limpia.matchAll(/\b(BEGIN|CASE|END)\b|;/gi)) {
    if (palabra === ';') {
      if (nivel === 0) return false;
    } else if (/^end$/i.test(palabra)) {
      if (--nivel < 0) return false;
      if (nivel === 0 && empezo) return index + palabra.length === limpia.length;
    } else {
      nivel++;
      empezo ||= /^begin$/i.test(palabra);
    }
  }
  return false;
}

/** La lectura sin lo que no se puede poner en un script, y si había algo así. */
export function sinCrudosPeligrosos(motor: Motor, foto: FotoBase): [FotoBase, boolean] {
  if (motor === 'mongodb') return [foto, false];
  const { reales } = foto;
  const cerrado = (x: string) =>
    motor === 'mysql' || motor === 'mariadb'
      ? expresionCerrada(x)
      : expresionCerradaComun(x, motor === 'sqlite' ? 'todas' : 'corchetes');
  let habia = false;
  const quedan = (x: string, bien: (x: string) => boolean) => {
    const si = !x.trim() || bien(x);
    habia ||= !si;
    return si;
  };
  const filtrar = (x: Record<string, string>) =>
    Object.fromEntries(Object.entries(x).filter(([, v]) => quedan(v, cerrado)));
  const limpios = {
    ...reales,
    tipos: filtrar(reales.tipos),
    colaciones: filtrar(reales.colaciones),
    detalles: filtrar(reales.detalles),
    opciones: filtrar(reales.opciones),
    otros: Object.fromEntries(
      Object.entries(reales.otros).map(([id, lista]) => [
        id,
        lista.filter((x) => quedan(x, unaSentenciaSqlite)),
      ]),
    ),
  };
  return [habia ? { ...foto, reales: limpios } : foto, habia];
}
