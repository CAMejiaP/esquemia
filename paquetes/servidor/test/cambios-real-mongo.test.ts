import {
  antepasados,
  type ContenidoDiagrama,
  comparar,
  diagramaVacio,
  documentoEjemplo,
  type FotoBase,
  generarCambios,
  type Tabla,
} from '@esquemia/nucleo';
import { describe, expect, test } from 'vitest';
import { type Cambio, cadena } from '../../nucleo/test/casos-cambios.ts';
import { CAMBIOS_MONGO } from '../../nucleo/test/casos-cambios-mongo.ts';
import { VALIDOS } from '../../nucleo/test/casos-mongo.ts';
import { cambiosDeVistasMongo } from '../../nucleo/test/casos-objetos.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import {
  type BaseDePaso,
  crearDiagrama,
  enBaseDePaso,
  leerFoto,
  sinCrearBase,
} from './bases-reales.ts';
import { activar, direccionesDe, probarPropuestas, resumir } from './probar-base-real.ts';

/** Todo lo que guardan los documentos en un campo, también dentro de listas. */
function valoresDe(documentos: Record<string, unknown>[], t: Tabla, id: string): string[] {
  const campo = t.campos.find((c) => c.id === id);
  if (!campo) return [];
  let valores: unknown[] = documentos;
  for (const { nombre } of [...antepasados(t.campos, campo), campo]) {
    valores = valores
      .flat(5)
      .flatMap((x) =>
        typeof x === 'object' && x && nombre in x ? [x[nombre as keyof typeof x]] : [],
      );
  }
  // Un objeto puede cambiar por dentro: de él solo importa que siga.
  return valores.map((x) => (campo.tipo === 'object' ? 'objeto' : JSON.stringify(x))).sort();
}

/** Las consultas que acompañan al script también tienen que funcionar. */
const consultasDe = (motor: ReturnType<typeof generarCambios>) =>
  motor.advertencias.flatMap((a) => a.consulta ?? []).join('\n');

async function comprobar(
  base: BaseDePaso,
  antes: ContenidoDiagrama,
  despues: ContenidoDiagrama,
  foto: FotoBase,
) {
  const documentos = new Map<string, Record<string, unknown>[]>();
  for (const t of antes.tablas) documentos.set(t.id, await base.consultar(t.nombre));
  const cambios = generarCambios('mongodb', foto, despues);
  const { script } = cambios;
  const correr = (x: string) =>
    base.ejecutar(x).catch((e) => {
      throw new Error(`${e.message}\n${script}`);
    });
  await correr(consultasDe(cambios));
  await correr(script);

  const nueva = await leerFoto('mongodb', base, despues, { ...foto, contenido: despues });
  const [, borrar] = script.split('// Esto borra datos y no se puede deshacer:\n');
  const falta = resumir(comparar('mongodb', nueva, despues)).filter((x) => !/^- |^.+ - \w/.test(x));
  // Un índice que hace caducar documentos espera a que la persona lo active.
  if (!borrar?.includes('expireAfterSeconds')) expect(falta, script).toEqual([]);

  for (const t of nueva.contenido.tablas) {
    const [suya, suyos] = [antes.tablas.find((x) => x.id === t.id), documentos.get(t.id)];
    if (!suya || !suyos) continue;
    const ahora = await base.consultar(t.nombre);
    expect(ahora.length, script).toBe(suyos.length);
    for (const c of suya.campos) {
      if (!t.campos.some((x) => x.id === c.id)) continue;
      expect(valoresDe(ahora, t, c.id), `${c.nombre}\n${script}`).toEqual(
        valoresDe(suyos, suya, c.id),
      );
    }
  }
  await correr(activar(script, '//'));
  const final = await leerFoto('mongodb', base, despues, nueva);
  expect(resumir(comparar('mongodb', final, despues)), script).toEqual([]);
  expect(generarCambios('mongodb', final, despues).script).toBe('');
}

async function llenar(base: BaseDePaso, c: ContenidoDiagrama) {
  for (const t of c.tablas) {
    const insertar = `db.getCollection(${JSON.stringify(t.nombre)}).insertOne(${documentoEjemplo(t)});`;
    // Algunas reglas piden un valor que el ejemplo no adivina.
    await base.ejecutar(insertar).catch(() => {});
  }
}

const casos: Record<string, Cambio> = {
  ...CAMBIOS_MONGO,
  ...cambiosDeVistasMongo(),
  ...cadena({ ...VALIDOS, ...Object.fromEntries(plantillasDe('mongodb')) }),
};

describe.each(direccionesDe('MONGO_URLS'))('cambiar una base de mongodb: %s', (direccion) => {
  test.each(Object.entries(casos))('%s', async (_, [a, b]) => {
    const [antes, despues] = [sinCrearBase(a), sinCrearBase(b)];
    await enBaseDePaso('mongodb', direccion, async (base) => {
      if (antes.tablas.length) await crearDiagrama('mongodb', base, antes);
      await llenar(base, antes);
      const primera = await leerFoto('mongodb', base, antes);
      await comprobar(base, antes, despues, await leerFoto('mongodb', base, despues, primera));
    });
  });

  const AJENAS: Record<
    string,
    [script: string, cambiar: (c: ContenidoDiagrama) => ContenidoDiagrama, avisos: RegExp[]]
  > = {
    'sin validador, con otro tipo de _id': [
      `db.getCollection('a').insertOne({ _id: 'uno', x: 1 });
       db.getCollection('a').createIndex({ x: 1 }, { name: 'raro' });`,
      cambiarCampos({ x: 'y' }),
      [/pasa a llamarse y/],
    ],
    'reglas que Esquemia no guarda': [
      `db.createCollection('a', { validator: { $expr: { $gt: ['$x', 0] }, $jsonSchema: { bsonType: 'object', properties: { x: { bsonType: 'int' } } } } });
       db.getCollection('a').createIndex({ x: 1 }, { name: 'parcial', partialFilterExpression: { x: { $gt: 1 } } });
       db.getCollection('a').createIndex({ '$**': 1 }, { name: 'todo' });
       db.getCollection('a').insertOne({ x: 5, y: 6 });`,
      cambiarCampos({ x: 'z' }),
      [/queda sin \$expr/, /vuelve sin partialFilterExpression/, /no dibuja \(todo\)/],
    ],
  };
  test.each(Object.entries(AJENAS))('ajena: %s', async (_, [script, cambiar, avisos]) => {
    await enBaseDePaso('mongodb', direccion, async (base) => {
      await base.ejecutar(script);
      const foto = await leerFoto('mongodb', base, diagramaVacio('mongodb'));
      const despues = cambiar(foto.contenido);
      const { advertencias } = generarCambios('mongodb', foto, despues);
      for (const a of avisos) {
        expect(advertencias.map((x) => x.mensaje)).toContainEqual(expect.stringMatching(a));
      }
      await comprobar(base, foto.contenido, despues, foto);
    });
  });
});

function cambiarCampos(nombres: Record<string, string>) {
  return (c: ContenidoDiagrama): ContenidoDiagrama => ({
    ...c,
    tablas: c.tablas.map((t) => ({
      ...t,
      campos: t.campos.map((x) => ({ ...x, nombre: nombres[x.nombre] ?? x.nombre })),
    })),
  });
}

probarPropuestas('mongodb', direccionesDe('MONGO_URLS'), CAMBIOS_MONGO);
