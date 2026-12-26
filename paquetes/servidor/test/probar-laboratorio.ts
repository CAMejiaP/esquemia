import {
  type ContenidoDiagrama,
  crearObjeto,
  llamadaInicial,
  type MotorSql,
  NOMBRAR,
  type Objeto,
  planDe,
  planear,
} from '@esquemia/nucleo';
import { describe, expect, test, vi } from 'vitest';
import { conEsqueletos, escritosAMano, tienda } from '../../nucleo/test/casos-objetos.ts';
import { grabarErrores } from '../../nucleo/test/grabar-errores.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { probarFallos, probarLargos } from '../../nucleo/test/probar-fallos.ts';
import type { DestinoPrueba, MotorDePrueba } from '../src/pruebas/comun.ts';
import { Laboratorio } from '../src/pruebas/laboratorio.ts';

export const direccionesDe = (motor: MotorDePrueba) =>
  (process.env[`${motor.replace('mongodb', 'mongo').toUpperCase()}_URLS`] ?? '')
    .split(',')
    .filter(Boolean);

export function destinoDe(motor: MotorDePrueba, direccion: string): DestinoPrueba {
  const { hostname, port, username, password, pathname } = new URL(direccion);
  return {
    servidor: hostname,
    puerto: Number(port),
    // En Oracle, la cuenta de las demás pruebas no puede crear otras.
    usuario: motor === 'oracle' ? 'system' : decodeURIComponent(username),
    contrasena: decodeURIComponent(password),
    ...(pathname.length > 1 && { base: pathname.slice(1) }),
  };
}

export const nadie = () => new AbortController().signal;

/** El motor es el de las demás pruebas: tiene otras bases, y las de aquí se borran igual. */
export function abrirLaboratorio(
  motor: MotorDePrueba,
  direccion: string,
  segundos = 10,
  turno = 60,
) {
  const fallos: unknown[] = [];
  const laboratorio = new Laboratorio(
    { [motor]: destinoDe(motor, direccion) },
    {
      compartido: true,
      segundos,
      turno,
      alFallar: (e) => {
        console.error(e);
        fallos.push(e);
      },
    },
  );
  const probar = async (c: ContenidoDiagrama, o: Objeto) =>
    laboratorio.probar(planDe(motor, c, o), nadie());
  /** Que no quede nada, ni se haya fallado al borrarlo. */
  const vacio = async () => {
    await vi.waitFor(() => expect(laboratorio.corriendo).toBe(0), { timeout: 20_000 });
    expect(fallos).toEqual([]);
  };
  return { laboratorio, probar, vacio };
}

export const objetoDe = (c: ContenidoDiagrama, nombre: string) => {
  const o = c.objetos?.find((x) => x.nombre === nombre);
  if (!o) throw new Error(`no hay ${nombre}`);
  return o;
};

type MotorSqlDePrueba = Exclude<MotorDePrueba, 'mongodb'>;

interface Casos {
  /** Un procedimiento que cambia, borra, agrega y dice algo, y lo que se espera que diga. */
  mover: string;
  dice: string[];
  /** Un objeto que falla al crearse y en qué línea. */
  mala: { sql: string; linea: number };
  /** Un procedimiento que falla al ejecutarse. Sin línea si el motor no la da. */
  falla: { sql: string; linea?: number; mensaje: RegExp };
  /** Un trigger que no deja guardar, y en qué línea. */
  trigger: { sql: string; linea?: number };
  ciclo: string;
  /** Lo que la cuenta de una prueba no debe poder hacer. */
  prohibido: string[];
  muchas: string;
}

