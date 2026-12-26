import {
  type ContenidoDiagrama,
  crearObjeto,
  explicarFallo,
  type Objeto,
  planDe,
  planDePrueba,
} from '@esquemia/nucleo';
import { MongoClient } from 'mongodb';
import { describe, expect, test } from 'vitest';
import { tienda, vistasMongo } from '../../nucleo/test/casos-objetos.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { Laboratorio } from '../src/pruebas/laboratorio.ts';
import {
  abrirLaboratorio,
  destinoDe,
  direccionesDe,
  nadie,
  objetoDe,
} from './probar-laboratorio.ts';

const conVista = (c: ContenidoDiagrama, sql: string, documentos?: string) => {
  const coleccion = c.tablas[0]?.id ?? '';
  const datos = documentos === undefined ? [] : [{ tabla: coleccion, filas: [], documentos }];
  const prueba: Partial<Objeto> = { prueba: { datos, llamada: '' } };
  return crearObjeto(c, { clase: 'vista', nombre: 'v', sql, coleccion, x: 0, y: 0, ...prueba });
};

for (const direccion of direccionesDe('mongodb')) {
  describe(`MongoDB en ${new URL(direccion).port}`, { timeout: 120_000 }, () => {
    test('las vistas se prueban, y los documentos inventados cumplen las reglas', async () => {
      const { probar, vacio } = abrirLaboratorio('mongodb', direccion);
      const casos: [string, ContenidoDiagrama][] = [['vistas', vistasMongo()]];
      for (const [nombre, c] of plantillasDe('mongodb')) {
        const pasos = c.tablas
          .slice(1)
          .map((t) => `{ $unionWith: { coll: ${JSON.stringify(t.nombre)} } }`);
        if (c.tablas.length) casos.push([nombre, conVista(c, `[${pasos.join(', ')}]`)]);
      }
      for (const [nombre, c] of casos) {
        for (const o of c.objetos ?? []) {
          const r = await probar(c, o);
          expect(r, `${nombre} ${o.nombre}`).not.toHaveProperty('fallo');
          expect(r.avisos, `${nombre} ${o.nombre}`).toEqual([]);
          if (nombre !== 'vistas') expect(r.tablas[0]?.total, nombre).toBe(c.tablas.length * 3);
        }
      }
      await vacio();
    });

    test('explica cada error, y el arreglo que ofrece lo arregla', async () => {
      const { probar, vacio } = abrirLaboratorio('mongodb', direccion);
      const casos: [string, RegExp, number?, string?][] = [
        ['[\n  { $mach: { saldo: 1 } }\n]', /\$mach no es un paso/, 2, 'Cambiar por $match'],
        [
          '[{ $match: {\n  saldo: { $gtt: 1 }\n} }]',
          /\$gtt no es un paso ni un operador/,
          2,
          'Cambiar por $gt',
        ],
        [
          '[{ $group: { _id: null, t: { $summ: "$saldo" } } }]',
          /\$summ no es/,
          1,
          'Cambiar por $sum',
        ],
        ['[{ $project: { t: { $toUper: "a" } } }]', /\$toUper no es/, 1, 'Cambiar por $toUpper'],
        ['[{ $group: { saldo: { $sum: 1 } } }]', /le falta el _id/],
        ['[{ $group: { _id: null, saldo: 1 } }]', /necesita una operación/],
        ['[{ $set: { n: { $divide: [1, 0] } } }]', /Se dividió entre cero/],
      ];
      for (const [sql, que, linea, etiqueta] of casos) {
        const c = conVista(tienda('mongodb'), sql);
        const { fallo } = await probar(c, objetoDe(c, 'v'));
        expect.soft(fallo, sql).toBeDefined();
        const dicho = fallo && explicarFallo('mongodb', c, objetoDe(c, 'v'), fallo);
        expect.soft(dicho?.que ?? '', `${sql} ${fallo?.mensaje}`).toMatch(que);
        if (linea) expect.soft(dicho?.linea).toBe(linea);
        expect.soft(dicho?.arreglo?.etiqueta).toBe(etiqueta);
        const listo = dicho?.arreglo?.aplicar(c);
        if (listo) {
          expect.soft((await probar(listo, objetoDe(listo, 'v'))).fallo, sql).toBeUndefined();
        }
      }
      await vacio();
    });

    test('usa los documentos de la persona, y dice cuáles no entraron', async () => {
      const { probar, vacio } = abrirLaboratorio('mongodb', direccion);
      const id = '65b9f1a2c3d4e5f6a7b8c9d0';
      const c = conVista(
        tienda('mongodb'),
        '[{ $set: { patron: /^a\\/b/i, dentro: { cuando: ISODate("2026-01-02") } } }]',
        `[{ _id: ObjectId("${id}"), saldo: 7 }, { saldo: 'x' }]`,
      );
      const r = await probar(c, objetoDe(c, 'v'));
      expect(r.tablas).toEqual([
        {
          columnas: ['_id', 'saldo', 'patron', 'dentro'],
          filas: [[id, '7', '/^a\\/b/i', '{"cuando":"2026-01-02 00:00:00"}']],
          total: 1,
        },
      ]);
      expect(r.avisos).toEqual([
        expect.stringMatching(/^El documento 2 de cliente no se puso: Document failed validation/),
      ]);
      const mal = conVista(tienda('mongodb'), '[]', '{ saldo: 7 }');
      expect((await probar(mal, objetoDe(mal, 'v'))).avisos).toEqual([
        'No se pusieron los documentos de cliente: Van en una lista, entre corchetes',
      ]);
      await vacio();
    });

    test('corta un ciclo sin fin, y no sale de su base', async () => {
      const { laboratorio, probar, vacio } = abrirLaboratorio('mongodb', direccion, 2);
      const lenta = conVista(
        tienda('mongodb'),
        '[{ $set: { x: { $function: { body: "function() { while (true) {} }", args: [], lang: "js" } } } }]',
      );
      await expect(probar(lenta, objetoDe(lenta, 'v'))).rejects.toThrow(/Se cortó/);
      const muchas = conVista(
        tienda('mongodb'),
        '[{ $set: { n: { $range: [0, 30000] } } }, { $unwind: "$n" }]',
      );
      await expect(probar(muchas, objetoDe(muchas, 'v'))).rejects.toThrow(/demasiados datos/);
      const mala = conVista(tienda('mongodb'), '[{ $noExiste: 1 }]');
      expect((await probar(mala, objetoDe(mala, 'v'))).fallo).toMatchObject({ fase: 'objeto' });
      // Ni con un plan escrito a mano se escribe en otro lado.
      const c = conVista(tienda('mongodb'), '[]');
      const plan = planDe('mongodb', c, objetoDe(c, 'v'));
      if (plan.motor !== 'mongodb') throw new Error();
      for (const paso of [{ $out: { db: 'otra', coll: 'x' } }, { $currentOp: {} }]) {
        const r = await laboratorio.probar(
          { ...plan, vistas: plan.vistas.map((v) => ({ ...v, pasos: [paso] })) },
          nadie(),
        );
        expect(r.fallo, JSON.stringify(paso)).toBeDefined();
      }
      await vacio();
    });

    test('no se prueba donde hay una base ajena', async () => {
      const c = conVista(tienda('mongodb'), '[]');
      const estricto = new Laboratorio({ mongodb: destinoDe('mongodb', direccion) });
      const cliente = await new MongoClient(direccion).connect();
      await cliente.db('ajena_de_paso').createCollection('x');
      try {
        await expect(
          estricto.probar(planDe('mongodb', c, objetoDe(c, 'v')), nadie()),
        ).rejects.toThrow(/una base que Esquemia no creó/);
      } finally {
        await cliente.db('ajena_de_paso').dropDatabase();
        await cliente.close();
      }
    });
  });
}

test('el plan llega entero al servidor', () => {
  for (const c of [vistasMongo()]) {
    for (const o of c.objetos ?? []) {
      const plan = planDe('mongodb', c, o);
      expect(planDePrueba.parse(JSON.parse(JSON.stringify(plan)))).toEqual(plan);
    }
  }
});
