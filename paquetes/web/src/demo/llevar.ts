import { COOKIE_AQUI, COOKIE_LLEVADOS, contenidoDiagrama, VERSION_COPIA } from '@esquemia/nucleo';
import { leerGalleta, ponerGalleta } from '../galletas.ts';
import { conFoto, type ProyectoCopia } from '../leerCopia.ts';
import { leerLlevados, type ProyectoLocal, type ProyectoParaTraer } from '../puente.ts';
import { enTransaccion, type FilaDiagrama, type FilaProyecto, type Operaciones } from './base.ts';
import { CUENTAS } from './cuentas.ts';

/** Lo que se copia de este navegador, a un archivo o a una cuenta. */

/** Dónde se anota desde cuándo cuentan los cambios sin copia. */
export const CLAVE_COPIA = 'esquemia-copia';
/** Lo que tardaron, como mucho, en crearse los ejemplos de la primera visita. */
export const MARGEN_EJEMPLO = 5000;

/** Sigue siendo lo que se llevó a la cuenta: aquí no cambió después. */
export const estaEnCuenta = ({ fecha, enCuenta }: FilaProyecto) => enCuenta?.fecha === fecha;

/** El de la primera visita siempre es el primero. Uno con cambios ya es de quien lo hizo. */
function esEjemplo(p: FilaProyecto, diagramas: FilaDiagrama[]) {
  if (p.id !== 1 || !diagramas.length) return false;
  const fechas = [p, ...diagramas].map((x) => Date.parse(x.fecha));
  return (
    diagramas.every((d) => !d.revision) &&
    Math.max(...fechas) - Math.min(...fechas) <= MARGEN_EJEMPLO
  );
}

/** Sin haber diseñado nada, abrir la base la dejaría creada y sin los ejemplos. */
export async function hayBase(): Promise<boolean> {
  // En un navegador que no dice cuáles hay, lo dice la marca que se pone al crearla.
  if (!indexedDB.databases) return localStorage.getItem(CLAVE_COPIA) !== null;
  return (await indexedDB.databases()).some((x) => x.name === 'esquemia-demo');
}

export async function reunirDe(
  op: Operaciones,
  proyectos: FilaProyecto[],
): Promise<ProyectoCopia[]> {
  const diagramas = await op.todas('diagrama');
  const fotos = new Map((await op.todas('foto')).map((f) => [f.id, f.foto]));
  return proyectos.map(({ id, nombre, descripcion }) => ({
    nombre,
    descripcion,
    diagramas: diagramas
      .filter((d) => d.proyecto === id)
      .map((d) => ({
        nombre: d.nombre,
        motor: d.motor,
        // Lo guardado por una versión vieja se escribe como lo espera la de hoy.
        contenido: contenidoDiagrama.safeParse(d.contenido).data ?? d.contenido,
        ...conFoto(fotos.get(d.id)),
      })),
  }));
}

/** Los que se pueden llevar a una cuenta: ni los vacíos, ni los que ya están allá. */
export async function listarLocales(op: Operaciones): Promise<ProyectoLocal[]> {
  const diagramas = Map.groupBy(await op.todas('diagrama'), (d) => d.proyecto);
  return (await op.todas('proyecto'))
    .map((p) => ({ p, suyos: diagramas.get(p.id) ?? [] }))
    .filter(({ p, suyos }) => suyos.length > 0 && !estaEnCuenta(p))
    .map(({ p, suyos }) => ({
      id: p.id,
      nombre: p.nombre,
      diagramas: suyos.length,
      ejemplo: esEjemplo(p, suyos),
      fecha: p.fecha,
    }))
    .sort((a, b) => Number(a.ejemplo) - Number(b.ejemplo) || b.fecha.localeCompare(a.fecha));
}

export async function paraTraer(op: Operaciones, ids: number[]): Promise<ProyectoParaTraer[]> {
  const filas = (await op.todas('proyecto')).filter((p) => ids.includes(p.id));
  const proyectos = await reunirDe(op, filas);
  return filas.map(({ id, fecha }, i) => {
    const copia = { esquemiaCopia: VERSION_COPIA, fecha, proyectos: [proyectos[i]] };
    return { id, fecha, copia: JSON.stringify(copia) };
  });
}

/** Marca los que la cuenta dice que ya tiene. */
export async function recogerLlevados(): Promise<void> {
  const texto = CUENTAS && leerGalleta(COOKIE_LLEVADOS);
  if (!CUENTAS || !texto) return;
  await enTransaccion('readwrite', undefined, async (op) => {
    for (const { id, fecha, cuenta } of leerLlevados(texto)) {
      const fila = await op.leer('proyecto', id);
      if (fila) await op.guardar('proyecto', { ...fila, enCuenta: { id: cuenta, fecha } });
    }
  });
  ponerGalleta(COOKIE_LLEVADOS, '', CUENTAS);
}

/** Le dice a la cuenta cuántos diagramas propios hay aquí, para ofrecer traerlos al entrar. */
export function avisarLoDeAqui(locales: ProyectoLocal[]) {
  const suyos = locales.filter((p) => !p.ejemplo);
  const fecha = suyos
    .map((p) => p.fecha)
    .sort()
    .at(-1);
  const diagramas = suyos.reduce((n, p) => n + p.diagramas, 0);
  ponerGalleta(COOKIE_AQUI, fecha ? `${diagramas}_${fecha}` : '', CUENTAS as string);
}

/** Antes de ir sola a la cuenta: el aviso caduca, y quien se va no llega a ver sus proyectos de aquí. */
export async function avisarAntesDeIr() {
  try {
    if (!(await hayBase())) return;
    await recogerLlevados();
    avisarLoDeAqui(await enTransaccion('readonly', undefined, listarLocales));
  } catch {
    // Sin poder leerlos no hay de qué avisar.
  }
}
