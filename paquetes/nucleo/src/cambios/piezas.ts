import type { ContenidoDiagrama, Relacion, Tabla } from '../diagrama.ts';
import { indicesMongo } from '../mongo.ts';
import type { Motor } from '../motor.ts';
import { paresOrdenados } from '../mysql.ts';
import { opcionesIndice } from '../operaciones-mongo.ts';
import { recibeRelacion, sinNulos } from '../sqlserver.ts';
import { campoPostgres, indicePostgres } from '../tipos-postgres.ts';
import { clavesDe, opcionesDe } from './campos.ts';
import { expresionCanonica } from './expresion.ts';
import type { Reales } from './foto.ts';

/** Lo que tiene una tabla además de sus campos, separado en partes que se pueden quitar y poner. */

export type ClasePieza = 'pk' | 'unico' | 'indice' | 'check' | 'tipo' | 'fk' | 'disparador';

export interface Pieza {
  /** La misma que usa `Reales`: `uq:` y el id del campo, por ejemplo. */
  llave: string;
  clase: ClasePieza;
  tabla: string;
  /** Dos con la misma firma hacen lo mismo, aunque tengan otro nombre. */
  firma: string;
  /** El nombre que le puso la persona, si le puso uno. */
  nombre: string;
  /** Los campos de su tabla que usa. */
  campos: string[];
  /** Qué parte del diagrama la pide. */
  elemento: { clase: 'tabla' | 'campo' | 'indice' | 'condicion' | 'relacion'; id: string };
}

const juntar = (...partes: unknown[]) => JSON.stringify(partes);

/**
 * Las claves foráneas a las que el script les crea un índice, porque ningún otro empieza por sus
 * campos. En MySQL importa el orden.
 */
export function relacionesSinIndice(motor: Motor, c: ContenidoDiagrama, t: Tabla): Relacion[] {
  const conOrden = motor === 'mysql' || motor === 'mariadb';
  const cubiertos = [
    clavesDe(t),
    ...t.campos.filter((x) => x.unico).map((x) => [x.id]),
    ...t.indices
      .filter((i) => indicePostgres(i).metodo === 'btree' && !indicePostgres(i).donde.trim())
      .map((i) => i.campos),
  ];
  return c.relaciones.filter((r) => {
    if (r.origen !== t.id) return false;
    const destino = c.tablas.find((x) => x.id === r.destino);
    const pares = destino ? paresOrdenados(r, destino) : r.pares;
    const ids = [...new Set(pares.map((p) => p.origen))];
    const cubierta = cubiertos.some((campos) =>
      conOrden
        ? ids.every((id, i) => campos[i] === id)
        : ids.every((id) => campos.slice(0, ids.length).includes(id)),
    );
    if (!cubierta) cubiertos.push(ids);
    return !cubierta;
  });
}

/** En SQL Server, un único que admite filas sin valor es un índice con condición. */
export const conCondicion = (motor: Motor, c: ContenidoDiagrama, t: Tabla, campos: string[]) =>
  motor === 'sqlserver' &&
  t.campos.some((x) => campos.includes(x.id) && x.nulo) &&
  !recibeRelacion(c, t, campos);

export interface OpcionesPiezas {
  /** El nombre que tiene ahora cada campo que tenía otro. */
  renombrar?: (tabla: string) => (nombre: string) => string;
}

