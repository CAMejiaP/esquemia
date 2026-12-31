import { expect } from 'vitest';
import {
  type ContenidoDiagrama,
  cambiarBase,
  generarScript,
  type Motor,
  type MotorSql,
  type ResultadoEnsayo,
} from '../src/index.ts';
import { conEsqueletos, escritosAMano, tienda } from './casos-objetos.ts';
import { plantillasDe } from './plantillas-prueba.ts';

/** Ensaya el script que crea todo, en una base vacía cada vez. */
type Ensayar = (c: ContenidoDiagrama) => Promise<ResultadoEnsayo>;

/** Lo que sale de Esquemia se crea entero, queda como el diagrama y se puede usar. */
export async function probarCompletos(motor: Motor, ensayar: Ensayar) {
  const casos: (readonly [string, ContenidoDiagrama])[] = [...plantillasDe(motor)];
  if (motor !== 'mongodb') {
    casos.push(
      ['esqueletos', conEsqueletos(motor)],
      ['a mano', escritosAMano(motor)],
      ['tienda', tienda(motor)],
      ['con su propia base', cambiarBase(tienda(motor), { crear: true, nombre: 'otra' })],
    );
  }
  for (const [nombre, c] of casos) {
    const r = await ensayar(c);
    expect(r.fallo, `${nombre}\n${generarScript(motor, c)}`).toBeUndefined();
    expect(r.distintas, nombre).toEqual([]);
    expect(r.completo, nombre).toEqual({ usados: c.objetos?.length ?? 0, alUsar: [] });
    expect(r.avisos, nombre).toEqual([]);
    expect(r.sentencias, nombre).toBeGreaterThan(0);
  }
}

/** Uno que no se puede crear, y uno que se crea y falla al usarlo. */
export async function probarCompletosMalos(motor: MotorSql, ensayar: Ensayar) {
  const c = tienda(motor);
  const [tabla] = c.tablas;
  const objetos = c.objetos ?? [];
  const mala = {
    id: 'mala',
    x: 0,
    y: 0,
    clase: 'vista' as const,
    nombre: 'vista_mala',
    sql: `CREATE VIEW vista_mala AS\nSELECT no_existe\nFROM ${tabla?.nombre}`,
  };
  const r = await ensayar({ ...c, objetos: [...objetos, mala] });
  if (motor === 'sqlite') {
    expect(r.fallo).toBeUndefined();
    expect(r.completo?.alUsar).toMatchObject([{ objeto: 'mala', nombre: 'vista_mala' }]);
    return;
  }
  expect(r.fallo).toMatchObject({ paso: 'crear', objeto: 'mala' });
  const linea = generarScript(motor, { ...c, objetos: [...objetos, mala] })
    .split('\n')
    .findIndex((x) => /vista_mala/i.test(x));
  // En la sentencia, o en la línea exacta si el motor la dice.
  expect(r.fallo?.linea).toBeGreaterThan(linea);
  expect(r.fallo?.linea).toBeLessThan(linea + 5);
}

/** Estos motores dejan crear un código que nombra un campo que no existe: se ve al usarlo. */
export async function probarCompletosQueFallanAlUsar(
  motor: 'mysql' | 'mariadb' | 'postgresql' | 'sqlserver',
  ensayar: Ensayar,
) {
  const c = tienda(motor);
  const tabla = c.tablas[0]?.nombre;
  // SQL Server solo lo deja pasar si la tabla tampoco existe todavía.
  const cuerpo =
    motor === 'sqlserver' ? 'SELECT 1 FROM no_existe;' : `SELECT no_existe FROM ${tabla};`;
  const sql =
    motor === 'postgresql'
      ? `CREATE PROCEDURE malo() LANGUAGE plpgsql AS $$\nBEGIN\n  PERFORM no_existe FROM ${tabla};\nEND;\n$$`
      : motor === 'sqlserver'
        ? `CREATE PROCEDURE malo AS\nBEGIN\n  ${cuerpo}\nEND`
        : `CREATE PROCEDURE malo()\nBEGIN\n  ${cuerpo}\nEND`;
  const malo = { id: 'malo', x: 0, y: 0, clase: 'procedimiento' as const, nombre: 'malo', sql };
  const r = await ensayar({ ...c, objetos: [...(c.objetos ?? []), malo] });
  expect(r.fallo).toBeUndefined();
  expect(r.completo?.alUsar).toMatchObject([{ objeto: 'malo', nombre: 'malo' }]);
  expect(r.completo?.alUsar[0]?.mensaje).toContain('no_existe');
}
