import {
  type ContenidoDiagrama,
  comparar,
  diagramaVacio,
  FalloSql,
  type FotoBase,
  fotoDe,
  generarCambios,
  type MesaEnsayo,
  type Motor,
  type MotorSql,
  type ResultadoEnsayo,
  sinCambios,
} from '@esquemia/nucleo';
import { describe, expect, test } from 'vitest';
import type { Cambio } from '../../nucleo/test/casos-cambios.ts';
import {
  probarCompletos,
  probarCompletosMalos,
  probarCompletosQueFallanAlUsar,
} from '../../nucleo/test/probar-completo.ts';
import type { MotorDePrueba } from '../src/pruebas/comun.ts';
import {
  type BaseDePaso,
  crearDiagrama,
  enBaseDePaso,
  leerFoto,
  sinCrearBase,
} from './bases-reales.ts';
import { resumir } from './probar-base-real.ts';
import { abrirLaboratorio, direccionesDe, nadie } from './probar-laboratorio.ts';

/** Una base de paso como la que usa un ensayo. */
export const mesaDe = (base: BaseDePaso): MesaEnsayo => ({
  async ejecutar(orden) {
    if (typeof orden !== 'string') throw new Error('MongoDB se ensaya en el laboratorio');
    try {
      await base.ejecutar(orden);
    } catch (e) {
      throw new FalloSql((e as Error).message);
    }
  },
  leer: () => base.leer(),
});

export type Ensayar = (foto: FotoBase, despues: ContenidoDiagrama) => Promise<ResultadoEnsayo>;

/** Con el laboratorio de la instalación, que es donde lo hace quien usa Esquemia. */
export const enLaboratorio =
  (motor: MotorDePrueba) =>
  (direccion: string): Ensayar =>
  async (foto, despues) => {
    const { laboratorio, vacio } = abrirLaboratorio(motor, direccion, 60);
    const r = await laboratorio.ensayar({ motor, foto, despues }, nadie());
    await vacio();
    return r;
  };

/** El script que crea todo, en la base de prueba de una instalación. */
export function probarScriptCompleto(motor: MotorDePrueba) {
  describe.each(direccionesDe(motor))(`ensayar el script completo en ${motor}: %s`, (direccion) => {
    const { laboratorio, vacio } = abrirLaboratorio(motor, direccion, 60);
    const ensayar = (despues: ContenidoDiagrama) =>
      laboratorio.ensayar({ motor, despues }, nadie());
    test('se crea, queda igual y se puede usar', { timeout: 600_000 }, async () => {
      await probarCompletos(motor, ensayar);
      await vacio();
    });
    test.skipIf(motor === 'mongodb')('dice qué falla', { timeout: 120_000 }, async () => {
      if (motor === 'mongodb') return;
      await probarCompletosMalos(motor, ensayar);
      if (motor !== 'oracle') await probarCompletosQueFallanAlUsar(motor, ensayar);
      await vacio();
    });
  });
}

/** Lo que no se puede hacer en un campo que ya existe, y el script lo avisa. */
const AVISADO = /empieza a numerarse solo|no mueve sus valores|no lo cambia: hazlo a mano/;

/**
 * Cada cambio se ensaya y vuelve a quedar como estaba. Y el script que lo deshace, ejecutado en otra
 * base donde se hicieron los cambios, también la deja igual: los nombres al azar allí son otros.
 */