export function piezasDe(
  motor: Motor,
  c: ContenidoDiagrama,
  t: Tabla,
  { renombrar }: OpcionesPiezas = {},
): Pieza[] {
  if (motor === 'mongodb') return piezasMongo(c, t);
  const piezas: Pieza[] = [];
  const poner = (
    prefijo: string,
    clase: ClasePieza,
    id: string,
    firma: string,
    campos: string[],
    elemento: Pieza['elemento'],
    nombre = '',
  ) => {
    piezas.push({ llave: `${prefijo}:${id}`, clase, tabla: t.id, firma, campos, elemento, nombre });
  };
  const suyo = renombrar?.(t.id) ?? ((x: string) => x);
  const conRegla = t.campos.filter(
    (c) => campoPostgres(c).propio !== undefined && !/^(enum|compuesto|otro)$/.test(c.tipo),
  );
  const expresion = (texto: string) => {
    const canonica = expresionCanonica(texto, { ...opcionesDe(motor), renombrar: suyo });
    // PostgreSQL convierte al tipo de partida los campos cuyo tipo propio es una regla.
    return conRegla.reduce((x, c) => {
      const nombre = `nombre:${JSON.stringify(suyo(c.nombre))}`;
      const tipo = { integer: 'int', 'double precision': 'double' }[c.tipo] ?? c.tipo;
      return x.replaceAll(`(como ${tipo} ${nombre})`, nombre);
    }, canonica);
  };

  const pk = clavesDe(t);
  if (pk.length) {
    poner('pk', 'pk', t.id, juntar('pk', [...pk].sort()), pk, { clase: 'tabla', id: t.id });
  }
  const unico = (campos: string[]) =>
    juntar('unico', campos, conCondicion(motor, c, t, campos), '', 'btree');
  for (const x of t.campos) {
    const elemento = { clase: 'campo', id: x.id } as const;
    if (x.unico) poner('uq', 'unico', x.id, unico([x.id]), [x.id], elemento);
    const enLista = /^(enum|json)$/i.test(x.tipo) && /^(sqlite|sqlserver|oracle)$/.test(motor);
    if (enLista || (motor === 'oracle' && x.tipo === 'BOOLEAN')) {
      const firma = juntar('tipo', x.id, x.tipo.toLowerCase(), [...x.valores].sort());
      poner('tipo', 'tipo', x.id, firma, [x.id], elemento);
    }
    if (campoPostgres(x).actualizar) {
      const firma = juntar('disparador', x.id, /^date$/i.test(x.tipo));
      poner('tr', 'disparador', x.id, firma, [x.id], elemento);
    }
  }
  for (const i of t.indices) {
    const { metodo, donde } = indicePostgres(i);
    const escrita = donde.trim() && expresion(donde);
    // En SQL Server, la condición de no mirar las filas sin valor se pone sola: escribirla es igual.
    const sola = i.unico && conCondicion(motor, c, t, i.campos) && sinNulos(c, t)(i.campos);
    const condicion = sola && escrita === expresion(sola) ? '' : escrita;
    const firma =
      i.unico && !condicion
        ? unico(i.campos)
        : juntar(i.unico ? 'unico' : 'indice', i.campos, false, condicion, metodo);
    poner(
      'in',
      i.unico ? 'unico' : 'indice',
      i.id,
      firma,
      i.campos,
      { clase: 'indice', id: i.id },
      i.nombre,
    );
  }
  for (const r of t.restricciones) {
    const canonica = expresion(r.expresion);
    const usados = t.campos.filter((x) =>
      canonica
        .toLowerCase()
        .includes(
          `nombre:${JSON.stringify(renombrar ? renombrar(t.id)(x.nombre) : x.nombre).toLowerCase()}`,
        ),
    );
    poner(
      'ck',
      'check',
      r.id,
      juntar('check', canonica),
      usados.map((x) => x.id),
      { clase: 'condicion', id: r.id },
      r.nombre,
    );
  }
  for (const r of c.relaciones) {
    if (r.origen !== t.id) continue;
    const accion = (x: string) =>
      x === 'NO ACTION' && /^(mysql|mariadb)$/.test(motor) ? 'RESTRICT' : x;
    const pares = r.pares.map((p) => `${p.origen}>${p.destino}`).sort();
    const firma = juntar('fk', r.destino, pares, accion(r.alBorrar), accion(r.alActualizar));
    const campos = r.pares.map((p) => p.origen);
    poner('fk', 'fk', r.id, firma, campos, { clase: 'relacion', id: r.id });
  }
  for (const r of relacionesSinIndice(motor, c, t)) {
    const destino = c.tablas.find((x) => x.id === r.destino);
    // MySQL y MariaDB los crean en el orden de la clave a la que apuntan, y ahí el orden importa.
    const ordenan = destino && /^(mysql|mariadb)$/.test(motor);
    const pares = ordenan ? paresOrdenados(r, destino) : r.pares;
    const campos = [...new Set(pares.map((p) => p.origen))];
    const firma = juntar('indice', campos, false, '', 'btree');
    poner('ix', 'indice', r.id, firma, campos, { clase: 'relacion', id: r.id });
  }
  return piezas;
}

const ELEMENTO = { uq: 'campo', in: 'indice', ix: 'relacion' } as const;

/** De una colección, sus índices: lo demás está en el validador. */
function piezasMongo(c: ContenidoDiagrama, t: Tabla): Pieza[] {
  return indicesMongo(c, t).map(({ llave, claves, opciones: { name, ...opciones } }) => {
    const [prefijo = '', id = ''] = llave.split(':');
    const suyo = t.indices.find((i) => i.id === id);
    const campos = suyo ? suyo.campos : [prefijo === 'ix' ? origenDe(c, id) : id];
    // En uno de texto no importa el orden.
    const enOrden = suyo && opcionesIndice(suyo).texto ? [...campos].sort() : campos;
    return {
      llave,
      clase: opciones.unique ? 'unico' : 'indice',
      tabla: t.id,
      // Por id y no por nombre: si solo cambia el nombre del campo, se ve en el campo.
      firma: juntar(enOrden, Object.values(claves), Object.entries(opciones).sort()),
      nombre: suyo?.nombre ?? '',
      campos,
      elemento: { clase: ELEMENTO[prefijo as keyof typeof ELEMENTO], id },
    };
  });
}

const origenDe = (c: ContenidoDiagrama, relacion: string) =>
  c.relaciones.find((r) => r.id === relacion)?.pares[0]?.origen ?? '';

/** Las partes que de verdad están en la base: el índice de una relación puede faltar. */
export function piezasReales(piezas: Pieza[], reales: Reales): { hay: Pieza[]; faltan: Pieza[] } {
  const falta = (p: Pieza) => p.llave.startsWith('ix:') && reales.nombres[p.llave] === undefined;
  return { hay: piezas.filter((p) => !falta(p)), faltan: piezas.filter(falta) };
}
