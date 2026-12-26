import { expect } from 'vitest';
import {
  type ContenidoDiagrama,
  crearObjeto,
  explicarFallo,
  type MotorSql,
  type Objeto,
  pistasDe,
  type Resultado,
} from '../src/index.ts';
import { casosDeFallo } from './casos-fallos.ts';
import { LARGOS } from './casos-largos.ts';
import { tienda } from './casos-objetos.ts';

/** Prueba cada error en el motor, mira cómo se explica, y que su arreglo lo arregle. */
export async function probarFallos(
  motor: MotorSql,
  probar: (c: ContenidoDiagrama, o: Objeto) => Promise<Resultado>,
) {
  const dichos: string[] = [];
  for (const caso of casosDeFallo(motor)) {
    const { clase, sql } = caso;
    let c = crearObjeto(tienda(motor), { clase, nombre: 'caso', sql, x: 0, y: 0 }, 'x');
    const suyo = () => c.objetos?.find((o) => o.id === 'x') as Objeto;
    const { fallo } = await probar(c, suyo());
    const cual = `${caso.nombre}: ${JSON.stringify(fallo)}`;
    expect.soft(fallo, cual).toBeDefined();
    if (!fallo) continue;
    const explicado = explicarFallo(motor, c, suyo(), fallo);
    dichos.push(
      `${caso.nombre}\n    ${fallo.mensaje.split('\n')[0]} (${fallo.linea})\n    → ${explicado?.que} (${explicado?.linea}) ${explicado?.como} [${explicado?.arreglo?.etiqueta ?? ''}]`,
    );
    expect.soft(explicado?.que ?? '', cual).toMatch(caso.que);
    if (caso.linea) expect.soft(explicado?.linea, cual).toBe(caso.linea);
    if (!caso.seArregla) continue;
    expect.soft(explicado?.arreglo, cual).toBeDefined();
    if (!explicado?.arreglo) continue;
    c = explicado.arreglo.aplicar(c);
    expect
      .soft((await probar(c, suyo())).fallo, `${caso.nombre}, ya arreglado: ${suyo().sql}`)
      .toBeUndefined();
  }
  return dichos.join('\n  ');
}

/** Código que funciona: el motor lo acepta, y no se avisa de nada. */
export async function probarLargos(
  motor: MotorSql,
  probar: (c: ContenidoDiagrama, o: Objeto) => Promise<Resultado>,
) {
  const con = 'CREATE VIEW caso AS WITH x AS (SELECT 1 AS n) SELECT n FROM x';
  const conWith = crearObjeto(
    tienda(motor),
    { clase: 'vista', nombre: 'caso', sql: con, x: 0, y: 0 },
    'x',
  );
  // MySQL 5.7 no tiene WITH ni ventanas, y este código los usa.
  const viejo =
    motor === 'mysql' && !!(await probar(conWith, conWith.objetos?.at(-1) as Objeto)).fallo;
  for (const [clase, sql] of LARGOS[motor]) {
    const c = crearObjeto(tienda(motor), { clase, nombre: 'caso', sql, x: 0, y: 0 }, 'x');
    const o = c.objetos?.at(-1) as Objeto;
    if (!viejo) expect.soft((await probar(c, o)).fallo, sql).toBeUndefined();
    expect.soft(pistasDe(motor, c, o), sql).toEqual([]);
  }
}
