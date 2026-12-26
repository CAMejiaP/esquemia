import { nombreEscrito, parecido } from './codigo/palabras.ts';
import { expresionCerradaComun } from './defecto-comun.ts';
import type { ClaseObjeto, ContenidoDiagrama, Objeto } from './diagrama.ts';
import { tr } from './idioma.ts';
import { ErrorLectura, type Pieza, saltarBlancos } from './importar/lexico.ts';
import { LEXICOS } from './importar/lexicos.ts';
import { type Motor, nombreMotor } from './motor.ts';
import { expresionCerrada } from './mysql.ts';
import { cabeceraDe, cambiarObjeto, clasesDe, partesDe, sinPuntoYComa, sqlDe } from './objetos.ts';
import { expresionCerradaPostgres } from './postgres.ts';
import { type Problema, repetidos } from './problema.ts';
import type { MotorSql } from './tipos.ts';
import { leerTuberia } from './tuberia.ts';
import { analizar } from './uso.ts';
import { admiteResumen, columnasDe, EN_SQL, tablasDeVista, unionesDe } from './vistas.ts';

const CERRADA: Record<MotorSql, (expresion: string) => boolean> = {
  mysql: expresionCerrada,
  mariadb: expresionCerrada,
  postgresql: expresionCerradaPostgres,
  sqlite: (x) => expresionCerradaComun(x, 'todas'),
  sqlserver: (x) => expresionCerradaComun(x, 'todas'),
  oracle: (x) => expresionCerradaComun(x, 'dobles'),
};

const LARGO: Partial<Record<Motor, number>> = {
  mysql: 64,
  mariadb: 64,
  postgresql: 63,
  sqlserver: 128,
  oracle: 128,
};
/** En estos el límite es de bytes. */
const EN_BYTES: Motor[] = ['postgresql', 'oracle'];

/** Lo que puede acompañar a un trigger de PostgreSQL, además de su función. */
const ACOMPANA = new Set(['CREATE', 'COMMENT', 'GRANT', 'REVOKE']);

const lineaDe = (texto: string, posicion: number) => texto.slice(0, posicion).split('\n').length;

function abreLinea(sql: string, i: number): boolean {
  let j = i - 1;
  while (j >= 0 && sql[j] !== '\n' && /\s/.test(sql[j] as string)) j--;
  return j < 0 || sql[j] === '\n';
}

/** Lo que el lector se saltó sin ser un blanco, un comentario ni un punto y coma. */
function saltado(motor: MotorSql, sql: string, piezas: Pieza[]): string | null {
  let i = 0;
  for (const { desde, hasta } of [...piezas, { desde: sql.length, hasta: sql.length }]) {
    for (;;) {
      i = saltarBlancos(sql, i, LEXICOS[motor]);
      if (i >= desde) break;
      if (sql[i] !== ';') return /^(?:\w+|.)/u.exec(sql.slice(i))?.[0] ?? null;
      i++;
    }
    i = hasta;
  }
  return null;
}

/**
 * Órdenes que no son de SQL sino del programa que ejecuta el script. Algunas abren una terminal, así
 * que un diagrama compartido no debe poder traerlas.
 */
