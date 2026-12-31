import type { ContenidoDiagrama, Diagrama, MensajeEnVivo, PuestaAlDia } from '@esquemia/nucleo';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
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
  /** El diagrama pide aprobación: se sigue en una copia, que puede ser una que ya tenía abierta. */
  alCopiar: (copia: Diagrama, nueva: boolean) => void;
}

/** Lo que esta persona cambió al volver de una copia: se queda, ya es del original, o se olvida. */
export type Vuelta = 'conservar' | 'vacia' | 'soltar';

/**
 * El diagrama abierto: guarda cada cambio al momento y recibe los de los demás. Puede pasar a ser otro
 * sin que el editor se vuelva a montar: el primer cambio de un diagrama protegido sigue en una copia.
 */
export function useEnVivo(diagrama: Diagrama, opciones: Opciones) {
  const { id } = diagrama;
  /** En cuál está `doc`. Cambia antes de que React lo sepa, y manda sobre `id`. */
  const sitio = useRef(id);
  /** El servidor no acepta cambiar este diagrama directamente: falta crear la copia. */
  const copiar = useRef(false);
  const actual = useRef(diagrama);
  actual.current = diagrama;
  const vuelta = useRef<{ como: Vuelta; desde?: ContenidoDiagrama }>({ como: 'conservar' });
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
    const cual = sitio.current;
    try {
      const llega = await pedir<PuestaAlDia>(
        'GET',
        `/diagramas/${cual}/cambios?desde=${doc.revision}`,
      );
      if (sitio.current === cual) doc.recibir(llega);
    } catch (e) {
      // Sin conexión no se avisa: solo importa si hay algo por guardar, y eso lo dice el guardado.
      if (sitio.current === cual) atender(e);
    }
  }, [doc, atender]);

  /** Lo que falta guardar pasa a la copia, con lo que se siga escribiendo mientras se crea. */
  const mudarseACopia = useCallback(async () => {
    const de = sitio.current;
    const { id: cual, nueva } = await pedir<{ id: number; nueva: boolean }>(
      'POST',
      `/diagramas/${de}/propuestas`,
      { seguir: true },
    );
    const copia = await pedir<Diagrama>('GET', `/diagramas/${cual}`);
    if (sitio.current !== de) return;
    doc.mudar(copia.contenido, copia.revision);
    sitio.current = cual;
    copiar.current = false;
    if (abierto.current) avisos.current.alCopiar(copia, nueva);
  }, [doc]);

  const enviar = useCallback((): Promise<boolean> => {
    const inicio = sitio.current;
    const intentar = async (): Promise<boolean> => {
      let id = sitio.current;
      try {
        // Si todavía no sabe que está protegido, lo dice el servidor.
        if (actual.current.protegido && actual.current.id === id && doc.cambiaEstructura) {
          copiar.current = true;
        }
        if (copiar.current) {
          await mudarseACopia();
          id = sitio.current;
          enCamino.set(id, trabajo);
        }
        const e = doc.tomarEnvio();
        if (e) {
          const conAparte = aparte.current;
          const llega = await pedir<PuestaAlDia>('POST', `/diagramas/${id}/cambios`, {
            ...e,
            aparte: conAparte,
          });
          // Mientras tanto se pudo volver al original: lo que faltaba ya se fue con él.
          if (sitio.current !== id) return true;
          if (conAparte) aparte.current = false;
          if (!doc.recibir(llega, e.envio)) await ponerseAlDia();
        }
        setError(null);
        return true;
      } catch (e) {
        if (sitio.current !== id) return true;
        if (e instanceof ErrorPeticion && e.campo === 'aprobacion' && !copiar.current) {
          copiar.current = true;
          return intentar();
        }
        if (atender(e)) return false;
        const rechazos = copiar.current ? [400, 409, 413] : [400, 413, 422];
        if (e instanceof ErrorPeticion && rechazos.includes(e.estado)) {
          copiar.current = false;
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
    };
    const trabajo = intentar().finally(() => {
      for (const [cual, suyo] of enCamino) if (suyo === trabajo) enCamino.delete(cual);
    });
    enCamino.set(inicio, trabajo);
    return trabajo;
  }, [doc, atender, ponerseAlDia, mudarseACopia]);

  /** Envía todo lo pendiente. Dice si ya no queda nada sin guardar. */
  const guardar = useCallback(async (): Promise<boolean> => {
    while (enCamino.has(sitio.current) || doc.estado().pendiente) {
      if (!(await (enCamino.get(sitio.current) ?? enviar()))) return false;
    }
    return true;
  }, [doc, enviar]);

  // La página dice que ahora es otro: se aprobó la propuesta, o se descartó.
  useLayoutEffect(() => {
    const { contenido, revision } = actual.current;
    if (sitio.current !== id) {
      const { como, desde } = vuelta.current;
      if (como === 'soltar') doc.descartar();
      doc.mudar(contenido, revision, desde);
      // Lo que se deshizo del todo se puede rehacer, y vuelve a empezar una propuesta.
      if (como !== 'vacia') doc.olvidarPasos();
      sitio.current = id;
      copiar.current = false;
      setError(null);
    }
    vuelta.current = { como: 'conservar' };
  }, [doc, id]);

  useEffect(() => {
    let espera: ReturnType<typeof setTimeout> | undefined;
    const programar = (ms: number) => {
      if (espera || !doc.estado().pendiente) return;
      espera = setTimeout(async () => {
        const bien = await (enCamino.get(sitio.current) ?? enviar());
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
  }, [doc, enviar]);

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
      // Lo que todavía llega del diagrama que se acaba de dejar.
      if (sitio.current !== id) return;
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

  /**
   * Qué hacer con lo cambiado la próxima vez que se vuelva al original. `desde` es el original como se
   * copió: con eso, lo que solo se movió en la copia también queda movido en él.
   */
  const alVolver = (como: Vuelta, desde?: ContenidoDiagrama) => {
    vuelta.current = { como, ...(desde && { desde }) };
  };

  const estado: EstadoGuardado = !pendiente
    ? { tipo: 'guardado' }
    : error === null
      ? { tipo: 'guardando' }
      : { tipo: 'error', mensaje: error };
  return { doc, documento, gente, estado, guardar, separar, alVolver };
}
