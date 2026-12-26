import {
  aplicarParche,
  type ContenidoDiagrama,
  crearId,
  diferencia,
  estaVacio,
  mezclar,
  mismaEstructura,
  type Parche,
  type PuestaAlDia,
} from '@esquemia/nucleo';

const MAXIMO = 200;

export type Cambio = (c: ContenidoDiagrama) => ContenidoDiagrama;

/** Un cambio de esta persona, para deshacerlo sin tocar los de otras. */
interface Paso {
  antes: ContenidoDiagrama;
  despues: ContenidoDiagrama;
}

interface Envio {
  desde: number;
  envio: string;
  parche: Parche;
}

export interface EstadoDocumento {
  contenido: ContenidoDiagrama;
  puedeDeshacer: boolean;
  puedeRehacer: boolean;
  /** Hay cambios que el servidor todavía no confirma. */
  pendiente: boolean;
}

/**
 * El diagrama abierto: lo que confirmó el servidor, encima lo que va en camino y encima lo que
 * falta enviar. Cuando llega un cambio de otra persona entra por debajo, y lo de esta se vuelve a
 * aplicar encima.
 */
export class Documento {
  #servidor: ContenidoDiagrama;
  #revision: number;
  /** Lo del servidor con lo que va en camino. */
  #enviado: ContenidoDiagrama;
  #envio: Omit<Envio, 'desde'> | null = null;
  #actual: ContenidoDiagrama;
  #pasado: Paso[] = [];
  #futuro: Paso[] = [];
  /** Escribir en un mismo campo cuenta como un solo cambio al deshacer. */
  #fusion: string | null = null;
  #estado: EstadoDocumento;
  readonly #oyentes = new Set<() => void>();

  constructor(contenido: ContenidoDiagrama, revision: number) {
    this.#servidor = contenido;
    this.#enviado = contenido;
    this.#actual = contenido;
    this.#revision = revision;
    this.#estado = this.#resumir();
  }

  readonly escuchar = (oyente: () => void) => {
    this.#oyentes.add(oyente);
    return () => {
      this.#oyentes.delete(oyente);
    };
  };

  readonly estado = () => this.#estado;

  /** Falta enviar algo que cambia la base. En un diagrama vacío no cuenta: se está estrenando. */
  get cambiaEstructura() {
    const { tablas, objetos } = this.#servidor;
    return (
      (tablas.length > 0 || !!objetos?.length) && !mismaEstructura(this.#servidor, this.#actual)
    );
  }

  get revision() {
    return this.#revision;
  }

  readonly aplicar = (cambio: Cambio, fusion: string | null = null) => {
    const antes = this.#actual;
    const despues = cambio(antes);
    if (despues === antes) return;
    const ultimo = this.#pasado.at(-1);
    if (ultimo && fusion !== null && fusion === this.#fusion) {
      this.#pasado = [...this.#pasado.slice(0, -1), { ...ultimo, despues }];
    } else {
      this.#pasado = [...this.#pasado, { antes, despues }].slice(-MAXIMO);
    }
    this.#futuro = [];
    this.#fusion = fusion;
    this.#actual = despues;
    this.#avisar();
  };

  readonly terminarFusion = () => {
    this.#fusion = null;
  };

  readonly deshacer = () => {
    const paso = this.#pasado.at(-1);
    if (!paso) return;
    this.#pasado = this.#pasado.slice(0, -1);
    this.#futuro = [paso, ...this.#futuro];
    this.#pasar(paso.despues, paso.antes);
  };

  readonly rehacer = () => {
    const [paso, ...resto] = this.#futuro;
    if (!paso) return;
    this.#futuro = resto;
    this.#pasado = [...this.#pasado, paso];
    this.#pasar(paso.antes, paso.despues);
  };

  #pasar(de: ContenidoDiagrama, a: ContenidoDiagrama) {
    this.#fusion = null;
    // Si nadie más tocó nada es volver tal cual; si no, solo se revierte lo propio.
    this.#actual = this.#actual === de ? a : mezclar(this.#actual, diferencia(de, a));
    this.#avisar();
  }

