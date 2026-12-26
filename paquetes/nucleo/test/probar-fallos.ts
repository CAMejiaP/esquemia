import { expect } from 'vitest';
import {
  type ContenidoDiagrama,
  crearObjeto,
  explicarFallo,
  type MotorSql,
  type Objeto,
  type Resultado,
} from '../src/index.ts';
import { casosDeFallo } from './casos-fallos.ts';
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
