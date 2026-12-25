import {
  type Comparacion,
  type ContenidoDiagrama,
  comparar,
  contenidoDiagrama,
  defectoCanonico,
  defectoDe,
  type MotorConConexion,
  sinCambios,
  tipoCanonico,
} from '@esquemia/nucleo';
import { describe, expect, test } from 'vitest';
import { crearDiagrama, enBaseDePaso, leerFoto, sinCrearBase } from './bases-reales.ts';

export const direccionesDe = (variable: string) => process.env[variable]?.split(',') ?? [];

/** Lo que cambia, en pocas letras: así se entiende por qué falla una prueba. */
export function resumir({ motor, nuevas, borradas, cambiadas }: Comparacion): string[] {
  return [
    ...nuevas.map((t) => `+ ${t.nombre}`),
    ...borradas.map((t) => `- ${t.nombre}`),
    ...cambiadas.flatMap((t) => [
      ...(t.nombre ? [`${t.antes.nombre} => ${t.despues.nombre}`] : []),
      ...(t.comentario ? [`${t.antes.comentario} => ${t.despues.comentario}`] : []),
      ...t.agregados.map((c) => `${t.antes.nombre} + ${c.nombre}`),
      ...t.quitados.map((c) => `${t.antes.nombre} - ${c.nombre}`),
      ...t.campos.map(({ antes, despues, ...que }) => {
        const cuales = Object.entries(que).flatMap(([k, v]) => (v ? [k] : []));
        const ver = (c: typeof antes) =>
          `${c.nombre} ${tipoCanonico(motor, c)} ${c.nulo} ${defectoDe(motor, c)} [${defectoCanonico(motor, c)}] ${c.comentario}`;
        return `${t.antes.nombre} (${cuales}) ${ver(antes)} => ${ver(despues)}`;
      }),
      ...t.quitar.map((p) => `${t.antes.nombre} - ${p.llave} ${p.nombre} ${p.firma}`),
      ...t.poner.map((p) => `${t.antes.nombre} + ${p.llave} ${p.nombre} ${p.firma}`),
      ...t.renombrar.map((r) => `${t.antes.nombre} ${r.real} => ${r.nombre}`),
    ]),
  ];
}

/** Lo que se crea en una base tiene que leerse igual a como se dibujó. */
export function probarLectura(
  motor: MotorConConexion,
  direcciones: string[],
  casos: Record<string, ContenidoDiagrama>,
) {
  describe.each(direcciones)(`leer una base de ${motor}: %s`, (direccion) => {
    test.each(Object.entries(casos))('queda igual al diagrama: %s', async (_, c) => {
      await enBaseDePaso(motor, direccion, async (base) => {
        await crearDiagrama(motor, base, c);
        const diagrama = sinCrearBase(c);
        const foto = await leerFoto(motor, base, diagrama);
        expect(contenidoDiagrama.safeParse(foto.contenido).error).toBeUndefined();
        if (motor === 'mongodb') return;
        expect(resumir(comparar(foto, diagrama))).toEqual([]);
        expect(sinCambios(comparar(foto, foto.contenido))).toBe(true);
      });
    });
  });
}