export function probarLaboratorio(motor: MotorSqlDePrueba, casos: Casos) {
  const con = (clase: Objeto['clase'], nombre: string, sql: string, llamada?: string) =>
    crearObjeto(tienda(motor), {
      clase,
      nombre,
      sql,
      x: 0,
      y: 0,
      ...(llamada && { prueba: { datos: [], llamada } }),
    });
  const direcciones = direccionesDe(motor);
  // Sin contenedor se salta: un archivo sin ninguna prueba cuenta como fallo.
  if (!direcciones.length) test.skip(`${motor}, sin contenedor`, () => {});
  for (const direccion of direcciones) {
    describe(`${motor} en ${new URL(direccion).port}`, { timeout: 300_000 }, () => {
      test('todo lo que sale de Esquemia se prueba sin tocar nada', async () => {
        const { probar, vacio } = abrirLaboratorio(motor, direccion);
        for (const c of [conEsqueletos(motor), escritosAMano(motor)]) {
          for (const o of c.objetos ?? []) {
            const r = await probar(c, o);
            const cual = `${o.nombre}\n${o.sql}\n${llamadaInicial(motor, c, o)}`;
            expect(r, cual).not.toHaveProperty('fallo');
            expect(r.avisos, cual).toEqual([]);
          }
        }
        await vacio();
      });

      test('no avisa de nada en el código que funciona', async () => {
        const { probar, vacio } = abrirLaboratorio(motor, direccion);
        await probarLargos(motor, probar);
        await vacio();
      });

      test('explica cada error, y el arreglo que ofrece lo arregla', async () => {
        const { probar, vacio } = abrirLaboratorio(motor, direccion);
        const dichos = await probarFallos(motor, probar);
        if (process.env.VER_FALLOS) console.log(`${motor}\n  ${dichos}`);
        await grabarErrores(motor, probar);
        await vacio();
      });

      test('las filas inventadas entran en las plantillas', async () => {
        const { laboratorio, vacio } = abrirLaboratorio(motor, direccion);
        for (const [nombre, c] of plantillasDe(motor)) {
          const r = await laboratorio.probar(planearTodo(motor, c), nadie());
          expect(r.fallo, nombre).toBeUndefined();
          expect(r.avisos, nombre).toEqual([]);
        }
        await vacio();
      });

      test('enseña lo que cambió, y dice dónde falló', async () => {
        const { probar, vacio } = abrirLaboratorio(motor, direccion);
        const c = con('procedimiento', 'mover', casos.mover);
        const r = await probar(c, objetoDe(c, 'mover'));
        expect(r.fallo).toBeUndefined();
        expect(r.mensajes).toEqual(casos.dice);
        expect(
          r.cambios.map((x) => [
            x.tabla,
            x.nuevas.length,
            x.borradas.length,
            x.cambiadas.map((y) => [y.antes[1], y.despues[1]]),
          ]),
        ).toEqual([
          ['cliente', 1, 0, [['1', '6']]],
          ['pedido', 0, 1, []],
        ]);

        const mala = con('vista', 'v', casos.mala.sql);
        expect((await probar(mala, objetoDe(mala, 'v'))).fallo).toMatchObject({
          fase: 'objeto',
          linea: casos.mala.linea,
        });
        const { sql, linea, mensaje } = casos.falla;
        const falla = con('procedimiento', 'x', sql);
        const { fallo } = await probar(falla, objetoDe(falla, 'x'));
        expect(fallo).toMatchObject({
          fase: 'llamada',
          mensaje: expect.stringMatching(mensaje),
          ...(linea && { linea, nombre: 'x' }),
        });
        const trigger = con('trigger', 'x', casos.trigger.sql);
        expect((await probar(trigger, objetoDe(trigger, 'x'))).fallo).toMatchObject({
          fase: 'llamada',
          mensaje: expect.stringMatching(/no se puede/),
          ...(casos.trigger.linea && { linea: casos.trigger.linea }),
        });
        await vacio();
      });

      test('corta un ciclo sin fin y una respuesta enorme, y no deja nada', async () => {
        const { probar, vacio } = abrirLaboratorio(motor, direccion, 2);
        const c = con('procedimiento', 'x', casos.ciclo);
        // SQL Server avisa de cada vuelta, y puede llegar antes al tope de datos que al de tiempo.
        await expect(probar(c, objetoDe(c, 'x'))).rejects.toThrow(/un ciclo que nunca termina/);
        const m = con('procedimiento', 'x', casos.mover.replace('mover', 'x'), casos.muchas);
        await expect(probar(m, objetoDe(m, 'x'))).rejects.toThrow(/Devolvió demasiados datos/);
        await vacio();
      });

      test('la tercera a la vez espera su turno, pero no para siempre', async () => {
        const c = con('procedimiento', 'mover', casos.mover);
        const o = objetoDe(c, 'mover');
        const { probar, vacio } = abrirLaboratorio(motor, direccion);
        const todas = await Promise.all([1, 2, 3].map(() => probar(c, o)));
        expect(todas.map((r) => r.fallo)).toEqual([undefined, undefined, undefined]);
        await vacio();

        const lleno = abrirLaboratorio(motor, direccion, 10, 0);
        const dos = Promise.all([1, 2].map(() => lleno.probar(c, o)));
        await expect(lleno.probar(c, o)).rejects.toThrow(/Hay varias pruebas corriendo/);
        await dos;
        await lleno.vacio();
      });

      test('la cuenta de una prueba no sale de su base', async () => {
        const { probar, vacio } = abrirLaboratorio(motor, direccion);
        for (const llamada of casos.prohibido) {
          const c = con('procedimiento', 'x', casos.mover.replace('mover', 'x'), llamada);
          const r = await probar(c, objetoDe(c, 'x'));
          expect(r.fallo, llamada).toMatchObject({ fase: 'llamada' });
        }
        await vacio();
      });

      test('no se prueba donde hay una base ajena', async () => {
        const c = con('procedimiento', 'mover', casos.mover);
        const o = objetoDe(c, 'mover');
        const estricto = new Laboratorio({ [motor]: destinoDe(motor, direccion) });
        const { ejecutar, cerrar } = await comoRaiz(motor, direccion);
        await ejecutar(true);
        try {
          await expect(estricto.probar(planDe(motor, c, o), nadie())).rejects.toThrow(
            /una base que Esquemia no creó/,
          );
        } finally {
          await ejecutar(false);
          await cerrar();
        }
      });
    });
  }
}

