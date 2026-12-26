import { clavesDe } from './cambios/campos.ts';
import type { FotoBase } from './cambios/foto.ts';
import { conCondicion, piezasDe, piezasReales } from './cambios/piezas.ts';
import type { ContenidoDiagrama, Indice, Tabla } from './diagrama.ts';
import { type Frase, tr } from './idioma.ts';
import type { Motor } from './motor.ts';
import {
  cambiarCampo,
  cambiarTablas,
  crearId,
  nombreLibre,
  nombresDeIndices,
} from './operaciones.ts';
import { opcionesIndice } from './operaciones-mongo.ts';
import type { Problema } from './problema.ts';
import { rutaCampo } from './tipos-mongo.ts';
import { indicePostgres } from './tipos-postgres.ts';
import { esHeredado, madresDe } from './tipos-propios.ts';

/**
 * Lo que se podría diseñar mejor. A diferencia de los problemas, nada de esto haría fallar el
 * script, y a veces está bien como está: por eso cada consejo se puede callar.
 */

export const REGLAS = [
  'indice-recortado',
  'relacion-sin-indice',
  'indice-incluido',
  'indice-si-no',
  'dinero-aproximado',
  'fecha-sin-zona',
  'tabla-suelta',
] as const;
export type Regla = (typeof REGLAS)[number];

/** Cómo se llama cada regla y por qué importa. */
export const TEXTO_REGLA: Record<Regla, { titulo: Frase; porque: Frase }> = {
  'indice-recortado': {
    titulo: 'Índices que perdieron un campo',
    porque: 'Se pensaron para buscar por todos sus campos. Con los que quedan, quizá ya no sirven.',
  },
  'relacion-sin-indice': {
    titulo: 'Relaciones sin índice en la base',
    porque: 'Buscar por ese campo, o borrar en la otra tabla, obliga a recorrer la tabla entera.',
  },
  'indice-incluido': {
    titulo: 'Índices incluidos en otro',
    porque:
      'El otro índice empieza por los mismos campos, así que ya sirve para esas búsquedas. Dos ocupan más y hacen más lento guardar.',
  },
  'indice-si-no': {
    titulo: 'Índices solo de un sí o no',
    porque:
      'Casi nunca ayudan: cada valor suele estar en muchas filas, y la base prefiere recorrerlas todas.',
  },
  'dinero-aproximado': {
    titulo: 'Dinero en números aproximados',
    porque: 'Los números aproximados pierden centavos al sumar.',
  },
  'fecha-sin-zona': {
    titulo: 'Fecha y hora sin zona',
    porque:
      'No dicen a qué momento exacto se refieren. Al cambiarlas en una base con datos, PostgreSQL entiende las horas en la zona de la conexión: revísalo antes.',
  },
  'tabla-suelta': {
    titulo: 'Tablas sin ninguna relación',
    porque: 'Puede que falte una. Si es así a propósito, como un registro de eventos, cállalo.',
  },
};

export interface Consejo extends Problema {
  regla: Regla;
  /** La regla y el id de lo que señala. Es lo que se guarda al callarlo. */
  clave: string;
}

/** Calla todos los de una regla, también los que aparezcan después. */
export const claveDeRegla = (regla: Regla) => `${regla}:*`;

export const estaCallado = (c: ContenidoDiagrama, { regla, clave }: Consejo) =>
  !!c.callados?.some((x) => x === clave || x === claveDeRegla(regla));

export function callar(c: ContenidoDiagrama, claves: string[]): ContenidoDiagrama {
  // Lo que ya no está en el diagrama no vuelve: se olvida, para que la lista no crezca sin fin.
  const hay = new Set([
    '*',
    ...c.relaciones.map((r) => r.id),
    ...c.tablas.flatMap((t) => [t, ...t.campos, ...t.indices].map((x) => x.id)),
  ]);
  const quedan = (c.callados ?? []).filter((x) => hay.has(x.slice(x.indexOf(':') + 1)));
  return { ...c, callados: [...new Set([...quedan, ...claves])] };
}

export const dejarDeCallar = ({ callados: _, ...c }: ContenidoDiagrama): ContenidoDiagrama => c;

