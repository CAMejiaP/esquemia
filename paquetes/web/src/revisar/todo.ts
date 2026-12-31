import { type ContenidoDiagrama, type Motor, partirScript } from '@esquemia/nucleo';
import type { Revisado } from '@esquemia/nucleo/revisar';
import { leerDescartados } from './descartados.ts';
import { leerCodigo } from './leer.ts';
import { cargarReglas, revisarAhora } from './useRevisar.ts';

/** Lo que se encontró en un script entero sin ejecutarlo. */
export interface RevisionTodo {
  /** Cuántos objetos se leyeron. */
  objetos: number;
  errores: { objeto: string; nombre: string; error: Revisado }[];
  /** Un error que está en el script y no en el código de un objeto, como una regla de una tabla. */
  enScript?: { mensaje: string; linea: number };
  /** Lo que usan los objetos y no está en el diagrama. */
  fuera: string[];
  /** Lo que solo se sabe al ejecutarlo. */
  pendiente: string[];
}

/** Lee todo lo que crea un script con el analizador del motor, sin ejecutar nada. */
export async function revisarTodo(
  diagrama: number,
  motor: Motor,
  c: ContenidoDiagrama,
  script: string,
  señal: AbortSignal,
): Promise<RevisionTodo> {
  const { soloAlEjecutar } = await cargarReglas();
  const suyos = (c.objetos ?? []).filter((o) => !o.armado && o.sql.trim());
  const errores: RevisionTodo['errores'] = [];
  const fuera = new Set<string>();
  const pendiente = new Set<string>();
  for (const o of suyos) {
    señal.throwIfAborted();
    const r = await revisarAhora(motor, c, o);
    const descartado = leerDescartados(diagrama, o.id, o.sql);
    for (const error of r.errores) {
      if (!descartado(error)) errores.push({ objeto: o.id, nombre: o.nombre, error });
    }
    for (const x of r.fuera) fuera.add(x.valor);
    for (const x of soloAlEjecutar(motor, o)) pendiente.add(x);
  }
  let enScript: RevisionTodo['enScript'];
  // Si ya falló un objeto, el script falla por lo mismo.
  if (!errores.length && (motor === 'sqlserver' || motor === 'oracle')) {
    for (const { sql, linea } of partirScript(motor, script)) {
      señal.throwIfAborted();
      const [mal] = (await leerCodigo(motor, sql)).errores;
      if (!mal) continue;
      enScript = { mensaje: mal.mensaje, linea: linea + mal.linea - 1 };
      break;
    }
  }
  return {
    objetos: suyos.length,
    errores,
    ...(enScript && { enScript }),
    fuera: [...fuera],
    pendiente: [...pendiente],
  };
}
