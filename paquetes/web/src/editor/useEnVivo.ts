import type { Diagrama, MensajeEnVivo, PuestaAlDia } from '@esquemia/nucleo';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { EN_DEMO, ErrorPeticion, pedir } from '../api.ts';
import { Documento } from './documento.ts';
import { Gente } from './gente.ts';

export type EstadoGuardado =
  { tipo: 'guardado' | 'guardando' } | { tipo: 'error'; mensaje: string };

/** Lo que se junta antes de enviarlo: que se vea al momento, sin mandar letra por letra. */
const ESPERA = 200;
const REINTENTO = 3000;
const REINTENTO_MAXIMO = 15_000;

/** Guardados que siguen en camino al salir del editor, para no abrir antes una versión vieja. */
const enCamino = new Map<number, Promise<boolean>>();
export async function esperarGuardado(id: number) {
  while (enCamino.has(id)) await enCamino.get(id);
}

interface Opciones {
  /** Cambió lo que esta cuenta puede hacer, o ya no puede ver el diagrama. */
  alCambiarAcceso: () => void;
  /** El servidor no aceptó un cambio y se deshizo. */
  alDescartar: (motivo: string) => void;
}

/** El diagrama abierto: guarda cada cambio al momento y recibe los de los demás. */
export function useEnVivo(diagrama: Diagrama, opciones: Opciones) {
  const { id } = diagrama;
  const [doc] = useState(() => new Documento(diagrama.contenido, diagrama.revision));
  const [gente] = useState(() => new Gente());
  const [error, setError] = useState<string | null>(null);
  const documento = useSyncExternalStore(doc.escuchar, doc.estado);
  const { pendiente } = documento;
  const avisos = useRef(opciones);
  avisos.current = opciones;
  const abierto = useRef(false);
  const aparte = useRef(false);

  /** Dice si el error ya quedó atendido. */
  const atender = useCallback((e: unknown) => {
    const estado = e instanceof ErrorPeticion ? e.estado : 0;
    if (![401, 403, 404].includes(estado)) return false;
    if (abierto.current) avisos.current.alCambiarAcceso();
    return true;
  }, []);

  const ponerseAlDia = useCallback(async () => {
    try {
      doc.recibir(
        await pedir<PuestaAlDia>('GET', `/diagramas/${id}/cambios?desde=${doc.revision}`),
      );
    } catch (e) {
      // Sin conexión no se avisa: solo importa si hay algo por guardar, y eso lo dice el guardado.
      atender(e);
    }
  }, [doc, id, atender]);

  const enviar = useCallback((): Promise<boolean> => {
    const trabajo = (async () => {
      try {
        const e = doc.tomarEnvio();
        if (e) {
          const conAparte = aparte.current;
          const llega = await pedir<PuestaAlDia>('POST', `/diagramas/${id}/cambios`, {
            ...e,
            aparte: conAparte,
          });
          if (conAparte) aparte.current = false;
          if (!doc.recibir(llega, e.envio)) await ponerseAlDia();
        }
        setError(null);
        return true;
      } catch (e) {
        if (atender(e)) return false;
        if (e instanceof ErrorPeticion && [400, 413, 422].includes(e.estado)) {
          doc.descartar();
          await ponerseAlDia();
          setError(null);
          avisos.current.alDescartar(e.message);
          return true;
        }
        setError((e as Error).message);
        return false;
      }
      // Sin nada que enviar termina en el acto: se quita después de haberlo anotado.
    })().finally(() => enCamino.delete(id));
    enCamino.set(id, trabajo);
    return trabajo;
  }, [doc, id, atender, ponerseAlDia]);

  /** Envía todo lo pendiente. Dice si ya no queda nada sin guardar. */
  const guardar = useCallback(async (): Promise<boolean> => {
    while (enCamino.has(id) || doc.estado().pendiente) {
      if (!(await (enCamino.get(id) ?? enviar()))) return false;
    }
    return true;
  }, [doc, id, enviar]);

  useEffect(() => {
    let espera: ReturnType<typeof setTimeout> | undefined;
    const programar = (ms: number) => {
      if (espera || !doc.estado().pendiente) return;
      espera = setTimeout(async () => {
        const bien = await (enCamino.get(id) ?? enviar());
        espera = undefined;
        if (abierto.current) programar(bien ? ESPERA : REINTENTO);
      }, ms);
    };
    const dejar = doc.escuchar(() => programar(ESPERA));
    programar(ESPERA);
    return () => {
      dejar();
      clearTimeout(espera);
    };
  }, [doc, id, enviar]);

  useEffect(() => {
    abierto.current = true;
    const avisar = (evento: BeforeUnloadEvent) => {
      if (doc.estado().pendiente) evento.preventDefault();
    };
    window.addEventListener('beforeunload', avisar);
    return () => {
      abierto.current = false;
      window.removeEventListener('beforeunload', avisar);
      if (doc.estado().pendiente) guardar();
    };
  }, [doc, guardar]);

  useEffect(() => {
    if (EN_DEMO) {
      // Aquí nadie más edita, pero el diagrama puede estar abierto en otra pestaña.
      window.addEventListener('focus', ponerseAlDia);
      return () => window.removeEventListener('focus', ponerseAlDia);
    }
    let socket: WebSocket;
    let espera: ReturnType<typeof setTimeout>;
    let intentos = 0;
    let cerrado = false;

    const alLlegar = (m: MensajeEnVivo) => {
      if (m.tipo === 'entrada') {
        intentos = 0;
        gente.conectar((p) => {
          if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(p));
        }, m.gente);
        if (m.revision !== doc.revision) ponerseAlDia();
      } else if (m.tipo === 'cambio') {
        if (!doc.recibir({ cambios: [m] })) ponerseAlDia();
      } else if (m.tipo === 'acceso') {
        avisos.current.alCambiarAcceso();
      } else gente.recibir(m);
    };

    const conectar = () => {
      socket = new WebSocket(
        `${location.origin.replace(/^http/, 'ws')}/api/diagramas/${id}/en-vivo`,
      );
      socket.onmessage = (evento) => alLlegar(JSON.parse(evento.data));
      socket.onclose = () => {
        if (cerrado) return;
        gente.desconectar();
        intentos++;
        espera = setTimeout(
          () => {
            // Aunque un proxy no deje pasar WebSocket, así llegan los cambios de los demás.
            ponerseAlDia();
            conectar();
          },
          Math.min(1000 * 2 ** (intentos - 1), REINTENTO_MAXIMO),
        );
      };
    };
    conectar();
    return () => {
      cerrado = true;
      clearTimeout(espera);
      socket.close();
      gente.desconectar();
    };
  }, [doc, gente, id, ponerseAlDia]);

  /** Lo próximo que se guarde no reemplaza en el historial a lo que había. */
  const separar = () => {
    aparte.current = true;
  };

  const estado: EstadoGuardado = !pendiente
    ? { tipo: 'guardado' }
    : error === null
      ? { tipo: 'guardando' }
      : { tipo: 'error', mensaje: error };
  return { doc, documento, gente, estado, guardar, separar };
}