/** Crea o borra una base que no es de Esquemia. */
async function comoRaiz(motor: MotorSqlDePrueba, direccion: string) {
  const { usuario, contrasena, servidor, puerto, base } = destinoDe(motor, direccion);
  const nombre = 'ajena_de_paso';
  if (motor === 'oracle') {
    const { default: oracledb } = await import('oracledb');
    const x = await oracledb.getConnection({
      user: usuario,
      password: contrasena,
      connectString: `${servidor}:${puerto}/${base}`,
    });
    const sql = [`CREATE USER ${nombre} IDENTIFIED BY "Abc_12345"`, `DROP USER ${nombre}`];
    return {
      ejecutar: async (crear: boolean) => void (await x.execute(sql[crear ? 0 : 1] ?? '')),
      cerrar: () => x.close(),
    };
  }
  const sql = (crear: boolean) => `${crear ? 'CREATE' : 'DROP'} DATABASE ${nombre}`;
  if (motor === 'sqlserver') {
    const { default: mssql } = await import('mssql');
    const x = await new mssql.ConnectionPool({
      server: servidor,
      port: puerto,
      user: usuario,
      password: contrasena,
      options: { trustServerCertificate: true },
    }).connect();
    return {
      ejecutar: async (crear: boolean) => void (await x.batch(sql(crear))),
      cerrar: () => x.close(),
    };
  }
  const { createConnection } = await import('mysql2/promise');
  const x = await createConnection(direccion);
  return {
    ejecutar: async (crear: boolean) => void (await x.query(sql(crear))),
    cerrar: () => x.end(),
  };
}

/** El plan de una vista que lee de todas las tablas. */
function planearTodo(motor: MotorSql, c: ContenidoDiagrama) {
  const leer = c.tablas.map((t) => `SELECT 1 AS uno FROM ${NOMBRAR[motor](t.nombre)}`);
  const vacia = `SELECT 1 AS uno${motor === 'oracle' ? ' FROM dual' : ''}`;
  const vista: Objeto = {
    id: 'v',
    clase: 'vista',
    nombre: 'v_de_prueba',
    sql: `CREATE VIEW v_de_prueba AS ${leer.join(' UNION ALL ') || vacia}`,
    x: 0,
    y: 0,
  };
  return planear(motor, { ...c, objetos: [vista] }, vista);
}
