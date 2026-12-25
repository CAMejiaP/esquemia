import { ErrorLectura, type Pieza } from './lexico.ts';

/** Avanza por las piezas de una sentencia, o de una parte de ella. */
export class Lector {
  readonly script: string;
  private readonly piezas: Pieza[];
  private i = 0;

  constructor(script: string, piezas: Pieza[]) {
    this.script = script;
    this.piezas = piezas;
  }

  get fin(): boolean {
    return this.i >= this.piezas.length;
  }

  /** Dónde está ahora, para poder decir la línea de un aviso. */
  get posicion(): number {
    return (this.piezas[this.i] ?? this.piezas.at(-1))?.desde ?? 0;
  }

  ver(adelante = 0): Pieza | undefined {
    return this.piezas[this.i + adelante];
  }

  avanzar(): Pieza {
    const pieza = this.piezas[this.i++];
    if (!pieza) throw new ErrorLectura('Falta algo al final', this.posicion);
    return pieza;
  }

  /** La palabra de SQL que sigue, en mayúsculas. Vacía si lo que sigue no es una palabra. */
  palabra(adelante = 0): string {
    const pieza = this.ver(adelante);
    return pieza?.clase === 'palabra' ? pieza.valor.toUpperCase() : '';
  }

  /** Si lo que sigue son estas palabras, las pasa. */
  tomar(...palabras: string[]): boolean {
    if (!palabras.every((p, n) => this.palabra(n) === p)) return false;
    this.i += palabras.length;
    return true;
  }

  /** Pasa la palabra que siga, si es una de estas. */
  una(...palabras: string[]): string {
    const palabra = this.palabra();
    if (!palabras.includes(palabra)) return '';
    this.i++;
    return palabra;
  }

  esSigno(valor: string, adelante = 0): boolean {
    const pieza = this.ver(adelante);
    return pieza?.clase === 'signo' && pieza.valor === valor;
  }

  signo(valor: string): boolean {
    if (!this.esSigno(valor)) return false;
    this.i++;
    return true;
  }

  nombre(): string {
    const pieza = this.ver();
    const comillas = pieza?.clase === 'texto' && this.script[pieza.desde] === '"';
    if (pieza?.clase !== 'nombre' && pieza?.clase !== 'palabra' && !comillas) {
      throw new ErrorLectura('Falta un nombre', this.posicion);
    }
    this.i++;
    return pieza.valor;
  }

  /** De `base.tabla`, la tabla. */
  nombreTabla(): string {
    let nombre = this.nombre();
    while (this.signo('.')) nombre = this.nombre();
    return nombre;
  }

  /** Lo que hay entre los paréntesis que siguen. */
  grupo(): Lector {
    const inicio = this.posicion;
    if (!this.signo('(')) throw new ErrorLectura('Falta un paréntesis', inicio);
    const desde = this.i;
    let nivel = 1;
    while (nivel) {
      if (this.fin) throw new ErrorLectura('Hay un paréntesis sin cerrar', inicio);
      if (this.esSigno('(')) nivel++;
      if (this.esSigno(')')) nivel--;
      this.i++;
    }
    return new Lector(this.script, this.piezas.slice(desde, this.i - 1));
  }

  /** Lo que queda, separado por las comas que no están entre paréntesis. */
  partes(): Lector[] {
    const partes: Pieza[][] = [[]];
    while (!this.fin) {
      if (this.signo(',')) partes.push([]);
      else {
        const desde = this.i;
        if (this.esSigno('(')) this.grupo();
        else this.i++;
        partes.at(-1)?.push(...this.piezas.slice(desde, this.i));
      }
    }
    return partes.filter((p) => p.length).map((p) => new Lector(this.script, p));
  }

  /** Lo que queda, tal como está escrito, sin los paréntesis que lo encierran entero. */
  expresion(): string {
    const cierres = new Map<number, number>();
    const abiertos: number[] = [];
    for (let i = this.i; i < this.piezas.length; i++) {
      const pieza = this.piezas[i];
      if (pieza?.clase !== 'signo') continue;
      if (pieza.valor === '(') abiertos.push(i);
      const abre = pieza.valor === ')' ? abiertos.pop() : undefined;
      if (abre !== undefined) cierres.set(abre, i);
    }
    let primera = this.i;
    let ultima = this.piezas.length - 1;
    while (primera < ultima && cierres.get(primera) === ultima) {
      primera++;
      ultima--;
    }
    const desde = this.piezas[primera]?.desde ?? 0;
    return primera > ultima ? '' : this.script.slice(desde, this.piezas[ultima]?.hasta);
  }
}
