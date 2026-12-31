import {
  type ContenidoDiagrama,
  correr,
  ensayar,
  fotoDePropuesta,
  llamadaInicial,
  type Objeto,
  type Prueba,
  planear,
} from '@esquemia/nucleo';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { cambiosDe } from '../../nucleo/test/casos-cambios.ts';
import { conEsqueletos, escritosAMano, tienda } from '../../nucleo/test/casos-objetos.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import {
  probarCompletos,
  probarCompletosMalos,
  probarCompletosQueFallanAlUsar,
} from '../../nucleo/test/probar-completo.ts';
import { probarFallos, probarLargos } from '../../nucleo/test/probar-fallos.ts';
import fuentes from '../aparte/fuentes.json' with { type: 'json' };
import { conMariadb, OPCIONES } from '../aparte/mariadb.js';
import { conMysql } from '../aparte/mysql.js';
import web from '../package.json' with { type: 'json' };
import { sesionMysql } from '../src/probar/mysql.ts';
import type { BaseAqui } from '../src/probar/trabajar.ts';

/** El mismo motor que corre en el navegador, abierto desde aquí. */
const ABRIR = {
  mysql: async () => {
    const { MySQL } = await import('mysql-wasm');
    const db = await MySQL.create();
    return sesionMysql('mysql', await conMysql(db), () => db.close());
  },
  mariadb: async () => {
    const { createConnection } = await import('@adrianfalleiro/mariadb-wasm/mysql2/promise');
    const db = await createConnection(OPCIONES);
    return sesionMysql('mariadb', await conMariadb(db), () => db.end());
  },
};

for (const motor of ['mysql', 'mariadb'] as const) {
  describe(`${motor}, como en el navegador`, () => {
    let base: BaseAqui;
    beforeAll(async () => {
      base = await ABRIR[motor]();
    }, 60_000);
    afterAll(async () => {
      await base.cerrar();
    });
    /** Abrir otra tarda: se borra y se vuelve a crear. */
    const vacia = async () => {
      await base.ejecutar('DROP DATABASE IF EXISTS esquemia');
      await base.ejecutar('CREATE DATABASE esquemia CHARACTER SET utf8mb4');
      await base.ejecutar('USE esquemia');
      base.mensajes();
      return base;
    };
    const probar = async (c: ContenidoDiagrama, o: Objeto, prueba?: Prueba) =>
      correr(planear(motor, c, o, prueba), await vacia());
    const mesa = async () => {
      await vacia();
      return { ejecutar: (sql: unknown) => base.ejecutar(sql as string), leer: () => base.leer() };
    };

    test('todo lo que sale de Esquemia se prueba sin tocar nada', async () => {
      const casos = [
        conEsqueletos(motor),
        escritosAMano(motor),
        ...plantillasDe(motor).map(([, c]) => c),
      ];
      for (const c of casos) {
        for (const o of c.objetos ?? []) {
          const r = await probar(c, o);
          expect(r, `${o.nombre}\n${llamadaInicial(motor, c, o)}`).not.toHaveProperty('fallo');
          expect(r.avisos, o.nombre).toEqual([]);
        }
      }
    }, 120_000);

    test('no avisa de nada en el código que funciona', async () => {
      await probarLargos(motor, probar);
    }, 120_000);

    test('explica cada error, y el arreglo que ofrece lo arregla', async () => {
      await probarFallos(motor, probar);
    }, 120_000);

    test.for(Object.entries(cambiosDe(motor)))('ensayar: %s', async ([, [antes, despues]]) => {
      const foto = fotoDePropuesta({ motor, nombre: 'x' }, null, antes);
      const r = await ensayar({ motor, foto, despues }, await mesa());
      // Con filas inventadas, un cambio que dice que puede fallar a veces falla.
      if (r.fallo?.paso === 'cambiar' && r.advertencias.length) return;
      expect(r.fallo, r.deshacer).toBeUndefined();
      expect(r.sinVolver, r.deshacer).toEqual([]);
    });

    test('ensayar con vistas, funciones y triggers', async () => {
      const antes = tienda(motor);
      const foto = fotoDePropuesta({ motor, nombre: 'x' }, null, { ...antes, objetos: [] });
      const r = await ensayar({ motor, foto, despues: antes }, await mesa());
      expect(r).toMatchObject({ distintas: [], sinVolver: [] });
      expect(r.fallo, r.deshacer).toBeUndefined();
    });

    test('el script que crea todo', async () => {
      const completo = async (despues: ContenidoDiagrama) =>
        ensayar({ motor, despues }, await mesa());
      await probarCompletos(motor, completo);
      await probarCompletosMalos(motor, completo);
      await probarCompletosQueFallanAlUsar(motor, completo);
    }, 120_000);
  });
}

test('el código que se publica es el de la versión que se reparte', () => {
  for (const [paquete, { version }] of [
    ['mysql-wasm', fuentes.mysql],
    ['@adrianfalleiro/mariadb-wasm', fuentes.mariadb],
  ] as const) {
    expect(web.devDependencies[paquete]).toBe(version);
    expect(fuentes.etiqueta).toContain(`${paquete.split('/').at(-1)}-${version}`);
  }
});
