import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import {
  type ContenidoDiagrama,
  crearObjeto,
  generarScript,
  type Objeto,
  partirScript,
} from '@esquemia/nucleo';
import { type LecturaCodigo, type MotorRevisado, revisarLectura } from '@esquemia/nucleo/revisar';
import { beforeAll, describe, expect, test } from 'vitest';
import { casosDeError } from '../../nucleo/test/casos-errores.ts';
import { casosDeFallo } from '../../nucleo/test/casos-fallos.ts';
import { LARGOS } from '../../nucleo/test/casos-largos.ts';
import { conEsqueletos, escritosAMano, tienda } from '../../nucleo/test/casos-objetos.ts';
import { VALIDOS as DE_ORACLE } from '../../nucleo/test/casos-oracle.ts';
import { VALIDOS as DE_SQLSERVER } from '../../nucleo/test/casos-sqlserver.ts';
import { CARPETA, conCaso, elCaso, type Grabado } from '../../nucleo/test/grabar-errores.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { abrirOracle } from '../src/revisar/analizar-oracle.ts';
import { abrirSqlserver } from '../src/revisar/analizar-sqlserver.ts';

/** Los mismos analizadores que corren en el navegador, abiertos desde aquí. */
const ABRIR: Record<MotorRevisado, () => Promise<(sql: string) => LecturaCodigo>> = {
  oracle: async () => abrirOracle(),
  sqlserver: () => {
    // Es la versión del navegador: fuera de uno, hay que darle una dirección.
    (globalThis as { location?: unknown }).location ??= { href: 'file:///' };
    const paquete = createRequire(import.meta.url).resolve('mssql-parser/package.json');
    return abrirSqlserver(`${dirname(paquete)}/assets/wasm`);
  },
};
const VALIDOS: Record<MotorRevisado, Record<string, ContenidoDiagrama>> = {
  oracle: DE_ORACLE,
  sqlserver: DE_SQLSERVER,
};

/**
 * Lo que solo pasa al ejecutar, o nombra algo que no está en el diagrama. Y los dos primeros de SQL
 * Server, que sí se encuentran pero se dicen con otras palabras.
 */
const DISTINTOS: Record<MotorRevisado, string[]> = {
  sqlserver: [
    'P sin set',
    'P comentario //',
    'P exec',
    'P texto en numero',
    'P call no hay',
    'P commit',
    'F dos filas',
    'F texto',
  ],
  oracle: ['P texto en numero', 'P call no hay', 'F texto'],
};

for (const motor of ['sqlserver', 'oracle'] as const) {
  describe(`revisar sin ejecutar: ${motor}`, () => {
    let leer: (sql: string) => LecturaCodigo;
    beforeAll(async () => {
      leer = await ABRIR[motor]();
    }, 60_000);
    const errores = (c: ContenidoDiagrama, o: Objeto) =>
      revisarLectura(motor, c, o, leer(o.sql)).errores;

    test('no se queja del código que funciona', () => {
      const diagramas = [
        conEsqueletos(motor),
        escritosAMano(motor),
        tienda(motor),
        ...plantillasDe(motor).map(([, c]) => c),
        ...LARGOS[motor].map(([clase, sql]) => conCaso(motor, clase, sql)),
      ];
      for (const c of diagramas) {
        for (const o of c.objetos ?? []) {
          if (!o.armado) expect.soft(errores(c, o), o.sql).toEqual([]);
        }
      }
    }, 60_000);

    test('entiende el script entero', () => {
      const casos = { ...VALIDOS[motor], ...Object.fromEntries(plantillasDe(motor)) };
      for (const [nombre, c] of Object.entries(casos)) {
        for (const { sql } of partirScript(motor, generarScript(motor, c))) {
          expect.soft(leer(sql).errores, `${nombre}\n${sql}`).toEqual([]);
        }
      }
    }, 60_000);

    test('encuentra lo mismo que el motor, y lo explica igual', () => {
      const [archivo = ''] = readdirSync(CARPETA).filter((x) => x.startsWith(motor));
      const casos = new Map(casosDeError(motor).map((caso) => [caso[0], caso]));
      const distintos: string[] = [];
      for (const linea of readFileSync(new URL(archivo, CARPETA), 'utf8').trim().split('\n')) {
        const { nombre, que }: Grabado = JSON.parse(linea);
        const [, clase, sql] = casos.get(nombre) ?? [];
        if (!clase || !sql) continue;
        const c = conCaso(motor, clase, sql);
        const dichos = errores(c, elCaso(c)).map((x) => x.que);
        if (!dichos.includes(que ?? '')) distintos.push(nombre);
      }
      expect(distintos.sort()).toEqual(DISTINTOS[motor].sort());
    }, 60_000);

    test('el arreglo que ofrece lo arregla', () => {
      let arreglados = 0;
      for (const caso of casosDeFallo(motor)) {
        if (!caso.seArregla) continue;
        let c = crearObjeto(
          tienda(motor),
          { clase: caso.clase, nombre: 'caso', sql: caso.sql, x: 0, y: 0 },
          'x',
        );
        const [x] = errores(c, elCaso(c));
        if (!x?.arreglo) continue;
        c = x.arreglo.aplicar(c);
        expect.soft(errores(c, elCaso(c)), caso.nombre).toEqual([]);
        arreglados++;
      }
      expect(arreglados).toBeGreaterThan(3);
    }, 60_000);
  });
}
