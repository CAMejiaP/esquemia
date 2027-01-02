import { randomUUID } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import {
  type CambioDiagrama,
  type ContenidoDiagrama,
  colorLibre,
  type MensajeEnVivo,
  type Persona,
  type Presencia,
  type PuestaAlDia,
  type RolProyecto,
  SIN_PRESENCIA,
} from '@esquemia/nucleo';
import type { WebSocket } from 'ws';

/** Cambios que se recuerdan para poner al día a quien perdió la conexión un momento. */
const RECORDADOS = 300;
/** Letras de esos cambios que se guardan de un diagrama. Lo que no quepa se vuelve a leer entero. */
const LETRAS_POR_SALA = 2 * 1024 * 1024;
/** Y de todos los diagramas a la vez, con lo último que se guardó de cada uno. */
const LETRAS_EN_TOTAL = 48 * 1024 * 1024;
/** Con esto sin enviar, la conexión va demasiado lenta para mostrarle cursores. */
const ATASCO = 256 * 1024;
/** Y con esto entre todas las de la cuenta, es mejor que vuelva a entrar y se ponga al día. */
const ATASCO_TOTAL = 16 * 1024 * 1024;
/** Lo menos que pasa entre una comprobación de todas las conexiones y la siguiente. */
const ENTRE_REVISIONES = 250;

export interface Conexion {
  persona: Persona;
  rol: RolProyecto;
  socket: WebSocket;
  /** Contestó al último latido. */
  viva: boolean;
  /** Vuelve a comprobar la sesión y el rol. Nulo si ya no puede ver el diagrama. */
  comprobar: () => Promise<RolProyecto | null>;
}

interface Sala {
  conexiones: Set<Conexion>;
  /** Lo último que se guardó, para no leerlo otra vez con cada cambio. */
  ultimo: { revision: number; contenido: ContenidoDiagrama } | null;
  /** Revisiones seguidas, de la más antigua a la más nueva. */
  cambios: { cambio: CambioDiagrama; letras: number }[];
  /** Los envíos que ya llegaron, aunque su cambio no se recuerde. */
  envios: string[];
  /** Lo que ocupa todo lo anterior, en letras. */
  letras: number;
}

/** Quién tiene abierto cada diagrama, y lo que se les avisa. Vive en la memoria del servidor. */
export class Salas {
  readonly #salas = new Map<number, Sala>();
  readonly #turnos = new Map<number, Promise<unknown>>();
  #enCurso: Promise<void> = Promise.resolve();
  #enEspera: Promise<void> | null = null;