function ordenDelCliente(motor: MotorSql, sql: string, partes: Pieza[][]): string | null {
  const piezas = partes.flat();
  const suelta = saltado(motor, sql, piezas);
  if (suelta) return suelta;
  if (motor === 'mysql' || motor === 'mariadb') {
    // Cambiar el delimitador dentro del texto dejaría lo que sigue suelto, como otra orden.
    return (
      piezas.find((p) =>
        p.clase === 'palabra'
          ? /^delimiter$/i.test(p.valor)
          : p.clase === 'signo' && p.valor === '\\',
      )?.valor ?? null
    );
  }
  // psql obedece una barra en cualquier parte fuera de un texto, no solo al empezar la línea.
  if (motor === 'postgresql') {
    const barra = piezas.find((p) => p.clase === 'signo' && p.valor === '\\');
    return barra ? (/^\\\S*/.exec(sql.slice(barra.desde))?.[0] ?? '\\') : null;
  }
  if (motor === 'sqlite') {
    const punto = piezas.find(
      (p) => p.clase === 'signo' && p.valor === '.' && abreLinea(sql, p.desde),
    );
    return punto ? (/^\.\s*\w*/.exec(sql.slice(punto.desde))?.[0] ?? '.') : null;
  }
  if (motor === 'sqlserver') {
    const linea = /^[ \t]*(:[a-z!]+|!!|GO(?=[ \t]*(?:\d+[ \t]*)?(?:;|--|$)))/im.exec(sql)?.[1];
    return linea ?? (sql.includes('$(') ? '$(' : null);
  }
  if (motor === 'oracle')
    return /^[ \t]*([@#]|\/(?=[ \t]*$)|\.(?=[ \t]*$))/m.exec(sql)?.[1] ?? null;
  return null;
}

/** SQL*Plus da por terminada una vista en un `;` a fin de línea o en una línea vacía. */
function cortaSqlplus(o: Objeto, piezas: Pieza[]): number {
  if (o.clase !== 'vista') return 0;
  const vacia = piezas.find((p) => /\n[ \t\r]*\n/.test(o.sql.slice(p.desde, p.hasta)));
  const lineas = sinPuntoYComa('oracle', o.sql, piezas.at(-1)?.hasta ?? 0).split('\n');
  return vacia ? lineaDe(o.sql, vacia.desde) : lineas.findIndex((x) => /;\s*$/.test(x)) + 1;
}

function revisarTexto(motor: MotorSql, o: Objeto): string | null {
  let partes: Pieza[][];
  try {
    partes = partesDe(motor, o.sql);
  } catch (e) {
    if (!(e instanceof ErrorLectura)) throw e;
    return tr('{mensaje}, en la línea {linea}', {
      mensaje: e.message,
      linea: lineaDe(o.sql, e.posicion),
    });
  }
  const orden = ordenDelCliente(motor, o.sql, partes);
  if (orden) {
    return tr('{orden} es una orden del programa que ejecuta el script, y no puede ir aquí', {
      orden,
    });
  }
  const suya = partes.findIndex((p) => cabeceraDe(p)?.clase === o.clase);
  if (suya < 0) {
    return tr('debe empezar con CREATE {clase} y su nombre', {
      clase: { vista: 'VIEW', funcion: 'FUNCTION', procedimiento: 'PROCEDURE', trigger: 'TRIGGER' }[
        o.clase
      ],
    });
  }
  const demas = partes.filter((_, i) => i !== suya);
  const sobra =
    motor === 'postgresql'
      ? demas.find((p) => {
          const primera = p[0]?.valor.toUpperCase() ?? '';
          return !ACOMPANA.has(primera) || (primera === 'CREATE' && !cabeceraDe(p));
        })
      : demas[0];
  const corte = motor === 'oracle' && !sobra ? cortaSqlplus(o, partes.flat()) : 0;
  if (corte) {
    return tr(
      'SQL*Plus la cortaría en la línea {linea}, por un punto y coma al final o una línea vacía',
      {
        linea: corte,
      },
    );
  }
  return sobra
    ? tr('tiene otra sentencia en la línea {linea}: escribe un solo objeto', {
        linea: lineaDe(o.sql, sobra[0]?.desde ?? 0),
      })
    : null;
}

function revisarArmado(motor: Motor, c: ContenidoDiagrama, o: Objeto): Problema[] {
  const { armado } = o;
  if (!armado) return [];
  const problema = (mensaje: string, arreglo?: Problema['arreglo']): Problema => ({
    nivel: 'error',
    objeto: o.id,
    mensaje: `${o.nombre || tr('Sin nombre')}: ${mensaje}.`,
    ...(arreglo && { arreglo }),
  });
  if (!tablasDeVista(c, armado).length) {
    return [problema(tr('la tabla de la que lee ya no está en el diagrama'))];
  }
  const problemas: Problema[] = [];
  const uniones = new Set(unionesDe(c, armado).map((u) => u.relacion.id));
  const columnas = columnasDe(c, armado);
  const ids = new Set(columnas.map((x) => x.id));
  if (uniones.size < armado.uniones.length || ids.size < armado.campos.length) {
    problemas.push(
      problema(tr('usa tablas o campos que ya no están en el diagrama'), {
        etiqueta: tr('Quitarlos de la vista'),
        aplicar: (x) =>
          cambiarObjeto(x, o.id, (v) => ({
            ...v,
            armado: {
              ...armado,
              uniones: armado.uniones.filter((u) => uniones.has(u.id)),
              campos: armado.campos.filter((y) => ids.has(y.id)),
            },
          })),
      }),
    );
  }
  if (!columnas.length) problemas.push(problema(tr('elige al menos un campo')));
  for (const x of repetidos(columnas, (y) => y.nombre.toLowerCase())) {
    problemas.push(
      problema(
        tr('dos columnas se llaman {nombre}: ponle otro nombre a una', { nombre: x.nombre }),
      ),
    );
  }
  const conResumen = columnas.some((x) => x.resumen);
  for (const { campo, tabla, resumen } of columnas) {
    if (!conResumen || admiteResumen(motor, campo, resumen ?? 'agrupar')) continue;
    const datos = {
      campo: `${tabla.nombre}.${campo.nombre}`,
      tipo: campo.tipo,
      motor: nombreMotor(motor),
    };
    problemas.push(
      problema(
        resumen
          ? tr('{motor} no admite {funcion} con {campo}, que es {tipo}', {
              ...datos,
              funcion: EN_SQL[resumen],
            })
          : tr(
              '{motor} no puede agrupar por {campo}, que es {tipo}: quítalo o quita los resúmenes',
              {
                ...datos,
              },
            ),
      ),
    );
  }
  if (motor === 'mongodb') {
    const malo = columnas.find((x) => !x.nombre || /^\$|[.\0]/.test(x.nombre));
    if (malo) {
      problemas.push(
        problema(
          tr('{nombre} no puede llevar puntos ni empezar con $', { nombre: malo.nombre || '«»' }),
        ),
      );
    }
  } else if (armado.donde.trim() && !CERRADA[motor](armado.donde)) {
    problemas.push(problema(tr('la condición no está bien cerrada')));
  }
  return problemas;
}

/** Dos objetos chocan si se llaman igual y comparten este espacio. Nulo si pueden repetirse. */
function espacio(motor: Motor, clase: ClaseObjeto): string | null {
  if (motor === 'sqlserver') return 'tabla';
  if (motor === 'oracle') return clase === 'trigger' ? clase : 'tabla';
  if (clase === 'vista') return 'tabla';
  // En PostgreSQL hay funciones con el mismo nombre y otros parámetros, y cada tabla tiene sus triggers.
  return motor === 'postgresql' ? null : clase;
}

/** Lo que nombra y ya no está. Son avisos: hay nombres que solo conoce la base. */
function revisarUso(motor: MotorSql, c: ContenidoDiagrama, o: Objeto): Problema[] {
  const { rotos, ajenas } = analizar(motor, c, o);
  const vistos = new Set<string>();
  const tablas = c.tablas.map((t) => t.nombre);
  const campos = (tabla: string) =>
    c.tablas.find((t) => t.nombre === tabla)?.campos.map((x) => x.nombre) ?? [];
  const vistas = (c.objetos ?? []).filter((x) => x.clase === 'vista').map((x) => x.nombre);
  return [
    ...rotos.map((x) => ({
      ...x,
      mensaje: tr('{tabla} no tiene {campo}', { tabla: x.tabla, campo: x.campo }),
      otro: parecido(x.campo, campos(x.tabla)),
    })),
    ...ajenas.map((x) => ({
      ...x,
      mensaje: tr('{tabla} no está en el diagrama', { tabla: x.nombre }),
      otro: parecido(x.nombre, [...tablas, ...vistas]),
    })),
  ].flatMap(({ linea, mensaje, otro, desde, hasta }): Problema[] => {
    if (vistos.has(mensaje)) return [];
    vistos.add(mensaje);
    const texto = tr('{mensaje}, en la línea {linea}', { mensaje, linea });
    return [
      {
        nivel: 'aviso',
        objeto: o.id,
        linea,
        mensaje: `${o.nombre}: ${texto}.`,
        ...(otro && {
          arreglo: {
            etiqueta: tr('Cambiar por {nombre}', { nombre: otro }),
            aplicar: enCodigo(o, { desde, hasta }, nombreEscrito(motor, otro)),
          },
        }),
      },
    ];
  });
}

/** Cambia un trozo del código de un objeto, si sigue siendo el que se leyó. */
export const enCodigo =
  (o: Objeto, { desde, hasta }: { desde: number; hasta: number }, texto: string) =>
  (c: ContenidoDiagrama): ContenidoDiagrama =>
    cambiarObjeto(c, o.id, (x) =>
      x.sql === o.sql ? { ...x, sql: x.sql.slice(0, desde) + texto + x.sql.slice(hasta) } : x,
    );

/** Busca lo que haría fallar la parte del script que crea vistas, funciones y lo demás. */
export function revisarObjetos(motor: Motor, c: ContenidoDiagrama): Problema[] {
  const objetos = c.objetos ?? [];
  if (!objetos.length) return [];
  const problemas: Problema[] = [];
  const ofrece = clasesDe(motor);
  const tablas = new Set(c.tablas.map((t) => t.nombre.toLowerCase()));
  const vistos = new Set<string>();
  for (const o of objetos) {
    const nombre = o.nombre.trim() || tr('Sin nombre');
    const error = (mensaje: string) =>
      problemas.push({ nivel: 'error', objeto: o.id, mensaje: `${nombre}: ${mensaje}.` });
    if (!ofrece.includes(o.clase)) {
      error(tr('{motor} no tiene este tipo de objeto', { motor: nombreMotor(motor) }));
      continue;
    }
    if (!o.nombre.trim()) {
      error(tr('le falta el nombre'));
      continue;
    }
    if (/[\r\n\0]/.test(o.nombre)) error(tr('el nombre no puede tener saltos de línea'));
    const largo = EN_BYTES.includes(motor)
      ? new TextEncoder().encode(o.nombre).length
      : [...o.nombre].length;
    const maximo = LARGO[motor];
    if (maximo && largo > maximo) {
      error(tr('el nombre es demasiado largo: caben {maximo} letras', { maximo }));
    }
    if (motor === 'mongodb' && (/[$\0]/.test(o.nombre) || o.nombre.startsWith('system.'))) {
      error(tr('el nombre no puede llevar $ ni empezar con system.'));
    }
    const donde = espacio(motor, o.clase);
    if (donde) {
      const clave = `${donde}:${o.nombre.toLowerCase()}`;
      if (vistos.has(clave) || (donde === 'tabla' && tablas.has(o.nombre.toLowerCase()))) {
        error(tr('otra cosa del diagrama ya se llama así'));
      }
      vistos.add(clave);
    }
    if (o.armado) {
      const suyos = revisarArmado(motor, c, o);
      problemas.push(...suyos);
      // La condición y los alias son texto libre: se miran como los de una vista escrita a mano.
      if (!suyos.length && motor !== 'mongodb') {
        const problema = revisarTexto(motor, { ...o, sql: sqlDe(motor, c, o) });
        if (problema) error(problema);
      }
    } else if (motor === 'mongodb') {
      if (!c.tablas.some((t) => t.id === o.coleccion)) error(tr('elige de qué colección lee'));
      try {
        leerTuberia(o.sql);
      } catch (e) {
        if (!(e instanceof ErrorLectura)) throw e;
        error(
          tr('{mensaje}, en la línea {linea}', {
            mensaje: e.message,
            linea: lineaDe(o.sql, e.posicion),
          }),
        );
      }
    } else {
      const problema = revisarTexto(motor, o);
      if (problema) error(problema);
      else problemas.push(...revisarUso(motor, c, o));
    }
  }
  return problemas;
}