/** Palabras que en un campo casi siempre son dinero, en español y en inglés. */
const DINERO = new Set(
  (
    'precio precios importe monto costo coste saldo salario sueldo subtotal total descuento pago ' +
    'price amount cost balance salary subtotal discount payment fee'
  ).split(' '),
);
const palabrasDe = (nombre: string) =>
  nombre
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .split(/[^a-z]+/);

const APROXIMADOS = /^(float|double|double precision|real|binary_float|binary_double)$/i;
/** SQLite no tiene decimales exactos: ahí no hay nada mejor que ofrecer. */
const EXACTO: Partial<Record<Motor, string>> = {
  mysql: 'DECIMAL',
  mariadb: 'DECIMAL',
  postgresql: 'numeric',
  sqlserver: 'decimal',
  oracle: 'NUMBER',
  mongodb: 'decimal',
};

/** Busca por el orden de sus campos, en todas las filas. */
const esSencillo = (i: Indice) => {
  const { metodo, donde } = indicePostgres(i);
  const { texto, caduca } = opcionesIndice(i);
  return metodo === 'btree' && !donde.trim() && !texto && !caduca.trim();
};

/** Los índices que sirven para buscar por sus primeros campos, y cómo se llaman. */
function quienesCubren(motor: Motor, c: ContenidoDiagrama, t: Tabla) {
  return [
    { id: '', nombre: tr('la clave primaria'), campos: clavesDe(t), al: [] as string[] },
    ...t.indices
      .filter(esSencillo)
      // Los que solo guardan las filas con valor no encuentran las demás.
      .filter((i) => !i.unico || (motor !== 'mongodb' && !conCondicion(motor, c, t, i.campos)))
      .map((i) => ({
        id: i.id,
        nombre: i.nombre,
        campos: i.campos,
        al: opcionesIndice(i).descendentes,
      })),
  ];
}

