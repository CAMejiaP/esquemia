import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  type ContenidoDiagrama,
  crearObjeto,
  explicarFallo,
  type MotorSql,
  type Objeto,
} from '../src/index.ts';
import { casosDeError } from './casos-errores.ts';
import { LARGOS } from './casos-largos.ts';
import { conEsqueletos, escritosAMano, tienda } from './casos-objetos.ts';
import { CARPETA, conCaso, elCaso, type Grabado } from './grabar-errores.ts';

/** Cómo dice cada motor que no entendió una palabra. */
const SEÑALAR: Record<MotorSql, (palabra: string, linea: number, resto: string) => string> = {
  mysql: (_, linea, resto) =>
    `You have an error in your SQL syntax; check the manual that corresponds to your MySQL server version for the right syntax to use near '${resto.slice(0, 80)}' at line ${linea}`,
  mariadb: (...x) => SEÑALAR.mysql(...x),
  postgresql: (palabra) => `syntax error at or near "${palabra}"`,
  sqlite: (palabra) => `near "${palabra}": syntax error`,
  sqlserver: (palabra) => `Incorrect syntax near '${palabra}'.`,
  oracle: (palabra) =>
    `PLS-00103: Encountered the symbol "${palabra}" when expecting one of the following:`,
};
/** Lo que se dice cuando no se sabe qué está mal. */
const SIN_SABER = /no entendió|termina antes/;

const MOTORES_SQL = Object.keys(SEÑALAR) as MotorSql[];

/** Código que funciona en su motor. */
function buenos(motor: MotorSql): [ContenidoDiagrama, Objeto][] {
  const escritos = [conEsqueletos(motor), escritosAMano(motor)].flatMap((c) =>
    (c.objetos ?? []).filter((o) => !o.armado).map((o): [ContenidoDiagrama, Objeto] => [c, o]),
  );
  const largos = LARGOS[motor].map(([clase, sql]): [ContenidoDiagrama, Objeto] => {
    const c = crearObjeto(tienda(motor), { clase, nombre: 'caso', sql, x: 0, y: 0 }, 'x');
    return [c, elCaso(c)];
  });
  return [...escritos, ...largos];
}

describe('lo que contestó cada motor', () => {
  for (const archivo of readdirSync(CARPETA)) {
    const motor = archivo.split('-')[0] as MotorSql;
    const casos = new Map(casosDeError(motor).map((caso) => [caso[0], caso]));
    const grabados = readFileSync(new URL(archivo, CARPETA), 'utf8')
      .trim()
      .split('\n')
      .map((linea): Grabado => JSON.parse(linea));

    test(`${archivo}: se explica igual que al grabarlo`, () => {
      for (const { nombre, fallo, que, linea, arreglo } of grabados) {
        const [, clase, sql] = casos.get(nombre) ?? [];
        expect.soft(sql, nombre).toBeDefined();
        if (!clase || !sql) continue;
        const c = conCaso(motor, clase, sql);
        const x = explicarFallo(motor, c, elCaso(c), fallo);
        expect
          .soft({ nombre, que: x?.que ?? null, linea: x?.linea, arreglo: x?.arreglo?.etiqueta })
          .toEqual({ nombre, que, linea, arreglo });
        if (x?.arreglo) expect.soft(elCaso(x.arreglo.aplicar(c)).sql, nombre).not.toBe(sql);
      }
    });

    test(`${archivo}: no queda ninguno sin explicar`, () => {
      const mudos = grabados.filter((x) => !x.que || SIN_SABER.test(x.que));
      expect(mudos.map((x) => `${x.nombre}: ${x.fallo.mensaje}`)).toEqual([]);
    });
  }
});

describe.each(MOTORES_SQL)('%s', (motor) => {
  test('donde el código está bien, no se inventa un motivo', () => {
    for (const [c, o] of buenos(motor)) {
      for (const pieza of o.sql.matchAll(/[\p{L}_@]+|[;,)=]/gu)) {
        const linea = o.sql.slice(0, pieza.index).split('\n').length;
        const mensaje = SEÑALAR[motor](pieza[0], linea, o.sql.slice(pieza.index));
        const x = explicarFallo(motor, c, o, { fase: 'objeto', mensaje, linea });
        if (!x || SIN_SABER.test(x.que)) continue;
        expect.soft(`${x.que} · ${x.como}`, `${linea} «${pieza[0]}» en ${o.sql}`).toBe('');
      }
    }
  });

  test('un texto a medias no rompe nada', () => {
    for (const [c, o] of buenos(motor)) {
      for (let n = 0; n < o.sql.length; n += 7) {
        const sql = o.sql.slice(0, n);
        const linea = sql.split('\n').length;
        for (const mensaje of [
          SEÑALAR[motor](sql.slice(-1), linea, ''),
          'syntax error at end of input',
          'unexpected end of function definition at end of input',
          'incomplete input',
          'PLS-00103: Encountered the symbol "end-of-file" when expecting one of the following:',
          'ORA-00936: missing expression',
        ]) {
          for (const suya of [linea, undefined, 999]) {
            const fallo = { fase: 'objeto' as const, mensaje, ...(suya && { linea: suya }) };
            const x = explicarFallo(motor, c, { ...o, sql }, fallo);
            x?.arreglo?.aplicar(c);
          }
        }
      }
    }
  });
});

test('explicar un error no se hace esperar en un script larguísimo', () => {
  const sql = `CREATE VIEW v AS SELECT id nombre FROM cliente ${'SELECT 1;\n'.repeat(6000)}`;
  const c = crearObjeto(
    tienda('postgresql'),
    { clase: 'vista', nombre: 'caso', sql, x: 0, y: 0 },
    'x',
  );
  const fallo = { fase: 'objeto', mensaje: 'syntax error at or near "x"', linea: 20 } as const;
  const antes = performance.now();
  explicarFallo('postgresql', c, elCaso(c), fallo);
  // Contar las líneas desde el principio para cada palabra tardaba más de tres.
  expect(performance.now() - antes).toBeLessThan(1000);
});