  /** Hace los trabajos de un mismo diagrama uno detrás de otro. */
  async enTurno<T>(diagrama: number, trabajo: () => Promise<T>): Promise<T> {
    const turno = (this.#turnos.get(diagrama) ?? Promise.resolve()).then(trabajo, trabajo);
    this.#turnos.set(diagrama, turno);
    try {
      return await turno;
    } finally {
      if (this.#turnos.get(diagrama) === turno) this.#turnos.delete(diagrama);
    }
  }

  entrar(
    diagrama: number,
    revision: number,
    datos: Pick<Conexion, 'rol' | 'socket' | 'comprobar'> & { usuario: number; nombre: string },
  ): Conexion {
    let sala = this.#salas.get(diagrama);
    if (!sala) {
      sala = { conexiones: new Set(), ultimo: null, cambios: [], envios: [], letras: 0 };
      this.#salas.set(diagrama, sala);
    }
    const gente = [...sala.conexiones].map((c) => c.persona);
    const { usuario, nombre, ...resto } = datos;
    const persona: Persona = {
      ...SIN_PRESENCIA,
      conexion: randomUUID(),
      usuario,
      nombre,
      // Quien abre dos pestañas conserva su color.
      color:
        gente.find((p) => p.usuario === usuario)?.color ?? colorLibre(gente.map((p) => p.color)),
    };
    const conexion: Conexion = { ...resto, persona, viva: true };
    this.#enviar(conexion, { tipo: 'entrada', revision, gente });
    this.#difundir(sala, { tipo: 'llega', persona });
    sala.conexiones.add(conexion);
    return conexion;
  }

  /** Cuántas conexiones tiene abiertas una cuenta, en todos los diagramas. */
  abiertas(usuario: number) {
    return this.#conexionesDe(usuario).length;
  }

  salir(diagrama: number, conexion: Conexion) {
    const sala = this.#salas.get(diagrama);
    if (!sala?.conexiones.delete(conexion)) return;
    if (sala.conexiones.size) {
      this.#difundir(sala, { tipo: 'sale', conexion: conexion.persona.conexion });
    } else this.#salas.delete(diagrama);
  }

  mostrar(diagrama: number, conexion: Conexion, presencia: Presencia) {
    const sala = this.#salas.get(diagrama);
    if (!sala) return;
    // Quien solo ve no puede mover nada, ni a la vista de los demás.
    const visible = conexion.rol === 'lector' ? { ...presencia, arrastre: {} } : presencia;
    Object.assign(conexion.persona, visible);
    const { conexion: id } = conexion.persona;
    this.#difundir(sala, { tipo: 'presencia', conexion: id, ...visible }, conexion);
  }

  /** El contenido de esa revisión, si es el último que se guardó. */
  contenido(diagrama: number, revision: number) {
    const ultimo = this.#salas.get(diagrama)?.ultimo;
    return ultimo?.revision === revision ? ultimo.contenido : null;
  }

  yaLlego(diagrama: number, envio: string) {
    return !!this.#salas.get(diagrama)?.envios.includes(envio);
  }

  /** `letras` es lo que ocupa el contenido al guardarlo. */
  anotar(diagrama: number, cambio: CambioDiagrama, contenido: ContenidoDiagrama, letras: number) {
    const sala = this.#salas.get(diagrama);
    if (!sala) return;
    const texto = this.#difundir(sala, { tipo: 'cambio', ...cambio });
    sala.envios = [...sala.envios, cambio.envio].slice(-RECORDADOS);
    sala.ultimo = { revision: cambio.revision, contenido };
    sala.cambios = [...sala.cambios, { cambio, letras: texto.length }].slice(-RECORDADOS);
    let suyas = sala.cambios.reduce((n, c) => n + c.letras, 0);
    while (suyas > LETRAS_POR_SALA) suyas -= sala.cambios.shift()?.letras ?? suyas;
    sala.letras = suyas + letras;

    let total = [...this.#salas.values()].reduce((n, s) => n + s.letras, 0);
    for (const otra of this.#salas.values()) {
      if (total <= LETRAS_EN_TOTAL) break;
      if (otra === sala) continue;
      total -= otra.letras;
      Object.assign(otra, { ultimo: null, cambios: [], letras: 0 });
    }
  }

  /** Los cambios posteriores a `desde`, o `null` si ya no se recuerdan todos. */
  faltan(diagrama: number, desde: number, revision: number): PuestaAlDia | null {
    if (desde === revision) return { cambios: [] };
    const recordados = this.#salas.get(diagrama)?.cambios.map((c) => c.cambio) ?? [];
    const cambios = recordados.filter((c) => c.revision > desde);
    const completos = desde < revision && cambios.length === revision - desde;
    return completos ? { cambios } : null;
  }

  /**
   * Saca a quien perdió el acceso o la sesión, y avisa a quien cambió de rol. Mira todas las
   * conexiones, así que lo que se pide mientras tanto se junta en una sola vez.
   */
  revisar(): Promise<void> {
    this.#enEspera ??= this.#enCurso.then(() => {
      this.#enEspera = null;
      const revision = this.#revisarTodas();
      this.#enCurso = revision.then(
        () => esperar(ENTRE_REVISIONES, undefined, { ref: false }),
        () => {},
      );
      return revision;
    });
    return this.#enEspera;
  }

  async #revisarTodas() {
    const todas = [...this.#salas.values()].flatMap((s) => [...s.conexiones]);
    await Promise.all(
      todas.map(async (c) => {
        const rol = await c.comprobar();
        if (rol === c.rol) return;
        this.#enviar(c, { tipo: 'acceso' });
        if (rol) c.rol = rol;
        else c.socket.close();
      }),
    );
  }

  /** Hace que quienes lo tienen abierto lo vuelvan a pedir. */
  avisar(diagrama: number) {
    const sala = this.#salas.get(diagrama);
    if (sala) this.#difundir(sala, { tipo: 'acceso' });
  }

  /** Una conexión puede cortarse sin avisar: se cierra la que no conteste. */
  latir() {
    for (const { conexiones } of this.#salas.values()) {
      for (const c of conexiones) {
        if (!c.viva) c.socket.terminate();
        c.viva = false;
        c.socket.ping();
      }
    }
  }

  #difundir(sala: Sala, mensaje: MensajeEnVivo, menos?: Conexion): string {
    const texto = JSON.stringify(mensaje);
    // Todas comparten los mismos bytes: con texto, cada una guardaría su copia hasta enviarla.
    const bytes = Buffer.from(texto);
    for (const c of sala.conexiones) {
      if (c === menos) continue;
      const pendiente = c.socket.bufferedAmount;
      if (pendiente >= ATASCO && this.#sinEnviar(c.persona.usuario) > ATASCO_TOTAL) {
        c.socket.terminate();
      } else if (mensaje.tipo !== 'presencia' || pendiente < ATASCO) {
        c.socket.send(bytes, { binary: false });
      }
    }
    return texto;
  }

  /** Lo que esperan todas las conexiones de una cuenta. */
  #sinEnviar(usuario: number) {
    return this.#conexionesDe(usuario).reduce((n, c) => n + c.socket.bufferedAmount, 0);
  }

  #conexionesDe(usuario: number) {
    return [...this.#salas.values()]
      .flatMap((s) => [...s.conexiones])
      .filter((c) => c.persona.usuario === usuario);
  }

  #enviar(c: Conexion, mensaje: MensajeEnVivo) {
    c.socket.send(JSON.stringify(mensaje));
  }
}
