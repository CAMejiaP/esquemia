import type { ContenidoDiagrama, Motor, Objeto } from '@esquemia/nucleo';
import type { LecturaCodigo, Revision } from '@esquemia/nucleo/revisar';
import { useEffect, useMemo, useState } from 'react';
import { leerCodigo, seRevisa } from './leer.ts';

type Reglas = typeof import('@esquemia/nucleo/revisar');
// Solo hace falta con estos motores.
let reglas: Promise<Reglas> | undefined;
export const cargarReglas = () => {
  reglas ??= import('@esquemia/nucleo/revisar').catch((e) => {
    reglas = undefined;
    throw e;
  });
  return reglas;
};

/** Revisa un código sin ejecutarlo. No está al día mientras no se diga lo que dijo el analizador. */
export async function revisarAhora(
  motor: Motor,
  c: ContenidoDiagrama,
  o: Objeto,
  lectura?: LecturaCodigo,
): Promise<Revision> {
  const { revisarLectura, revisarMongo } = await cargarReglas();
  if (motor !== 'sqlserver' && motor !== 'oracle') return revisarMongo(o);
  return revisarLectura(motor, c, o, lectura ?? (await leerCodigo(motor, o.sql)));
}

export type EstadoRevision =
  | { tipo: 'no' }
  | { tipo: 'cargando' }
  | { tipo: 'listo'; revision: Revision; sql: string }
  | { tipo: 'error'; reintentar: () => void };

/** Lo que se encuentra en un objeto sin ejecutarlo, cada vez que se deja de escribir. */
export function useRevisar(motor: Motor, contenido: ContenidoDiagrama, o: Objeto): EstadoRevision {
  // Una vista armada con el ratón la escribe Esquemia.
  const toca = seRevisa(motor) && !o.armado && o.sql.trim() !== '';
  const [leido, setLeido] = useState<{ sql: string; lectura?: LecturaCodigo } | null>(null);
  const [cargadas, setCargadas] = useState<Reglas | null>(null);
  const [fallo, setFallo] = useState(false);
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    if (!toca) return;
    let vigente = true;
    setFallo(false);
    const { sql } = o;
    Promise.all([
      cargarReglas(),
      motor === 'sqlserver' || motor === 'oracle' ? leerCodigo(motor, sql) : undefined,
    ]).then(
      ([suyas, lectura]) => {
        if (!vigente) return;
        setCargadas(suyas);
        setLeido({ sql, ...(lectura && { lectura }) });
      },
      () => vigente && setFallo(true),
    );
    return () => {
      vigente = false;
    };
  }, [toca, motor, o.sql, intento]);

  // Las reglas dependen de todo el diagrama, y se repiten sin volver a leer el código.
  const revision = useMemo(() => {
    if (!toca || !cargadas || leido?.sql !== o.sql) return null;
    if (motor !== 'sqlserver' && motor !== 'oracle') return cargadas.revisarMongo(o);
    return leido.lectura ? cargadas.revisarLectura(motor, contenido, o, leido.lectura) : null;
  }, [toca, cargadas, leido, motor, contenido, o]);

  if (!toca) return { tipo: 'no' };
  if (fallo) return { tipo: 'error', reintentar: () => setIntento((n) => n + 1) };
  return revision ? { tipo: 'listo', revision, sql: o.sql } : { tipo: 'cargando' };
}
