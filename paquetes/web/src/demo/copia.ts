import { contenidoDiagrama, iguales, VERSION_COPIA } from '@esquemia/nucleo';
import { useEffect, useState } from 'react';
import { type Copia, conFoto, nombreLibre, type ProyectoCopia } from '../leerCopia.ts';
import { borrarDiagrama, enTransaccion, type Operaciones } from './base.ts';

/** Una copia de todo lo que hay en este navegador, en un solo archivo. */

const CLAVE = 'esquemia-copia';
export const CAMBIO = 'esquemia-cambio';
const DIAS_PARA_RECORDAR = 7;
const DIA = 24 * 60 * 60_000;
/** Las visitas de antes no tienen marca: esto es lo que tardaron, como mucho, en crear los ejemplos. */
const MARGEN_EJEMPLO = 5000;

interface Marca {
  /** Desde cuándo cuentan los cambios: la última copia o la primera visita. */
  desde: string;
  hecha: boolean;
  /** Hasta cuándo no se recuerda, si se dijo «Ahora no». */
  callada?: string;
}

const leerMarca = (): Marca => {
  try {
    const m = JSON.parse(localStorage.getItem(CLAVE) ?? '');
    if (typeof m?.desde === 'string') return m;
  } catch {
    // Primera visita, o un navegador sin almacenamiento.
  }
  return { desde: '', hecha: false };
};

const guardarMarca = (marca: Marca) => {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(marca));
  } catch {
    // Sin permiso para guardar, se calcula otra vez en la próxima visita.
  }
};

/** Se llama con los ejemplos recién creados: con ellos no se pierde nada. */
export const empezarMarca = () => guardarMarca({ desde: new Date().toISOString(), hecha: false });

const anotar = (marca: Marca) => {
  guardarMarca(marca);
  dispatchEvent(new Event(CAMBIO));
};

export interface EstadoCopia {
  /** Diagramas cambiados desde la última copia. */
  sinCopia: number;
  ultima: string | null;
  recordar: boolean;
}

export async function estadoCopia(): Promise<EstadoCopia> {
  const diagramas = await enTransaccion('readonly', undefined, (op) => op.todas('diagrama'));
  // Después de abrir la base: en la primera visita, la marca se pone al crear los ejemplos.
  const marca = leerMarca();
  if (!marca.desde) {
    const primero = Math.min(Date.now(), ...diagramas.map((d) => Date.parse(d.fecha)));
    marca.desde = new Date(primero + MARGEN_EJEMPLO).toISOString();
    guardarMarca(marca);
  }
  const cambiados = diagramas.filter((d) => d.fecha > marca.desde);
  return {
    sinCopia: cambiados.length,
    ultima: marca.hecha ? marca.desde : null,
    recordar:
      cambiados.length > 0 &&
      Date.now() - Date.parse(marca.desde) > DIAS_PARA_RECORDAR * DIA &&
      !(marca.callada && marca.callada > new Date().toISOString()),
  };
}

export const callar = () =>
  anotar({
    ...leerMarca(),
    callada: new Date(Date.now() + DIAS_PARA_RECORDAR * DIA).toISOString(),
  });

export function useCopia(): EstadoCopia | null {
  const [estado, setEstado] = useState<EstadoCopia | null>(null);
  useEffect(() => {
    let vivo = true;
    const mirar = () =>
      estadoCopia().then(
        (e) => vivo && setEstado(e),
        () => {},
      );
    mirar();
    // Otra pestaña también cambia cosas.
    const avisos = [CAMBIO, 'storage', 'focus'];
    for (const a of avisos) addEventListener(a, mirar);
    return () => {
      vivo = false;
      for (const a of avisos) removeEventListener(a, mirar);
    };
  }, []);
  return estado;
}

async function reunirDe(op: Operaciones): Promise<ProyectoCopia[]> {
  const diagramas = await op.todas('diagrama');
  const fotos = new Map((await op.todas('foto')).map((f) => [f.id, f.foto]));
  return (await op.todas('proyecto')).map(({ id, nombre, descripcion }) => ({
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

export async function hacerCopia(): Promise<Blob> {
  const fecha = new Date().toISOString();
  const texto = JSON.stringify({
    esquemiaCopia: VERSION_COPIA,
    fecha,
    proyectos: await enTransaccion('readonly', undefined, reunirDe),
  });
  anotar({ desde: fecha, hecha: true });
  // Con esto el navegador procura no borrar lo guardado cuando le falta espacio.
  navigator.storage?.persist?.().catch(() => {});
  return new Blob([texto], { type: 'application/json' });
}

/** Los de ejemplo que nadie tocó dejan su lugar a los del mismo nombre que trae la copia. */
async function quitarEjemplos(op: Operaciones, desde: string, nombres: Set<string>) {
  for (const p of await op.todas('proyecto')) {
    const diagramas = await op.de('diagrama', p.id);
    const intacto = diagramas.length > 0 && diagramas.every((d) => !d.revision && d.fecha <= desde);
    if (!intacto || !nombres.has(p.nombre)) continue;
    for (const d of diagramas) await borrarDiagrama(op, d.id);
    await op.borrar('proyecto', p.id);
  }
}

/** Agrega lo de la copia sin tocar lo que ya hay. Lo que está idéntico no se repite. */
export async function abrirCopia({ proyectos }: Copia): Promise<number> {
  const alDia = !(await estadoCopia()).sinCopia;
  const { desde, hecha } = leerMarca();
  const fecha = new Date().toISOString();
  // Todo en una transacción: o entra la copia completa, o no cambia nada.
  const nuevos = await enTransaccion('readwrite', undefined, async (op) => {
    const antes = await reunirDe(op);
    const faltan = proyectos.filter((p) => !antes.some((a) => iguales(a, p)));
    if (!hecha) await quitarEjemplos(op, desde, new Set(faltan.map((p) => p.nombre)));
    const nombres = new Set((await op.todas('proyecto')).map((p) => p.nombre));
    for (const { nombre, descripcion, diagramas } of faltan) {
      const proyecto = await op.crear('proyecto', {
        nombre: nombreLibre(nombre, nombres),
        descripcion,
        fecha,
      });
      for (const { foto, ...d } of diagramas) {
        const diagrama = await op.crear('diagrama', { ...d, proyecto, fecha, revision: 0 });
        if (foto) await op.guardar('foto', { id: diagrama, foto });
        await op.crear('version', {
          diagrama,
          nombre: null,
          inicio: fecha,
          fecha,
          contenido: d.contenido,
        });
      }
    }
    return faltan.length;
  });
  // Lo recién abierto ya está en un archivo.
  if (alDia && nuevos) anotar({ desde: fecha, hecha: true });
  else dispatchEvent(new Event(CAMBIO));
  return nuevos;
}
