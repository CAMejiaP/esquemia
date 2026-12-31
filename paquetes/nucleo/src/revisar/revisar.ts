import { explicarFallo, type FalloExplicado } from '../codigo/fallos.ts';
import { lineaEn, piezasDeCodigo } from '../codigo/piezas.ts';
import type { ContenidoDiagrama, Objeto } from '../diagrama.ts';
import { tr } from '../idioma.ts';
import { ErrorLectura } from '../importar/lexico.ts';
import type { Problema } from '../problema.ts';
import { enCodigo } from '../revision-objetos.ts';
import type { FalloSintaxis, LecturaCodigo } from './modelo.ts';
import { revisarTuberia } from './mongo.ts';
import { type DeFuera, type MotorRevisado, revisarModelo } from './reglas.ts';

/** Un error encontrado sin ejecutar. */
export interface Revisado {
  linea: number;
  que: string;
  como: string;
  /** Con las palabras del analizador, o las que usaría el motor. */
  dijo?: string;
  arreglo?: Problema['arreglo'];
}

/** `pendiente` es que no se pudo mirar: por un error de antes, o porque no hay nada que leer. */
type Parte = 'bien' | 'mal' | 'pendiente';

export interface Revision {
  sintaxis: Parte;
  nombres: Parte;
  errores: Revisado[];
  /** Lo que usa y no está en el diagrama. */
  fuera: DeFuera[];
}

/** Las palabras del analizador, en la forma en que las dice el motor, para explicarlas igual. */
function comoElMotor(motor: MotorRevisado, x: FalloSintaxis, palabra: string): string {
  const { mensaje } = x;
  if (motor === 'oracle') {
    return /^token recognition error/i.test(mensaje) && /at: '['"]/.test(mensaje)
      ? 'ORA-01756: quoted string not properly terminated'
      : `PLS-00103: Encountered the symbol "${palabra || 'end-of-file'}"`;
  }
  if (/did not find a closing quotation mark/i.test(mensaje)) return 'Unclosed quotation mark';
  if (/Unexpected end of file/i.test(mensaje)) return `Incorrect syntax near '${palabra}'.`;
  const [, cerca] = /but encountered (\S+) instead/i.exec(mensaje) ?? [];
  if (cerca) return `Incorrect syntax near '${cerca}'.`;
  return mensaje.replace(/is not valid in views/i, 'is invalid in views');
}

/**
 * Explica un error de sintaxis. El analizador se queja donde ya no puede seguir, que suele ser unas
 * palabras después de lo que está mal: si ahí no se ve nada, se mira lo de antes.
 */
