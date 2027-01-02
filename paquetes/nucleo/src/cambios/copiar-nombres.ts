import type { Tabla } from '../diagrama.ts';
import { foraneaSql, listaDe } from '../generar-comun.ts';
import { NOMBRAR } from '../renombrar.ts';
import type { MotorSql } from '../tipos.ts';
import { mismoNombre } from './comparar.ts';
import type { FotoBase } from './foto.ts';
import { ordenarRenombres } from './mongo.ts';

/**
 * Una copia hecha con el diagrama tiene los nombres que pone Esquemia, y el script de cambios usa los
 * de la base. Estas sentencias le ponen a la copia los de la base, para ensayar el mismo script.
 */

const SOLO_TABLA = ['pk', 'fk', 'ck', 'tipo', 'df'];

const texto = (x: string) => `'${x.replaceAll("'", "''")}'`;

interface Cosa {
  llave: string;
  prefijo: string;
  id: string;
  tabla: Tabla;
  de: string;
  a: string;
}

export function copiarNombres(motor: MotorSql, copia: FotoBase, base: FotoBase): string[] {
  const { contenido: c } = copia;
  const nombrar = NOMBRAR[motor];
  const campoEn = (id: string) => c.tablas.find((t) => t.campos.some((x) => x.id === id));
  const relacion = (id: string) => c.relaciones.find((r) => r.id === id);
  const tablaDe = (prefijo: string, id: string): Tabla | undefined => {
    if (prefijo === 'pk') return c.tablas.find((t) => t.id === id);
    if (prefijo === 'fk' || prefijo === 'ix') {
      return c.tablas.find((t) => t.id === relacion(id)?.origen);
    }
    if (prefijo === 'in') return c.tablas.find((t) => t.indices.some((i) => i.id === id));
    if (prefijo === 'ck') return c.tablas.find((t) => t.restricciones.some((r) => r.id === id));
    return campoEn(id);
  };
  const cosas = Object.entries(copia.reales.nombres).flatMap(([llave, de]): Cosa[] => {
    const [prefijo = '', id = ''] = llave.split(':');
    const [tabla, a] = [tablaDe(prefijo, id), base.reales.nombres[llave]];
    return tabla && a !== undefined ? [{ llave, prefijo, id, tabla, de, a }] : [];
  });
  const sentencias: string[] = [];
  const esClave = (foto: FotoBase, x: Cosa) =>
    SOLO_TABLA.includes(x.prefijo) || foto.reales.restricciones.includes(x.llave);

  // Lo mismo puede ser una restricción en un lado y solo un índice en el otro.
  const pasadas = new Set<Cosa>();
  for (const x of cosas) {
    if (!/^(uq|in)$/.test(x.prefijo) || motor === 'mysql' || motor === 'mariadb') continue;
    const [antes, ahora] = [esClave(copia, x), esClave(base, x)];
    if (motor === 'sqlite' || antes === ahora) continue;
    const indice = x.tabla.indices.find((i) => i.id === x.id);
    const campos = (indice?.campos ?? [x.id]).map(
      (id) => x.tabla.campos.find((y) => y.id === id)?.nombre ?? '',
    );
    const [tabla, lista] = [nombrar(x.tabla.nombre), listaDe(nombrar, campos)];
    pasadas.add(x);
    sentencias.push(
      antes
        ? `ALTER TABLE ${tabla} DROP CONSTRAINT ${nombrar(x.de)}`
        : `DROP INDEX ${nombrar(x.de)}${motor === 'sqlserver' ? ` ON ${tabla}` : ''}`,
      ahora
        ? `ALTER TABLE ${tabla} ADD CONSTRAINT ${nombrar(x.a)} UNIQUE ${lista}`
        : `CREATE UNIQUE INDEX ${nombrar(x.a)} ON ${tabla} ${lista}`,
    );
  }

  // Un índice y una restricción pueden llamarse igual, y en MySQL casi siempre pasa.
  const grupoDe = (x: Cosa) => {
    if (x.prefijo === 'tr') return 'tr';
    if (motor === 'mysql' || motor === 'mariadb') {
      return /^(uq|in|ix)$/.test(x.prefijo) ? `indice ${x.tabla.id}` : 'restriccion';
    }
    const deIndice = motor === 'postgresql' && /^(pk|uq|in)$/.test(x.prefijo);
    return esClave(copia, x) && !deIndice ? 'restriccion' : 'indice';
  };
  const cambian = cosas.filter((x) => !pasadas.has(x) && !mismoNombre(motor, x.de, x.a));
  if (motor === 'mysql' || motor === 'mariadb') {
    // No tienen cómo cambiarles el nombre: se quitan todas y se vuelven a crear.
    const foraneas = cambian.filter((x) => x.prefijo === 'fk');
    const enTabla = (x: Cosa) => `ALTER TABLE ${nombrar(x.tabla.nombre)}`;
    for (const x of foraneas) sentencias.push(`${enTabla(x)} DROP FOREIGN KEY ${nombrar(x.de)}`);
    for (const x of foraneas) {
      const r = relacion(x.id);
      const f = r && foraneaSql(c, r, nombrar);
      if (!r || !f) continue;
      sentencias.push(
        `${enTabla(x)} ADD CONSTRAINT ${nombrar(x.a)} ${f.sql} ON DELETE ${r.alBorrar} ON UPDATE ${r.alActualizar}`,
      );
    }
  }
  for (const grupo of new Set(cambian.map(grupoDe))) {
    const suyas = cambian.filter((x) => grupoDe(x) === grupo);
    const moviendo = new Set(suyas);
    const usados = new Set(
      cosas.filter((x) => !moviendo.has(x) && grupoDe(x) === grupo).map((x) => x.de),
    );
    const pedidos = new Map<string, Cosa>();
    for (const x of suyas) {
      if (usados.has(x.a)) continue;
      usados.add(x.a);
      pedidos.set(x.llave, x);
    }
    const lista = [...pedidos.values()];
    for (const { id, de, a } of ordenarRenombres(
      lista.map((x) => ({ id: x.llave, de: x.de, a: x.a })),
      lista.map((x) => x.de),
    )) {
      const x = pedidos.get(id);
      if (!x) continue;
      if (motor !== 'sqlite') sentencias.push(...renombrar(motor, x, esClave(copia, x), de, a));
      else if (x.prefijo === 'ix') {
        // No le cambia el nombre a un índice. Los demás ya se crearon con el suyo.
        const campos = (relacion(x.id)?.pares ?? []).map(
          (p) => x.tabla.campos.find((y) => y.id === p.origen)?.nombre ?? '',
        );
        sentencias.push(
          `DROP INDEX ${nombrar(de)}`,
          `CREATE INDEX ${nombrar(a)} ON ${nombrar(x.tabla.nombre)} ${listaDe(nombrar, campos)}`,
        );
      }
    }
  }

  // Una relación que en la base no tiene índice tampoco lo lleva en la copia.
  if (motor !== 'mysql' && motor !== 'mariadb') {
    for (const [llave, nombre] of Object.entries(copia.reales.nombres)) {
      if (!llave.startsWith('ix:') || base.reales.nombres[llave] !== undefined) continue;
      const tabla = tablaDe('ix', llave.slice(3).split('#')[0] ?? '');
      if (!tabla) continue;
      sentencias.push(
        `DROP INDEX ${nombrar(nombre)}${motor === 'sqlserver' ? ` ON ${nombrar(tabla.nombre)}` : ''}`,
      );
    }
  }
  sentencias.push(...repetidas(motor, copia, base, tablaDe));
  if (motor === 'postgresql') sentencias.push(...dePostgres(copia, base));
  return sentencias;
}

