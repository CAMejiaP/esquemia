import { tr } from '../idioma.ts';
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

  /** Otro lector en el mismo sitio, para mirar más adelante sin avanzar este. */
  copia(): Lector {
    return new Lector(this.script, this.piezas.slice(this.i));
  }

  get fin(): boolean {
    return this.i >= this.piezas.length;
  }

  /** Dónde está ahora, para poder decir la línea de un aviso. */
  get posicion(): number {
    return (this.piezas[this.i] ?? this.piezas.at(-1))?.desde ?? 0;
  }

  /** Dónde termina lo último que se leyó. */
  get anterior(): number {
    return this.piezas[this.i - 1]?.hasta ?? this.posicion;
  }

  ver(adelante = 0): Pieza | undefined {
    return this.piezas[this.i + adelante];
  }

  avanzar(): Pieza {
    const pieza = this.piezas[this.i++];
    if (!pieza) throw new ErrorLectura(tr('Falta algo al final'), this.posicion);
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
      throw new ErrorLectura(tr('Falta un nombre'), this.posicion);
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
    if (!this.signo('(')) throw new ErrorLectura(tr('Falta un paréntesis'), inicio);
    const desde = this.i;
    let nivel = 1;
    while (nivel) {
      if (this.fin) throw new ErrorLectura(tr('Hay un paréntesis sin cerrar'), inicio);
      if (this.esSigno('(')) nivel++;
      if (this.esSigno(')')) nivel--;
      this.i++;
    }
    return new Lector(this.script, this.piezas.slice(desde, this.i - 1));
  }

  /** Pasa todo hasta una de estas palabras, que esté fuera de paréntesis, y lo devuelve aparte. */
  hasta(palabras: string[]): Lector {
    const desde = this.i;
    do {
      if (this.esSigno('(')) this.grupo();
      else this.avanzar();
    } while (!this.fin && !palabras.includes(this.palabra()));
    return new Lector(this.script, this.piezas.slice(desde, this.i));
  }

  /** Un valor suelto, con su signo o el prefijo de un texto: `-1`, `N'a'`, `X'ff'`. */
  valor(): Lector {
    const desde = this.i;
    this.signo('-') || this.signo('+');
    const prefijo = this.avanzar().clase === 'palabra' && this.ver()?.clase === 'texto';
    if (prefijo) this.avanzar();
    return new Lector(this.script, this.piezas.slice(desde, this.i));
  }

  /** Lo que queda, separado por las comas que no están entre paréntesis ni corchetes. */
  partes(): Lector[] {
    const partes: Pieza[][] = [[]];
    let corchetes = 0;
    while (!this.fin) {
      if (this.esSigno('[')) corchetes++;
      if (this.esSigno(']')) corchetes--;
      if (!corchetes && this.signo(',')) partes.push([]);
      else {
        const desde = this.i;
        if (this.esSigno('(')) this.grupo();
        else this.i++;
        // Una condición puede traer miles de piezas, más de las que admite una sola llamada.
        for (const pieza of this.piezas.slice(desde, this.i)) partes.at(-1)?.push(pieza);
      }
    }
    return partes.filter((p) => p.length).map((p) => new Lector(this.script, p));
  }

  /**
   * Lo que queda, tal como está escrito, sin comentarios ni los paréntesis que lo encierran entero.
   * Los textos `E'…'` y `$$…$$` de PostgreSQL pasan a tener comillas normales.
   */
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
    let texto = '';
    let hasta = this.piezas[primera]?.desde ?? 0;
    for (const pieza of this.piezas.slice(primera, ultima + 1)) {
      const antes = this.script.slice(hasta, pieza.desde);
      const escrito = this.script.slice(pieza.desde, pieza.hasta);
      const especial = pieza.clase === 'texto' && /^[e$]/i.test(escrito);
      texto += antes.trim() ? ' ' : antes;
      texto += especial ? `'${pieza.valor.replaceAll("'", "''")}'` : escrito;
      hasta = pieza.hasta;
    }
    return texto;
  }
}