/** La foto es la última lectura de la base, si hay: algunos consejos salen de compararla. */
export function aconsejar(
  motor: Motor,
  c: ContenidoDiagrama,
  foto: FotoBase | null = null,
): Consejo[] {
  const lista: Consejo[] = [];
  const poner = (regla: Regla, id: string, datos: Omit<Problema, 'nivel'>) =>
    lista.push({ ...datos, nivel: 'aviso', regla, clave: `${regla}:${id}` });
  const leidas = new Map(foto?.contenido.tablas.map((t) => [t.id, t]));
  const leidasRelaciones = new Map(foto?.contenido.relaciones.map((r) => [r.id, r]));
  const unidas = new Set([
    ...c.relaciones.flatMap((r) => [r.origen, r.destino]),
    ...c.tablas.flatMap((t) => (madresDe(t).length ? [t.id, ...madresDe(t)] : [])),
  ]);

  for (const t of c.tablas) {
    const campos = new Map(t.campos.map((x) => [x.id, x]));
    const nombres = (ids: string[]) =>
      ids
        .map((id) => {
          const x = campos.get(id);
          return x ? rutaCampo(t.campos, x) : '?';
        })
        .join(', ');
    const quitar = (i: Indice): Problema['arreglo'] => ({
      etiqueta: tr('Quitar el índice'),
      aplicar: (x) =>
        cambiarTablas(x, t.id, (t) => ({ ...t, indices: t.indices.filter((y) => y.id !== i.id) })),
    });

    const enBase = new Map(leidas.get(t.id)?.indices.map((i) => [i.id, i]));
    const cubren = quienesCubren(motor, c, t);
    for (const i of t.indices) {
      if (!i.campos.length) continue;
      const lugar = `${t.nombre}.${i.nombre}`;
      const perdidos = (enBase.get(i.id)?.campos ?? []).filter((id) => !campos.has(id));
      if (perdidos.length) {
        const antes = leidas.get(t.id)?.campos ?? [];
        poner('indice-recortado', i.id, {
          mensaje: tr('{lugar} también usaba {antes} y queda solo con {ahora}.', {
            lugar,
            antes: antes
              .filter((x) => perdidos.includes(x.id))
              .map((x) => x.nombre)
              .join(', '),
            ahora: nombres(i.campos),
          }),
          tabla: t.id,
          arreglo: quitar(i),
        });
        continue;
      }
      if (i.unico || !esSencillo(i)) continue;
      const { descendentes } = opcionesIndice(i);
      const otro = cubren.find(
        (o) =>
          o.id !== i.id &&
          o.campos.length > i.campos.length &&
          i.campos.every(
            (id, n) => o.campos[n] === id && o.al.includes(id) === descendentes.includes(id),
          ),
      );
      if (otro) {
        poner('indice-incluido', i.id, {
          mensaje: tr('{lugar} ({campos}) está al comienzo de {otro} ({suyos}).', {
            lugar,
            campos: nombres(i.campos),
            otro: otro.nombre,
            suyos: nombres(otro.campos),
          }),
          tabla: t.id,
          arreglo: quitar(i),
        });
      } else if (i.campos.every((id) => /^(bool|boolean|bit)$/i.test(campos.get(id)?.tipo ?? ''))) {
        poner('indice-si-no', i.id, {
          mensaje: tr('{lugar} solo tiene {campos}.', { lugar, campos: nombres(i.campos) }),
          tabla: t.id,
          arreglo: quitar(i),
        });
      }
    }

    if (foto && leidas.has(t.id)) {
      const { faltan } = piezasReales(piezasDe(motor, c, t), foto.reales);
      for (const p of faltan) {
        const id = p.elemento.id;
        const vieja = leidasRelaciones.get(id);
        // Una relación nueva sí lleva su índice en el script de cambios.
        if (!vieja || vieja.pares.some((x) => !p.campos.includes(x.origen))) continue;
        poner('relacion-sin-indice', id, {
          mensaje: tr('{tabla} no tiene índice por {campos}.', {
            tabla: t.nombre,
            campos: nombres(p.campos),
          }),
          relacion: id,
          arreglo: {
            etiqueta: tr('Agregar el índice'),
            aplicar: (x) =>
              cambiarTablas(x, t.id, (t) => {
                const suyos = t.campos.filter((y) => p.campos.includes(y.id)).map((y) => y.nombre);
                const nombre = nombreLibre(
                  ['ix', t.nombre, ...suyos].join('_').slice(0, 60),
                  nombresDeIndices(x, t),
                );
                const nuevo = { id: crearId(), nombre, campos: p.campos, unico: false };
                return { ...t, indices: [...t.indices, nuevo] };
              }),
          },
        });
      }
    }

    for (const x of t.campos) {
      // Se cambian en la tabla o en el tipo de donde vienen.
      if (esHeredado(x) || x.postgres?.propio) continue;
      const lugar = `${t.nombre}.${rutaCampo(t.campos, x)}`;
      const cambiar = (tipo: string, parametros: string): Problema['arreglo'] => ({
        etiqueta: tr('Cambiar a {tipo}', { tipo }),
        aplicar: (c) => cambiarCampo(c, t.id, x.id, { tipo, parametros }),
      });
      const exacto = EXACTO[motor];
      const pareceDinero =
        APROXIMADOS.test(x.tipo) && palabrasDe(x.nombre).some((p) => DINERO.has(p));
      if (exacto && pareceDinero) {
        poner('dinero-aproximado', x.id, {
          mensaje: tr('{lugar} es {tipo}.', { lugar, tipo: x.tipo }),
          tabla: t.id,
          campo: x.id,
          arreglo: cambiar(exacto, motor === 'mongodb' ? '' : '12,2'),
        });
      }
      if (motor === 'postgresql' && x.tipo === 'timestamp') {
        poner('fecha-sin-zona', x.id, {
          mensaje: tr('{lugar} es {tipo}.', { lugar, tipo: x.tipo }),
          tabla: t.id,
          campo: x.id,
          arreglo: cambiar('timestamptz', x.parametros),
        });
      }
    }

    // En MongoDB lo normal es que una colección lleve adentro lo que necesita.
    if (motor !== 'mongodb' && unidas.size && !unidas.has(t.id)) {
      poner('tabla-suelta', t.id, {
        mensaje: tr('{tabla} no se relaciona con ninguna otra.', { tabla: t.nombre }),
        tabla: t.id,
      });
    }
  }
  const orden = (x: Consejo) => REGLAS.indexOf(x.regla);
  return lista.sort((a, b) => orden(a) - orden(b));
}
