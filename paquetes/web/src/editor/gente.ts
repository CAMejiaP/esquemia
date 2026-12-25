import { type MensajeEnVivo, type Persona, type Presencia, SIN_PRESENCIA } from '@esquemia/nucleo';

type Puntos = Presencia['arrastre'];

/** Cada cuánto se manda el cursor, como mucho. */
const PAUSA = 50;

/**
 * Quién más tiene abierto el diagrama. Va aparte del editor porque los cursores cambian muchas veces
 * por segundo, y solo debe volver a dibujarse lo que los muestra.
 */
export class Gente {
  #todos: Persona[] = [];
  #arrastre: Puntos = {};
  #propia = SIN_PRESENCIA;
  #enviar: ((p: Presencia) => void) | null = null;
  #espera: ReturnType<typeof setTimeout> | null = null;
  readonly #oyentes = new Set<() => void>();

  readonly escuchar = (oyente: () => void) => {
    this.#oyentes.add(oyente);
    return () => {
      this.#oyentes.delete(oyente);
    };
  };

  readonly todos = () => this.#todos;

  /** Dónde va lo que otras personas están arrastrando. */
  readonly arrastre = () => this.#arrastre;

  /** Muestra a los demás el cursor, lo elegido o lo que se arrastra. */
  readonly mostrar = (parte: Partial<Presencia>) => {
    this.#propia = { ...this.#propia, ...parte };
    this.#programar();
  };

  conectar(enviar: (p: Presencia) => void, gente: Persona[]) {
    this.#enviar = enviar;
    this.#poner(gente);
    this.#programar();
  }

  desconectar() {
    this.#enviar = null;
    this.#poner([]);
  }

  recibir(m: Extract<MensajeEnVivo, { tipo: 'llega' | 'sale' | 'presencia' }>) {
    if (m.tipo === 'llega') {
      this.#poner([...this.#todos, m.persona]);
      // Quien llega todavía no sabe dónde está esta persona.
      this.#programar();
    } else if (m.tipo === 'sale') {
      this.#poner(this.#todos.filter((p) => p.conexion !== m.conexion));
    } else {
      const { tipo: _, ...presencia } = m;
      this.#poner(this.#todos.map((p) => (p.conexion === m.conexion ? { ...p, ...presencia } : p)));
    }
  }

  #poner(todos: Persona[]) {
    this.#todos = todos;
    const arrastre = Object.assign({}, ...todos.map((p) => p.arrastre)) as Puntos;
    if (JSON.stringify(arrastre) !== JSON.stringify(this.#arrastre)) this.#arrastre = arrastre;
    for (const oyente of this.#oyentes) oyente();
  }

  #programar() {
    // A solas no hay a quién mostrarle nada.
    if (this.#espera || !this.#todos.length) return;
    this.#espera = setTimeout(() => {
      this.#espera = null;
      if (this.#todos.length) this.#enviar?.(this.#propia);
    }, PAUSA);
  }
}