  /** Lo siguiente que hay que enviar. Si el envío anterior no se confirmó, es el mismo. */
  tomarEnvio(): Envio | null {
    if (!this.#envio) {
      const parche = diferencia(this.#enviado, this.#actual);
      this.#enviado = this.#actual;
      if (!estaVacio(parche)) this.#envio = { envio: crearId(), parche };
      this.#avisar();
    }
    return this.#envio && { desde: this.#revision, ...this.#envio };
  }

  /**
   * Suma lo que llega del servidor. `confirmado` es el envío que ya viene incluido. Devuelve `false`
   * si faltan cambios anteriores y hay que pedirlos.
   */
  recibir(llega: PuestaAlDia, confirmado?: string): boolean {
    let completo = true;
    if ('contenido' in llega) {
      if (llega.revision !== this.#revision) {
        this.#avanzar(llega.revision, diferencia(this.#servidor, llega.contenido), confirmado);
      }
    } else {
      for (const c of llega.cambios) {
        if (c.revision <= this.#revision) continue;
        completo = c.revision === this.#revision + 1;
        if (!completo) break;
        this.#avanzar(c.revision, c.parche, c.envio);
      }
    }
    // Un envío que no cambiaba nada se confirma sin revisión nueva.
    if (completo && confirmado && confirmado === this.#envio?.envio) {
      this.#envio = null;
      this.#avanzar(this.#revision, {});
    }
    this.#avisar();
    return completo;
  }

  #avanzar(revision: number, parche: Parche, confirmado?: string) {
    const antes = this.#actual;
    const porEnviar = diferencia(this.#enviado, antes);
    this.#servidor = aplicarParche(this.#servidor, parche);
    this.#revision = revision;
    if (confirmado === this.#envio?.envio) this.#envio = null;
    this.#enviado = this.#envio ? mezclar(this.#servidor, this.#envio.parche) : this.#servidor;
    const ahora = mezclar(this.#enviado, porEnviar);
    if (estaVacio(diferencia(antes, ahora))) {
      // Era la confirmación de lo propio: lo que hay en pantalla no se vuelve a dibujar.
      if (this.#enviado === ahora) this.#enviado = antes;
      return;
    }
    this.#actual = ahora;
    this.#fusion = null;
  }

  /**
   * Sigue en otro diagrama: del original a la copia de una propuesta, o de vuelta. Lo que todavía no se
   * guardaba queda por enviar ahí. `desde` es de dónde se cuenta lo que falta: lo último que confirmó el
   * servidor, si no se dice otra cosa.
   */
  mudar(contenido: ContenidoDiagrama, revision: number, desde = this.#servidor) {
    const falta = diferencia(desde, this.#actual);
    this.#envio = null;
    this.#servidor = contenido;
    this.#enviado = contenido;
    this.#revision = revision;
    const ahora = mezclar(contenido, falta);
    // Si se ve igual, lo que hay en pantalla no se vuelve a dibujar.
    if (!estaVacio(diferencia(this.#actual, ahora))) this.#actual = ahora;
    if (estaVacio(diferencia(contenido, this.#actual))) this.#enviado = this.#actual;
    this.#avisar();
  }

  /** Lo de antes ya no se deshace. */
  olvidarPasos() {
    this.#pasado = [];
    this.#futuro = [];
    this.#fusion = null;
    this.#avisar();
  }

  /** Olvida lo que el servidor no aceptó. */
  descartar() {
    this.#envio = null;
    this.#enviado = this.#servidor;
    this.#actual = this.#servidor;
    this.olvidarPasos();
  }

  #resumir(): EstadoDocumento {
    return {
      contenido: this.#actual,
      puedeDeshacer: this.#pasado.length > 0,
      puedeRehacer: this.#futuro.length > 0,
      pendiente: this.#envio !== null || this.#actual !== this.#enviado,
    };
  }

  #avisar() {
    const nuevo = this.#resumir();
    const viejo = this.#estado;
    const claves = Object.keys(nuevo) as (keyof EstadoDocumento)[];
    if (claves.every((k) => nuevo[k] === viejo[k])) return;
    this.#estado = nuevo;
    for (const oyente of this.#oyentes) oyente();
  }
}