function explicarSintaxis(
  motor: MotorRevisado,
  c: ContenidoDiagrama,
  o: Objeto,
  x: FalloSintaxis,
): FalloExplicado | null {
  const { sql } = o;
  const piezas = piezasDeCodigo(motor, sql);
  const desde = x.desde ?? sql.length;
  const siguiente = piezas.findIndex((p) => p.hasta > desde);
  const donde = siguiente < 0 ? piezas.length - 1 : siguiente;
  const escrita = (i: number) => {
    const p = piezas[i];
    return p ? sql.slice(p.desde, p.hasta).replace(/^['"]|['"]$/g, '') : '';
  };
  const explicar = (mensaje: string, linea: number) =>
    explicarFallo(motor, c, o, { fase: 'objeto', mensaje, linea });
  const primera = explicar(comoElMotor(motor, x, escrita(donde)), x.linea);
  if (primera && !generica(primera)) return primera;
  for (let i = donde - 1; i >= Math.max(0, donde - ATRAS); i--) {
    const cerca = escrita(i);
    const otra = explicar(
      motor === 'oracle'
        ? `PLS-00103: Encountered the symbol "${cerca}"`
        : `Incorrect syntax near '${cerca}'.`,
      lineaEn(sql, piezas[i]?.desde ?? 0),
    );
    if (otra && !generica(otra)) return otra;
  }
  return primera;
}

/** Cuántas palabras antes se mira. */
const ATRAS = 6;
/** Lo que se dice cuando no se reconoce nada. */
const generica = ({ que }: FalloExplicado) => {
  const [antes = '', despues = ''] = tr('El motor no entendió lo que hay en «{palabra}»', {
    palabra: '\0',
  }).split('\0');
  return que.startsWith(antes) && que.endsWith(despues);
};

/** Lo que dice de un objeto quien lo leyó sin ejecutarlo. */
export function revisarLectura(
  motor: MotorRevisado,
  c: ContenidoDiagrama,
  o: Objeto,
  lectura: LecturaCodigo,
): Revision {
  // Después del primero, los demás suelen ser consecuencia suya.
  const [primero] = lectura.errores;
  if (primero) {
    const x = explicarSintaxis(motor, c, o, primero);
    const linea = x?.linea ?? primero.linea;
    return {
      sintaxis: 'mal',
      nombres: 'pendiente',
      fuera: [],
      errores: [
        {
          linea,
          que: x?.que ?? tr('El analizador no entendió esta línea'),
          como: x?.como ?? tr('Mira esta línea y el final de la anterior.'),
          dijo: primero.mensaje,
          ...(x?.arreglo && { arreglo: x.arreglo }),
        },
      ],
    };
  }
  if (!lectura.modelo) {
    return { sintaxis: 'pendiente', nombres: 'pendiente', fuera: [], errores: [] };
  }
  const { hallazgos, fuera } = revisarModelo(motor, c, o, lectura.modelo);
  const errores: Revisado[] = [];
  for (const h of hallazgos) {
    const linea = lineaEn(o.sql, h.desde);
    const x = explicarFallo(motor, c, o, { fase: 'objeto', mensaje: h.mensaje, linea });
    errores.push({
      linea: x?.linea ?? linea,
      que: x?.que ?? tr('El motor no aceptaría esta línea'),
      como: x?.como ?? tr('Es una regla del motor. Abajo está con sus palabras.'),
      dijo: h.mensaje,
      ...(x?.arreglo && { arreglo: x.arreglo }),
    });
  }
  return {
    sintaxis: 'bien',
    nombres: errores.length ? 'mal' : 'bien',
    fuera,
    errores: unicos(errores),
  };
}

/** Los pasos de una vista de MongoDB. No hace falta descargar nada más. */
export function revisarMongo(o: Objeto): Revision {
  const { sql } = o;
  if (!piezasDeCodigo('mysql', sql).length) {
    return { sintaxis: 'pendiente', nombres: 'pendiente', fuera: [], errores: [] };
  }
  try {
    const errores = revisarTuberia(sql).map(
      ({ desde, hasta, que, como, cambio }): Revisado => ({
        linea: lineaEn(sql, desde),
        que,
        como,
        ...(cambio && {
          arreglo: {
            etiqueta: tr('Cambiar por {nombre}', { nombre: cambio }),
            aplicar: enCodigo(o, { desde, hasta }, citado(sql.slice(desde, hasta), cambio)),
          },
        }),
      }),
    );
    return { sintaxis: 'bien', nombres: errores.length ? 'mal' : 'bien', fuera: [], errores };
  } catch (e) {
    if (!(e instanceof ErrorLectura)) throw e;
    return {
      sintaxis: 'mal',
      nombres: 'pendiente',
      fuera: [],
      errores: [
        {
          linea: lineaEn(sql, e.posicion),
          que: e.message,
          como: tr('Mira esta línea y el final de la anterior.'),
        },
      ],
    };
  }
}

/** Con las comillas que ya tenía. */
const citado = (antes: string, nuevo: string) => {
  const [, comilla = ''] = /^(['"])/.exec(antes) ?? [];
  return comilla + nuevo + comilla;
};

/** Dos reglas pueden decir lo mismo de una línea. */
const unicos = (lista: Revisado[]) =>
  lista
    .filter((x, i) => lista.findIndex((y) => y.linea === x.linea && y.que === x.que) === i)
    .sort((a, b) => a.linea - b.linea);
