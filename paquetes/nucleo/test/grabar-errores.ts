/// <reference types="node" />
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  type ContenidoDiagrama,
  crearObjeto,
  explicarFallo,
  type MotorSql,
  type Objeto,
  type Resultado,
} from '../src/index.ts';
import { casosDeError } from './casos-errores.ts';
import { tienda } from './casos-objetos.ts';

/** Lo que contestó el motor a un error, y lo que se dijo de él. */
export interface Grabado {
  nombre: string;
  fallo: Pick<NonNullable<Resultado['fallo']>, 'fase' | 'mensaje' | 'linea'>;
  que: string | null;
  linea?: number;
  arreglo?: string;
  /** El motor aceptó el código con el arreglo puesto. */
  funciona?: boolean;
}

export const CARPETA = new URL('./errores/', import.meta.url);

export const conCaso = (motor: MotorSql, clase: Objeto['clase'], sql: string) =>
  crearObjeto(tienda(motor), { clase, nombre: 'caso', sql, x: 0, y: 0 }, 'x');
export const elCaso = (c: ContenidoDiagrama) => c.objetos?.find((o) => o.id === 'x') as Objeto;

/**
 * Graba en `errores/` lo que contesta el motor que está puesto:
 * `GRABAR_ERRORES=mysql-5.7 MYSQL_URLS=mysql://… npx vitest run laboratorio.test`.
 */
export async function grabarErrores(
  motor: MotorSql,
  probar: (c: ContenidoDiagrama, o: Objeto) => Promise<Resultado>,
) {
  const archivo = process.env.GRABAR_ERRORES;
  if (!archivo?.startsWith(`${motor}-`)) return;
  const lineas: string[] = [];
  for (const [nombre, clase, sql] of casosDeError(motor)) {
    const c = conCaso(motor, clase, sql);
    const { fallo } = await probar(c, elCaso(c));
    // Lo que un motor no acepta, otro sí.
    if (!fallo) continue;
    const x = explicarFallo(motor, c, elCaso(c), fallo);
    const nuevo = x?.arreglo?.aplicar(c);
    const grabado: Grabado = {
      nombre,
      fallo: {
        fase: fallo.fase,
        mensaje: fallo.mensaje,
        ...(fallo.linea !== undefined && { linea: fallo.linea }),
      },
      que: x?.que ?? null,
      ...(x?.linea !== undefined && { linea: x.linea }),
      ...(x?.arreglo && { arreglo: x.arreglo.etiqueta }),
      ...(nuevo && { funciona: !(await probar(nuevo, elCaso(nuevo))).fallo }),
    };
    lineas.push(JSON.stringify(grabado));
  }
  mkdirSync(CARPETA, { recursive: true });
  writeFileSync(new URL(`${archivo}.jsonl`, CARPETA), `${lineas.join('\n')}\n`);
}