/** Lo que en la base está de más, como un único y un índice de lo mismo, y el diagrama no dibuja. */
function repetidas(
  motor: MotorSql,
  { contenido: c, reales }: FotoBase,
  base: FotoBase,
  tablaDe: (prefijo: string, id: string) => Tabla | undefined,
): string[] {
  const nombrar = NOMBRAR[motor];
  return Object.entries(base.reales.nombres).flatMap(([llave, nombre]) => {
    // El índice de una relación puede sobrar, si la clave ya empieza con sus campos: en la base está.
    const [, prefijo = '', id = ''] =
      /^(uq|in|ix|fk|ck):(.*)#\d+$/.exec(llave) ?? /^(ix):([^#]*)$/.exec(llave) ?? [];
    if (!prefijo || reales.nombres[llave] !== undefined || /^sqlite_/i.test(nombre)) return [];
    const t = tablaDe(prefijo, id);
    if (!t) return [];
    const [tabla, suyo] = [nombrar(t.nombre), nombrar(nombre)];
    const r = c.relaciones.find((x) => x.id === id);
    const indice = t.indices.find((i) => i.id === id);
    if (prefijo === 'ck' || prefijo === 'fk') {
      if (motor === 'sqlite') return [];
      const f = prefijo === 'fk' && r && foraneaSql(c, r, nombrar);
      const regla = prefijo === 'ck' && t.restricciones.find((x) => x.id === id);
      if (regla) return [`ALTER TABLE ${tabla} ADD CONSTRAINT ${suyo} CHECK (${regla.expresion})`];
      if (!f || !r) return [];
      const acciones =
        motor === 'oracle'
          ? /^(CASCADE|SET NULL)$/.test(r.alBorrar)
            ? ` ON DELETE ${r.alBorrar}`
            : ''
          : ` ON DELETE ${r.alBorrar} ON UPDATE ${r.alActualizar}`;
      return [`ALTER TABLE ${tabla} ADD CONSTRAINT ${suyo} ${f.sql}${acciones}`];
    }
    const campos = (indice?.campos ?? r?.pares.map((p) => p.origen) ?? [id]).map(
      (x) => t.campos.find((y) => y.id === x)?.nombre ?? '',
    );
    const lista = listaDe(nombrar, campos);
    const unico = prefijo === 'uq' || !!indice?.unico;
    return base.reales.restricciones.includes(llave)
      ? [`ALTER TABLE ${tabla} ADD CONSTRAINT ${suyo} UNIQUE ${lista}`]
      : [`CREATE ${unico ? 'UNIQUE ' : ''}INDEX ${suyo} ON ${tabla} ${lista}`];
  });
}

