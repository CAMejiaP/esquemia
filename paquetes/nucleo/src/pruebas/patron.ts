/**
 * Comprueba un texto contra el patrón que alguien escribió en el diagrama. `RegExp` prueba los
 * caminos uno por uno, y con un patrón como `(a+)+$` pueden ser tantos que no termina. Aquí se
 * avanzan todos a la vez, así que tarda siempre poco.
 */

type Paso =
  { letra: (x: string) => boolean } | { va: number[] } | { donde: 'inicio' | 'fin' } | 'listo';
type Pieza = (pasos: Paso[]) => void;

/** Un patrón con repeticiones anidadas, como `((a{99}){99}){99}`, ocuparía demasiado. */
const MAXIMO_PASOS = 5000;
const SIN_FIN = Infinity;

class NoSeAdmite extends Error {}

const CLASE = /\[(?:[^\]\\]|\\[\s\S])*\]/uy;
const ESCAPE =
  /\\(?:[dDwWsS]|[pP]\{[^}]*\}|u\{[^}]*\}|u[0-9a-f]{4}|x[0-9a-f]{2}|c[a-z]|[^a-z1-9])/iuy;
const SIMPLE = /\\[fnrtv0]/y;
const VECES = /(?:([*+?])|\{(\d+)(,?)(\d*)\})\??/y;
const GRUPO = /\((?:\?:|\?<[^=!>][^>]*>|(?!\?))/y;

function agregar(pasos: Paso[], paso: Paso): number {
  if (pasos.length >= MAXIMO_PASOS) throw new NoSeAdmite();
  return pasos.push(paso) - 1;
}

function leer(patron: string): Pieza {
  let i = 0;
  const tomar = (forma: RegExp) => {
    forma.lastIndex = i;
    const m = forma.exec(patron);
    if (m) i = forma.lastIndex;
    return m;
  };

  const opciones = (): Pieza => {
    const todas = [seguidas()];
    while (patron[i] === '|') {
      i++;
      todas.push(seguidas());
    }
    if (todas.length === 1) return todas[0] as Pieza;
    return (pasos) => {
      const va: number[] = [];
      agregar(pasos, { va });
      const salidas = todas.map((una) => {
        va.push(pasos.length);
        una(pasos);
        const salida: number[] = [];
        agregar(pasos, { va: salida });
        return salida;
      });
      for (const s of salidas) s.push(pasos.length);
    };
  };

  const seguidas = (): Pieza => {
    const todas: Pieza[] = [];
    while (i < patron.length && patron[i] !== '|' && patron[i] !== ')') todas.push(repetida());
    return (pasos) => {
      for (const una of todas) una(pasos);
    };
  };

  const repetida = (): Pieza => {
    const una = suelta();
    const m = tomar(VECES);
    if (!m) return una;
    const [, signo, desde, coma, hasta] = m;
    const minimo = signo ? Number(signo === '+') : Number(desde);
    const maximo = signo
      ? signo === '?'
        ? 1
        : SIN_FIN
      : hasta
        ? Number(hasta)
        : coma
          ? SIN_FIN
          : minimo;
    if (Math.max(minimo, maximo === SIN_FIN ? 0 : maximo) > MAXIMO_PASOS) throw new NoSeAdmite();
    return (pasos) => {
      for (let n = 0; n < minimo; n++) {
        // Cada vuelta cuenta, aunque repita algo vacío.
        agregar(pasos, { va: [pasos.length + 1] });
        una(pasos);
      }
      if (maximo === SIN_FIN) {
        const va: number[] = [];
        const vuelta = agregar(pasos, { va });
        va.push(pasos.length);
        una(pasos);
        agregar(pasos, { va: [vuelta] });
        va.push(pasos.length);
        return;
      }
      const salidas: number[][] = [];
      for (let n = minimo; n < maximo; n++) {
        const va: number[] = [];
        agregar(pasos, { va });
        va.push(pasos.length);
        una(pasos);
        salidas.push(va);
      }
      for (const va of salidas) va.push(pasos.length);
    };
  };

  const suelta = (): Pieza => {
    if (tomar(GRUPO)) {
      const adentro = opciones();
      i++;
      return adentro;
    }
    const letra = patron[i] as string;
    if (letra === '^' || letra === '$') {
      i++;
      const donde = letra === '^' ? 'inicio' : 'fin';
      return (pasos) => void agregar(pasos, { donde });
    }
    const conFormas = tomar(CLASE) ?? tomar(SIMPLE) ?? tomar(ESCAPE);
    if (conFormas || letra === '.') {
      if (!conFormas) i++;
      const forma = new RegExp(`^${conFormas?.[0] ?? '.'}$`, 'u');
      return (pasos) => void agregar(pasos, { letra: (x) => forma.test(x) });
    }
    // Lo que mira alrededor, o repite lo que ya salió, no se puede avanzar así.
    if (letra === '(' || letra === '\\') throw new NoSeAdmite();
    const suya = String.fromCodePoint(patron.codePointAt(i) as number);
    i += suya.length;
    return (pasos) => void agregar(pasos, { letra: (x) => x === suya });
  };

  return opciones();
}

/** Dice si un texto lo cumple. Nulo si el patrón no es válido o no se puede comprobar sin riesgo. */
export function comprobadorDe(patron: string): ((texto: string) => boolean) | null {
  const pasos: Paso[] = [];
  try {
    new RegExp(patron, 'u');
    leer(patron)(pasos);
    agregar(pasos, 'listo');
  } catch {
    return null;
  }
  return (texto) => {
    const letras = [...texto];
    let ahora = new Set<number>();
    for (let i = 0; i <= letras.length; i++) {
      // Lo que se cumple puede empezar en cualquier parte.
      const llegan = new Set<number>();
      const porVer = [...ahora, 0];
      while (porVer.length) {
        const cual = porVer.pop() as number;
        if (llegan.has(cual)) continue;
        llegan.add(cual);
        const paso = pasos[cual] as Paso;
        if (paso === 'listo') return true;
        if ('va' in paso) porVer.push(...paso.va);
        else if ('donde' in paso && i === (paso.donde === 'inicio' ? 0 : letras.length)) {
          porVer.push(cual + 1);
        }
      }
      ahora = new Set();
      for (const cual of llegan) {
        const paso = pasos[cual] as Paso;
        if (i < letras.length && typeof paso === 'object' && 'letra' in paso) {
          if (paso.letra(letras[i] as string)) ahora.add(cual + 1);
        }
      }
    }
    return false;
  };
}