export function probarEnsayos(
  motor: Motor,
  direcciones: string[],
  casos: Record<string, Cambio>,
  ensayarEn: (direccion: string) => Ensayar,
) {
  describe.each(direcciones)(`ensayar en ${motor}: %s`, (direccion) => {
    test.for(Object.entries(casos))('%s', { timeout: 120_000 }, async ([, [a, b]], { skip }) => {
      const [antes, despues] = [sinCrearBase(a), sinCrearBase(b)];
      await enBaseDePaso(motor, direccion, async (base) => {
        await (antes.tablas.length ? crearDiagrama(motor, base, antes) : Promise.resolve()).catch(
          (e: Error) => skip(e.message),
        );
        const foto = await leerFoto(motor, base, antes);
        const r = await ensayarEn(direccion)(foto, despues);
        if (r.fallo && r.fallo.paso !== 'deshacer' && r.advertencias.length) {
          return skip(`${r.fallo.paso}: ${r.fallo.mensaje}`);
        }
        // La copia no lleva el idioma con el que se ordena, y ahí «ano» y «año» son lo mismo.
        if (/duplicated value 'ano'/.test(r.fallo?.mensaje ?? '')) return skip(r.fallo?.mensaje);
        // SQLite no deja quitar un campo con ese nombre.
        if (/cannot drop rowid alias/.test(r.fallo?.mensaje ?? '')) return skip(r.fallo?.mensaje);
        if (r.fallo?.paso === 'cambiar' && despues.tablas.length) {
          // Algunas versiones no tienen algún tipo o función: ahí tampoco se podría crear de cero.
          await enBaseDePaso(motor, direccion, (otra) => crearDiagrama(motor, otra, despues)).catch(
            (e: Error) => skip(e.message),
          );
        }
        const { script } = generarCambios(motor, foto, despues);
        expect(r.fallo, `${script}\n=====\n${r.deshacer}`).toBeUndefined();
        const avisado = r.advertencias.some((x) => AVISADO.test(x.mensaje));
        if (!avisado) expect(r.distintas, script).toEqual([]);
        const pendiente = r.alDeshacer.some((x) => AVISADO.test(x.mensaje));
        if (!pendiente) expect(r.sinVolver, `${script}\n=====\n${r.deshacer}`).toEqual([]);

        if (!conAlgo(script)) return;
        await base.ejecutar(script);
        if (conAlgo(r.deshacer)) {
          await base.ejecutar(r.deshacer).catch((e: Error) => {
            throw new Error(`${e.message}\n${r.deshacer}`);
          });
        }
        const final = await leerFoto(motor, base, antes);
        const falta = resumir(comparar(motor, final, antes)).filter(
          (x) => !/^- |^.+ - \w|expireAfterSeconds/.test(x),
        );
        if (!pendiente) expect(falta, r.deshacer).toEqual([]);
      });
    });
  });
}

const conAlgo = (script: string) => !!script.replace(/^\s*(--|\/\/).*$/gm, '').trim();

/** Una base que no creó Esquemia, con los nombres que le pusieron otros. */
export function probarEnsayosDesde(
  motor: MotorSql,
  direcciones: string[],
  casos: Record<string, [script: string, cambiar: (c: ContenidoDiagrama) => ContenidoDiagrama]>,
  ensayarEn: (direccion: string) => Ensayar,
) {
  describe.each(direcciones)(`ensayar una base ajena de ${motor}: %s`, (direccion) => {
    test.for(Object.entries(casos))('%s', { timeout: 120_000 }, async ([, [script, cambiar]]) => {
      await enBaseDePaso(motor, direccion, async (base) => {
        await base.ejecutar(script);
        const foto = fotoDe(motor, await base.leer(), 'Ajena', diagramaVacio(motor));
        const despues = cambiar(foto.contenido);
        const r = await ensayarEn(direccion)(foto, despues);
        const ida = generarCambios(motor, foto, despues).script;
        expect(r.fallo, `${ida}\n=====\n${r.deshacer}`).toBeUndefined();
        expect({ distintas: r.distintas, sinVolver: r.sinVolver, avisos: r.avisos }, ida).toEqual({
          distintas: [],
          sinVolver: [],
          avisos: r.avisos.filter((x) => /no dibuja|filas inventadas/.test(x)),
        });
        expect(sinCambios(comparar(motor, foto, despues))).toBe(false);
      });
    });
  });
}
