import { randomUUID } from 'node:crypto';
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
/** Con esto sin enviar, la conexión va demasiado lenta para mostrarle cursores. */
const ATASCO = 256 * 1024;
/** Y con esto, es mejor que vuelva a entrar y se ponga al día de una vez. */
const ATASCO_TOTAL = 16 * 1024 * 1024;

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
  cambios: CambioDiagrama[];
}

/** Quién tiene abierto cada diagrama, y lo que se les avisa. Vive en la memoria del servidor. */
export class Salas {
  readonly #salas = new Map<number, Sala>();
  readonly #turnos = new Map<number, Promise<unknown>>();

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
      sala = { conexiones: new Set(), ultimo: null, cambios: [] };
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
    return [...this.#salas.values()]
      .flatMap((s) => [...s.conexiones])
      .filter((c) => c.persona.usuario === usuario).length;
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
    return !!this.#salas.get(diagrama)?.cambios.some((c) => c.envio === envio);
  }

  anotar(diagrama: number, cambio: CambioDiagrama, contenido: ContenidoDiagrama) {
    const sala = this.#salas.get(diagrama);
    if (!sala) return;
    sala.ultimo = { revision: cambio.revision, contenido };
    sala.cambios = [...sala.cambios, cambio].slice(-RECORDADOS);
    this.#difundir(sala, { tipo: 'cambio', ...cambio });
  }

  /** Los cambios posteriores a `desde`, o `null` si ya no se recuerdan todos. */
  faltan(diagrama: number, desde: number, revision: number): PuestaAlDia | null {
    if (desde === revision) return { cambios: [] };
    const cambios = this.#salas.get(diagrama)?.cambios.filter((c) => c.revision > desde) ?? [];
    const completos = desde < revision && cambios.length === revision - desde;
    return completos ? { cambios } : null;
  }

  /** Saca a quien perdió el acceso o la sesión, y avisa a quien cambió de rol. */
  async revisar() {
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

  #difundir(sala: Sala, mensaje: MensajeEnVivo, menos?: Conexion) {
    const texto = JSON.stringify(mensaje);
    for (const c of sala.conexiones) {
      if (c === menos) continue;
      if (c.socket.bufferedAmount > ATASCO_TOTAL) c.socket.terminate();
      else if (mensaje.tipo !== 'presencia' || c.socket.bufferedAmount < ATASCO) {
        c.socket.send(texto);
      }
    }
  }

  #enviar(c: Conexion, mensaje: MensajeEnVivo) {
    c.socket.send(JSON.stringify(mensaje));
  }
}
