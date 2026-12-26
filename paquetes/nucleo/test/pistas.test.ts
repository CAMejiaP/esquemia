import { describe, expect, test } from 'vitest';
import {
  type ClaseObjeto,
  crearObjeto,
  explicarFallo,
  leerFirma,
  leerTablasDeVista,
  leerTrigger,
  MOTORES,
  type MotorSql,
  type Objeto,
  pistasDe,
  sugerir,
} from '../src/index.ts';
import { LARGOS } from './casos-largos.ts';
import { conEsqueletos, escritosAMano, tienda } from './casos-objetos.ts';

const SQL = MOTORES.map((m) => m.id).filter((m) => m !== 'mongodb');

function de(motor: MotorSql, clase: ClaseObjeto, sql: string) {
  const c = crearObjeto(tienda(motor), { clase, nombre: 'caso', sql, x: 0, y: 0 }, 'x');
  const o = c.objetos?.find((x) => x.id === 'x') as Objeto;
  return { c, o, pistas: pistasDe(motor, c, o) };
}

describe.each(SQL)('%s', (motor) => {
  test('no se queja de lo que funciona', () => {
    for (const c of [conEsqueletos(motor), escritosAMano(motor)]) {
      for (const o of c.objetos ?? []) {
        expect(pistasDe(motor, c, o), o.sql).toEqual([]);
      }
    }
  });

  test('dice qué alias no es de la consulta, y ofrece el que sí', () => {
    const { c, pistas } = de(motor, 'vista', 'CREATE VIEW caso AS\nSELECT k.saldo FROM cliente c');
    expect(pistas).toMatchObject([{ linea: 2, arreglo: { etiqueta: 'Cambiar por c' } }]);
    expect(pistas[0]?.arreglo?.aplicar(c).objetos?.at(-1)?.sql).toContain('SELECT c.saldo');
  });

  test('deja quietos los esquemas, las secuencias y las tablas de afuera', () => {
    for (const consulta of [
      'SELECT c.saldo FROM dbo.cliente c',
      'SELECT cliente.saldo FROM cliente',
      'SELECT c.saldo FROM cliente c WHERE EXISTS (SELECT 1 FROM pedido p WHERE p.cliente_id = c.id)',
      'SELECT x.uno FROM (SELECT c.saldo AS uno FROM cliente c) x',
      'WITH x AS (SELECT id AS uno FROM cliente) SELECT x.uno FROM x',
    ]) {
      expect(de(motor, 'vista', `CREATE VIEW caso AS ${consulta}`).pistas, consulta).toEqual([]);
    }
  });
});

test('un arreglo viejo no toca un código que ya cambió', () => {
  const { c, pistas } = de('postgresql', 'vista', 'CREATE VIEW caso AS SELECT k.id FROM cliente c');
  const otro = {
    ...c,
    objetos: c.objetos?.map((x) => ({ ...x, sql: 'CREATE VIEW caso AS SELECT 1' })),
  } as typeof c;
  expect(pistas[0]?.arreglo?.aplicar(otro).objetos?.at(-1)?.sql).toBe(
    'CREATE VIEW caso AS SELECT 1',
  );
});

test('de lo que no conoce no inventa nada', () => {
  const { c, o } = de('mysql', 'vista', 'CREATE VIEW caso AS SELECT 1');
  const fallo = { fase: 'objeto' as const, mensaje: 'Out of sort memory' };
  expect(explicarFallo('mysql', c, o, fallo)).toBeNull();
  expect(explicarFallo('mongodb', c, o, fallo)).toBeNull();
});

describe.each(SQL)('%s, mientras se escribe', (motor) => {
  test('nada falla con el código a medias, y contesta a tiempo', () => {
    for (const [clase, sql] of LARGOS[motor]) {
      let c = crearObjeto(tienda(motor), { clase, nombre: 'caso', sql, x: 0, y: 0 }, 'x');
      const empieza = performance.now();
      let veces = 0;
      for (let i = 0; i < sql.length; i += 7) {
        const o = { ...(c.objetos?.at(-1) as Objeto), sql: sql.slice(0, i) };
        c = { ...c, objetos: [o] };
        sugerir(motor, c, o, i);
        pistasDe(motor, c, o);
        leerFirma(motor, o.sql, clase);
        leerTrigger(motor, o.sql);
        leerTablasDeVista(motor, c, o.sql);
        veces++;
      }
      expect((performance.now() - empieza) / veces).toBeLessThan(40);
    }
  });
});
