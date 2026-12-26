export const MAXIMO_SCRIPT = 20 * 1024 * 1024;

/** Junta las sentencias que describen la base, sin dejar que ocupen toda la memoria. */
export class Redactor {
  private readonly partes: string[] = [];
  private largo = 0;

  poner(...sentencias: string[]) {
    for (const x of sentencias) {
      this.largo += x.length + 2;
      if (this.largo > MAXIMO_SCRIPT) throw new DemasiadoGrande();
      this.partes.push(x);
    }
  }

  get texto(): string {
    return `${this.partes.join('\n')}\n`;
  }
}

export class DemasiadoGrande extends Error {}

/** Las filas de una misma tabla juntas, en el orden en que llegaron. */
export const porTabla = <T extends { tabla: string }>(filas: T[]) =>
  Map.groupBy(filas, (f) => f.tabla);