function renombrar(
  motor: MotorSql,
  { prefijo, tabla }: Cosa,
  esClave: boolean,
  de: string,
  a: string,
): string[] {
  const nombrar = NOMBRAR[motor];
  const [enTabla, viejo, nuevo] = [`ALTER TABLE ${nombrar(tabla.nombre)}`, nombrar(de), nombrar(a)];
  switch (motor) {
    case 'postgresql':
      if (prefijo === 'tr') {
        return [`ALTER TRIGGER ${viejo} ON ${nombrar(tabla.nombre)} RENAME TO ${nuevo}`];
      }
      return esClave
        ? [`${enTabla} RENAME CONSTRAINT ${viejo} TO ${nuevo}`]
        : [`ALTER INDEX ${viejo} RENAME TO ${nuevo}`];
    case 'oracle':
      if (prefijo === 'tr') return [`ALTER TRIGGER ${viejo} RENAME TO ${nuevo}`];
      return esClave
        ? [`${enTabla} RENAME CONSTRAINT ${viejo} TO ${nuevo}`]
        : [`ALTER INDEX ${viejo} RENAME TO ${nuevo}`];
    case 'sqlserver': {
      const suyo = esClave || prefijo === 'tr' ? viejo : `${nombrar(tabla.nombre)}.${viejo}`;
      const clase = esClave || prefijo === 'tr' ? 'OBJECT' : 'INDEX';
      return [`EXEC sp_rename N${texto(suyo)}, N${texto(a)}, N'${clase}'`];
    }
    default: {
      if (/^(uq|in|ix)$/.test(prefijo)) return [`${enTabla} RENAME INDEX ${viejo} TO ${nuevo}`];
      return [];
    }
  }
}

/** Los tipos `enum`, que en la base puede compartir más de un campo, y los campos `serial`. */
function dePostgres(copia: FotoBase, base: FotoBase): string[] {
  const nombrar = NOMBRAR.postgresql;
  const sentencias: string[] = [];
  const suelto = (x: string) => x.replace(/\[\]$/, '');
  for (const t of copia.contenido.tipos ?? []) {
    const [de, a] = [copia, base].map((f) => f.reales.nombres[`dom:${t.id}`]);
    if (t.clase !== 'regla' || !de || !a || de === a) continue;
    sentencias.push(
      `ALTER DOMAIN ${nombrar(t.nombre)} RENAME CONSTRAINT ${nombrar(de)} TO ${nombrar(a)}`,
    );
  }
  const hechos = new Map<string, string>();
  const creados = new Set(Object.values(copia.reales.tipos).map(suelto));
  const dejados = new Set<string>();
  for (const t of copia.contenido.tablas) {
    const enTabla = `ALTER TABLE ${nombrar(t.nombre)}`;
    for (const x of t.campos) {
      const campo = nombrar(x.nombre);
      const [de, a] = [copia, base].map((f) => f.reales.tipos[x.id] ?? '') as [string, string];
      if (x.tipo === 'enum' && x.postgres?.propio === undefined && de && a && de !== a) {
        const [viejo, nuevo] = [suelto(de), suelto(a)];
        const lista = a.endsWith('[]') ? '[]' : '';
        if (!hechos.has(viejo) && !creados.has(nuevo)) {
          sentencias.push(`ALTER TYPE ${viejo} RENAME TO ${nuevo}`);
          hechos.set(viejo, nuevo);
          creados.add(nuevo);
        } else if (hechos.get(viejo) !== nuevo) {
          if (!hechos.has(viejo)) dejados.add(viejo);
          const defecto = x.porDefecto !== null;
          const [, valor] = /^\(?'(.*)'(?:::.*)?\)?$/s.exec(x.porDefecto ?? '') ?? [];
          if (defecto) sentencias.push(`${enTabla} ALTER COLUMN ${campo} DROP DEFAULT`);
          sentencias.push(
            `${enTabla} ALTER COLUMN ${campo} TYPE ${nuevo}${lista} USING ${campo}::text${lista}::${nuevo}${lista}`,
          );
          if (defecto) {
            const escrito = texto((valor ?? x.porDefecto ?? '').replaceAll("''", "'"));
            sentencias.push(`${enTabla} ALTER COLUMN ${campo} SET DEFAULT ${escrito}`);
          }
        }
      }
      if (base.reales.seriales.includes(x.id) && !copia.reales.seriales.includes(x.id)) {
        const secuencia = nombrar(`${t.nombre}_${x.nombre}_seq`.slice(0, 60));
        sentencias.push(
          `${enTabla} ALTER COLUMN ${campo} DROP IDENTITY`,
          `CREATE SEQUENCE ${secuencia} OWNED BY ${nombrar(t.nombre)}.${campo}`,
          `${enTabla} ALTER COLUMN ${campo} SET DEFAULT nextval(${texto(secuencia)})`,
        );
      }
    }
  }
  sentencias.push(...[...dejados].filter((x) => !hechos.has(x)).map((x) => `DROP TYPE ${x}`));
  return sentencias;
}
