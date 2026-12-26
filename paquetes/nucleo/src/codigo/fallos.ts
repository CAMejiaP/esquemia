import type { ContenidoDiagrama, Objeto } from '../diagrama.ts';
import { tr } from '../idioma.ts';
import type { Motor } from '../motor.ts';
import { nombreClase } from '../objetos.ts';
import type { Problema } from '../problema.ts';
import type { Resultado } from '../pruebas/correr.ts';
import { enCodigo } from '../revision-objetos.ts';
import type { MotorSql } from '../tipos.ts';
import { analizar } from '../uso.ts';
import { sentenciasDe } from './consulta.ts';
import { leerFirma } from './firma.ts';
import { nombreEscrito, PALABRAS, parecido, RESERVADAS, USUALES } from './palabras.ts';
import { lineaEn, palabra, piezasDeCodigo, signo } from './piezas.ts';
import { type Pista, pistasDe } from './pistas.ts';
import { DE_MONGO } from './sugerir-mongo.ts';

/** Un error del motor, dicho para quien lo tiene que arreglar. */

export interface FalloExplicado {
  /** Qué pasó. */
  que: string;
  /** Cómo se arregla. */
  como: string;
  linea?: number;
  arreglo?: Problema['arreglo'];
}

type Fallo = NonNullable<Resultado['fallo']>;

const clave = (x: string) => x.toLowerCase();
/** `esquema.tabla`, con las comillas que ponga cada motor. */
const ultimo = (x: string) =>
  x
    .replace(/^["'`[]+|["'`\]]+$/g, '')
    .split(/["\]`]?\.["[`]?/)
    .at(-1) ?? x;

/** Lo que dice cada motor cuando no encuentra algo o no entiende lo escrito. */
const NO_EXISTE = {
  campo: [
    /column "?([^"\s]+?)"? does not exist/i,
    /column "([^"]+)" of relation/i,
    /record "\w+" has no field "([^"]+)"/i,
    /Unknown column '([^']+)'/i,
    /no such column: (\S+)/i,
    /has no column named (\S+)/i,
    /Invalid column name '([^']+)'/i,
    /ORA-00904: (?:"[^"]+"\.)*"([^"]+)"/i,
  ],
  tabla: [
    /relation "([^"]+)" does not exist/i,
    /Table '([^']+)' doesn't exist/i,
    /no such table: (\S+)/i,
    /Invalid object name '([^']+)'/i,
    /ORA-00942: [^"\n]*"([^"]+"?\."?[^"]+)"/i,
  ],
  variable: [
    /"([^"]+)" is not a known variable/i,
    /Undeclared variable: (\S+)/i,
    /Unknown system variable '([^']+)'/i,
    /Must declare the (?:scalar|table) variable "([^"]+)"/i,
    /PLS-00201: identifier '([^']+)' must be declared/i,
    /ORA-06550[\s\S]*?PLS-00201: identifier '([^']+)'/i,
  ],
  rutina: [
    /(?:function|procedure) ([\w".]+)\([^)]*\) does not exist/i,
    /(?:FUNCTION|PROCEDURE) ([\w.`]+) does not exist/i,
    /no such function: (\S+)/i,
    /'([^']+)' is not a recognized (?:built-in )?function name/i,
    /Could not find stored procedure '([^']+)'/i,
    /Cannot find either column "[^"]+" or the user-defined function or aggregate "([^"]+)"/i,
  ],
};
/** `p.total` donde ninguna tabla de la consulta se llama `p`. */
const SIN_TABLA = [
  /(?:missing|invalid reference to) FROM-clause entry for table "([^"]+)"/i,
  /multi-part identifier "([^".]+)\./i,
  /Unknown table '([^']+)' in/i,
  /Unknown column '([^'.]+)\.[^']+'/i,
  /no such column: ([^\s.]+)\./i,
  /ORA-00904: "([^"]+)"\."/i,
];
const SINTAXIS = [
  /syntax error at or near "([^"]*)"/i,
  /near '([\s\S]*?)' at line/i,
  /near "([^"]*)": syntax error/i,
  /Incorrect syntax near (?:the keyword )?'([^']*)'/i,
  /PLS-00103: Encountered the symbol "([^"]*)"/i,
  /(syntax error at end of input)/i,
  /(incomplete input)/i,
  /ORA-0304[89]: [^']*'([^']+)' is not/i,
  // Estos no dicen junto a qué, solo la línea.
  /ORA-0*(?:900|905|907|917|923|933|936|3048|3049)\b()/i,
];

const buscar = (patrones: readonly RegExp[], mensaje: string) => {
  for (const x of patrones) {
    const m = x.exec(mensaje);
    if (m) return m[1] ?? '';
  }
  return null;
};

/** Los que no son de un nombre ni de cómo está escrito, y qué hacer con cada uno. */
const CASOS: readonly { patron: RegExp; que: () => string; como: () => string }[] = [
  {
    patron: /query has no destination for result data|PLS-00428/i,
    que: () => tr('Este SELECT no guarda lo que da'),
    como: () => tr('Guarda lo que da en una variable con INTO, o quítalo si no lo necesitas.'),
  },
  {
    patron:
      /control reached end of function without RETURN|No RETURN found in FUNCTION|ORA-06503|FUNCTION \S+ ended without RETURN|last statement included within a function must be a return/i,
    que: () => tr('La función terminó sin devolver nada'),
    como: () =>
      tr('Agrega un RETURN con su valor antes del END, también en los caminos de cada IF.'),
  },
  {
    patron:
      /duplicate key value|Duplicate entry|UNIQUE constraint failed|Violation of (?:PRIMARY|UNIQUE) KEY|Cannot insert duplicate key|ORA-00001/i,
    que: () => tr('Se quiso guardar un valor que ya existe y no se puede repetir'),
    como: () => tr('Usa otro valor en lo que se ejecuta, o cambia los datos de ejemplo de abajo.'),
  },
  {
    patron: /IDENTITY_INSERT is set to OFF|Cannot update identity column|ORA-3279[56]/i,
    que: () => tr('El número de ese campo lo pone el motor'),
    como: () => tr('Quita ese campo y su valor del INSERT o del UPDATE.'),
  },
  {
    patron:
      /violates foreign key|foreign key constraint fails|FOREIGN KEY constraint|REFERENCE constraint|ORA-0229[12]/i,
    que: () => tr('Apunta a una fila que no existe, o que otra tabla todavía usa'),
    como: () =>
      tr('Usa un valor que esté en los datos de ejemplo de la otra tabla, o agrégalo ahí abajo.'),
  },
  {
    patron:
      /violates not-null|cannot be null|NOT NULL constraint failed|Cannot insert the value NULL|doesn't have a default value|ORA-01400|ORA-01407/i,
    que: () => tr('Falta el valor de un campo obligatorio'),
    como: () => tr('Dale un valor a ese campo, o déjalo opcional en su tabla.'),
  },
  {
    patron: /violates check constraint|Check constraint .* is violated|CHECK constraint|ORA-02290/i,
    que: () => tr('Un valor no cumple una condición de la tabla'),
    como: () => tr('Mira la condición de ese campo en su tabla, o usa otro valor.'),
  },
  {
    patron: /ambiguous|ORA-00918|PLS-00307/i,
    que: () => tr('Hay más de una cosa con ese nombre, y el motor no sabe cuál es'),
    como: () =>
      tr('Escribe antes de qué tabla es, como tabla.campo. Si es un parámetro, ponle otro nombre.'),
  },
  {
    patron: /division by zero|Divide by zero|ORA-01476/i,
    que: () => tr('Se dividió entre cero'),
    como: () => tr('Usa NULLIF(valor, 0) en el divisor, o revisa antes que no sea cero.'),
  },
  {
    patron:
      /value too long|Data too long|would be truncated|out of range|overflow|ORA-12899|ORA-06502|ORA-01438/i,
    que: () => tr('El valor no cabe donde se quiere guardar'),
    como: () => tr('Usa un tipo más grande, o un valor más corto.'),
  },
  {
    patron: /ORA-01403|no data found|query returned no rows|No data - zero rows/i,
    que: () => tr('La consulta no encontró ninguna fila'),
    como: () =>
      tr('Usa un valor que esté en los datos de ejemplo, o decide qué hacer cuando no hay filas.'),
  },
  {
    patron:
      /ORA-01422|query returned more than one row|more than one row returned|Subquery returned? more than 1|Result consisted of more than one row/i,
    que: () => tr('La consulta dio más de una fila, y solo se esperaba una'),
    como: () => tr('Agrega una condición al WHERE para que quede una sola, o usa un límite.'),
  },
  {
    patron:
      /wrong number (?:or types )?of arguments|Incorrect number of arguments|expects parameter|too many arguments|PLS-00306|insufficient number of arguments/i,
    que: () => tr('Se llamó con otra cantidad de parámetros, o de otro tipo'),
    como: () => tr('Compara lo que se ejecuta con los parámetros de la izquierda.'),
  },
  {
    patron:
      /number of (?:query|value)s? .*(?:destination|for)|more (?:expressions|target columns)|Column count doesn't match|values for \d+ columns|has \d+ columns but|ORA-00913|ORA-00947|There are (?:more|fewer) columns/i,
    que: () => tr('No hay la misma cantidad de campos que de valores'),
    como: () => tr('Revisa que cada campo de la lista tenga su valor, en el mismo orden.'),
  },
  {
    patron:
      /invalid input syntax|Incorrect .* value|Conversion failed|Error converting|Operand type clash|is of type .* but expression|operator does not exist|datatype mismatch|inconsistent datatypes|ORA-01722|ORA-0093[02]|ORA-018\d\d|PLS-00382|cannot be cast/i,
    que: () => tr('Un valor no es del tipo que se esperaba'),
    como: () => tr('Compara valores del mismo tipo, o conviértelo con CAST.'),
  },
  {
    patron:
      /There is no NEW row|There is no OLD row|ORA-0408[24]|record "(?:new|old)" is not assigned|no such column: (?:new|old)\./i,
    que: () => tr('Esa fila no existe en este evento'),
    como: () =>
      tr('Al agregar solo hay NEW, y al borrar solo hay OLD. Revisa cuándo se ejecuta el trigger.'),
  },
  {
    patron: /Updating of (?:NEW|OLD) row is not allowed|cannot change (?:NEW|OLD) values/i,
    que: () => tr('Aquí ya no se puede cambiar la fila'),
    como: () => tr('Para cambiar la fila, el trigger se ejecuta antes de guardar (BEFORE).'),
  },
  {
    patron: /ORA-04091|Can't update table .* already used by statement/i,
    que: () => tr('El trigger usa la misma tabla que lo hizo ejecutarse'),
    como: () => tr('Cambia la fila con NEW antes de guardar (BEFORE), sin volver a usar su tabla.'),
  },
  {
    patron:
      /infinite recursion|stack depth|Maximum .*nesting level|Recursive limit|too many levels of trigger|ORA-00036/i,
    que: () => tr('Se llama a sí mismo sin parar'),
    como: () => tr('Agrega una condición que lo detenga.'),
  },
  {
    patron: /timeout|time limit|tiempo|canceling statement|interrupted|ORA-01013/i,
    que: () => tr('Tardó demasiado y se detuvo'),
    como: () => tr('Revisa que los ciclos tengan cómo terminar.'),
  },
];

/** Por qué el motor no entendió el texto, mirando lo que hay cerca de donde lo dice. */
function porEscrito(
  motor: MotorSql,
  c: ContenidoDiagrama,
  o: Objeto,
  cerca: string,
  dicha: number | undefined,
): FalloExplicado {
  const { sql } = o;
  const piezas = piezasDeCodigo(motor, sql);
  const lineaDe = (pos: number) => sql.slice(0, pos).split('\n').length;
  // MySQL copia desde donde se perdió: el lugar es exacto, aunque el 5.7 cuente mal las líneas.
  const copiado = cerca.length > 8 ? sql.indexOf(cerca) : -1;
  const exacto = copiado >= 0 && sql.indexOf(cerca, copiado + 1) < 0;
  const linea = exacto ? lineaDe(copiado) : dicha;
  const primera = /^[\p{L}\p{N}_@#$]+|^\S/u.exec(cerca.trim())?.[0] ?? '';
  const sinFin = !primera || /^(syntax|incomplete|end|<EOF>)$/i.test(primera);

  // Un paréntesis sin pareja en su sentencia.
  const abiertos: number[] = [];
  for (const p of piezas) {
    if (signo(p, '(')) abiertos.push(p.desde);
    else if (signo(p, ')') && abiertos.pop() === undefined) {
      return {
        que: tr('Sobra un paréntesis de cierre'),
        como: tr('Quita ese paréntesis, o abre el que le falta.'),
        linea: lineaDe(p.desde),
        arreglo: { etiqueta: tr('Quitarlo'), aplicar: enCodigo(o, p, '') },
      };
    } else if (signo(p, ';') && abiertos.length) break;
  }
  const [abierto] = abiertos.slice(-1);
  if (abierto !== undefined) {
    return {
      que: tr('Hay un paréntesis sin cerrar'),
      como: tr('Agrega el ) donde termina la lista o la función.'),
      linea: lineaDe(abierto),
    };
  }

  const sentencias = sentenciasDe(motor, sql, piezas);
  // Algunos motores cuentan una línea de más o de menos.
  const lejos = (i: number) =>
    linea === undefined ? 0 : Math.abs(lineaDe(piezas[i]?.desde ?? 0) - linea);
  /** Donde puede estar, de lo más cercano a lo más lejano. */
  const cercanas = piezas
    .map((_, i) => i)
    .filter((i) => lejos(i) <= 1)
    .sort((a, b) => lejos(a) - lejos(b));
  const sinDecir = !primera && linea !== undefined;
  const donde =
    cercanas.find((i) => {
      const p = piezas[i];
      if (exacto) return p?.desde === copiado;
      return p && clave(sql.slice(p.desde, p.hasta)) === clave(primera);
    }) ?? -1;

  // Una sentencia que empezó sin que terminara la de antes.
  if (motor !== 'sqlserver') {
    const sinCerrar = (i: number) => {
      const antes = sentencias[sentencias.findIndex((s) => s.desde === i) - 1];
      return antes && !antes.cerrada && !/^(CREATE)?$/.test(antes.primera) ? antes : undefined;
    };
    const i = sinDecir ? cercanas.find(sinCerrar) : donde;
    const antes = i === undefined ? undefined : sinCerrar(i);
    if (i !== undefined && antes) {
      const { hasta } = piezas[antes.hasta] ?? { hasta: 0 };
      return {
        que: tr('Falta un punto y coma al final'),
        como: tr('El motor señala {palabra}, pero lo que falta es el ; de antes.', {
          palabra: primera || palabra(piezas[i]),
        }),
        linea: lineaDe(hasta - 1),
        arreglo: { etiqueta: tr('Ponerlo'), aplicar: enCodigo(o, { desde: hasta, hasta }, ';') },
      };
    }
  }

  // Una palabra mal escrita: la que señala, o una de las dos anteriores.
  const nombres = new Set(
    [
      ...c.tablas.flatMap((t) => [t.nombre, ...t.campos.map((x) => x.nombre)]),
      ...(c.objetos ?? []).map((x) => x.nombre),
      ...(leerFirma(motor, sql, o.clase)?.parametros.map((p) => p.nombre) ?? []),
    ].map(clave),
  );
  const claves = [
    ...USUALES,
    ...PALABRAS[motor],
    'procedure',
    'function',
    'trigger',
    'returns',
    'language',
    'while',
    'loop',
    'values',
    'elseif',
    'inner',
    'outer',
    'union',
    'raise',
    'call',
  ];
  for (const i of donde < 0 ? [] : [donde, donde - 1, donde - 2, donde + 1]) {
    const p = piezas[i];
    if (p?.clase !== 'palabra') continue;
    const escrita = sql.slice(p.desde, p.hasta);
    const x = clave(escrita);
    if (RESERVADAS.has(x) || nombres.has(x) || USUALES.has(x) || claves.includes(x)) continue;
    const otra = parecido(x, claves)?.toUpperCase();
    if (!otra) continue;
    return {
      que: tr('{palabra} no es una palabra del motor', { palabra: escrita }),
      como: tr('¿Era {otro}?', { otro: otra }),
      linea: lineaDe(p.desde),
      arreglo: {
        etiqueta: tr('Cambiar por {nombre}', { nombre: otra }),
        aplicar: enCodigo(o, p, otra),
      },
    };
  }
  // Una coma de más antes del FROM, o al final de una lista.
  const trasComa = (i: number) =>
    signo(piezas[i - 1], ',') &&
    /^(FROM|WHERE|\)|INTO)$/.test(palabra(piezas[i]) || (piezas[i]?.valor ?? ''));
  const sobra = sinDecir ? cercanas.find(trasComa) : trasComa(donde) ? donde : undefined;
  if (sobra !== undefined) {
    const previa = piezas[sobra - 1];
    return {
      que: tr('Sobra una coma'),
      como: tr('Quita la coma que está antes de {palabra}.', {
        palabra: primera || (piezas[sobra]?.valor ?? ''),
      }),
      linea: lineaDe(previa?.desde ?? 0),
      ...(previa && { arreglo: { etiqueta: tr('Quitarla'), aplicar: enCodigo(o, previa, '') } }),
    };
  }
  const abre = sentencias.filter(
    (s) => s.primera === 'BEGIN' || s.primera === 'IF' || s.primera === 'CASE',
  ).length;
  const cierra = sentencias.filter((s) => s.primera === 'END').length;
  if (sinFin && o.clase !== 'vista' && cierra < Math.max(abre, 1)) {
    return {
      que: tr('Falta un END'),
      como: tr('Cada BEGIN termina con su END, cada IF con END IF y cada LOOP con END LOOP.'),
      ...(linea !== undefined && { linea }),
    };
  }
  return {
    que: sinFin
      ? tr('El texto termina antes de lo que esperaba el motor')
      : tr('El motor no entendió lo que hay en «{palabra}»', { palabra: primera }),
    como: sinFin
      ? tr('Revisa la última sentencia: suele faltar un valor, un END o un paréntesis.')
      : tr(
          'Mira esa palabra y la anterior: suele faltar o sobrar una coma, un punto y coma o un paréntesis.',
        ),
    ...(linea !== undefined && { linea }),
  };
}

const CASOS_MONGO: typeof CASOS = [
  {
    patron: /must be an accumulator object|unknown group operator/i,
    que: () => tr('En $group, cada campo nuevo necesita una operación'),
    como: () => tr('Escríbelo como total: { $sum: "$precio" }. Solo _id va sin operación.'),
  },
  {
    patron: /group specification must include an _id/i,
    que: () => tr('A $group le falta el _id'),
    como: () => tr('Di por qué campo se agrupa, o pon _id: null para juntar todo.'),
  },
  {
    patron: /can't \$divide by zero/i,
    que: () => tr('Se dividió entre cero'),
    como: () => tr('Revisa antes el divisor con $cond.'),
  },
];

/** Lo que pasó, en qué línea y cómo se arregla. Nulo si no se reconoce: queda lo que dijo el motor. */
export function explicarFallo(
  motor: Motor,
  c: ContenidoDiagrama,
  o: Objeto,
  fallo: Fallo,
): FalloExplicado | null {
  const { mensaje } = fallo;
  const deEste = !fallo.objeto || fallo.objeto === o.id;
  const linea = fallo.linea === undefined ? {} : { linea: fallo.linea };
  /** Lo que ya se sabía de ese nombre al leer el código. */
  const conPista = (nombre: string): Pista | undefined => {
    if (!deEste) return undefined;
    return pistasDe(motor, c, o).find(
      (p) => clave(o.sql.slice(p.desde, p.hasta)) === clave(nombre),
    );
  };
  const dePista = ({ mensaje: que, ayuda: como, linea, arreglo }: Pista): FalloExplicado => ({
    que,
    como,
    linea,
    ...(arreglo && { arreglo }),
  });

  if (motor !== 'mongodb') {
    // Una fila que no hay en ese evento se parece a un campo que no existe.
    const deFila = CASOS.find((x) => x.patron.test(mensaje) && /NEW/.test(x.como()));
    if (deFila) return { que: deFila.que(), como: deFila.como(), ...linea };
    const alias = buscar(SIN_TABLA, mensaje);
    const deAlias = alias === null ? undefined : conPista(alias);
    if (deAlias) return dePista(deAlias);
    const variable = buscar(NO_EXISTE.variable, mensaje);
    const campo = variable === null ? buscar(NO_EXISTE.campo, mensaje) : null;
    const nombre = variable ?? campo;
    if (nombre !== null) {
      const corto = ultimo(nombre);
      const pista = conPista(corto) ?? conPista(`@${corto}`);
      if (pista) return dePista(pista);
      const roto =
        deEste && analizar(motor, c, o).rotos.find((x) => clave(x.campo) === clave(corto));
      if (roto) {
        const campos =
          c.tablas.find((t) => t.nombre === roto.tabla)?.campos.map((x) => x.nombre) ?? [];
        const otro = parecido(corto, campos);
        return {
          que: tr('{tabla} no tiene el campo {campo}', { tabla: roto.tabla, campo: roto.campo }),
          como: otro
            ? tr('¿Era {otro}?', { otro })
            : tr('Tiene estos: {campos}.', { campos: campos.join(', ') }),
          linea: roto.linea,
          ...(otro && {
            arreglo: {
              etiqueta: tr('Cambiar por {nombre}', { nombre: otro }),
              aplicar: enCodigo(o, roto, nombreEscrito(motor, otro)),
            },
          }),
        };
      }
      return {
        que: tr('{nombre} no existe', { nombre: corto }),
        como: tr(
          'No es un campo de las tablas de esa consulta, ni un parámetro, ni una variable. Revisa cómo está escrito.',
        ),
        ...linea,
      };
    }
    const tabla = buscar(NO_EXISTE.tabla, mensaje);
    if (tabla !== null || /ORA-00942/.test(mensaje)) {
      const corto = ultimo(tabla ?? '');
      const { ajenas } = deEste ? analizar(motor, c, o) : { ajenas: [] };
      const ajena = ajenas.find((x) => !corto || clave(x.nombre) === clave(corto));
      const nombre = ajena?.nombre ?? corto;
      const vistas = (c.objetos ?? []).filter((x) => x.clase === 'vista' && x.id !== o.id);
      const otro = parecido(
        nombre,
        [...c.tablas, ...vistas].map((x) => x.nombre),
      );
      return {
        que: nombre ? tr('La tabla {nombre} no existe', { nombre }) : tr('Una tabla no existe'),
        como: otro
          ? tr('La más parecida del diagrama es {otro}.', { otro })
          : tr('En el diagrama no hay una tabla ni una vista con ese nombre.'),
        ...(ajena ? { linea: ajena.linea } : linea),
        ...(otro &&
          ajena && {
            arreglo: {
              etiqueta: tr('Cambiar por {nombre}', { nombre: otro }),
              aplicar: enCodigo(o, ajena, nombreEscrito(motor, otro)),
            },
          }),
      };
    }
    const rutina = buscar(NO_EXISTE.rutina, mensaje);
    if (rutina !== null) {
      const corto = ultimo(rutina);
      const suya = c.objetos?.find((x) => clave(x.nombre) === clave(corto) && x.clase !== 'vista');
      if (suya) {
        return {
          que: tr('{nombre} no se pudo llamar con esos valores', { nombre: corto }),
          como: tr('Compara cuántos valores recibe y de qué tipo son con los de su {clase}.', {
            clase: nombreClase(suya.clase).toLowerCase(),
          }),
          ...linea,
        };
      }
      return {
        que: tr('No hay una función o un procedimiento que se llame {nombre}', { nombre: corto }),
        como: tr(
          'Revisa cómo está escrito. Si está en tu base, agrégalo al diagrama para probar con él.',
        ),
        ...linea,
      };
    }
    const caso = CASOS.find((x) => x.patron.test(mensaje));
    if (caso) {
      const pista = deEste && pistasDe(motor, c, o).find((p) => p.mensaje === caso.que());
      return pista ? dePista(pista) : { que: caso.que(), como: caso.como(), ...linea };
    }
    const cerca = buscar(SINTAXIS, mensaje);
    if (cerca !== null && deEste && fallo.fase === 'objeto' && !o.armado) {
      return porEscrito(motor, c, o, cerca, fallo.linea);
    }
    if (cerca !== null) {
      return {
        que: tr('El motor no entendió lo que hay en «{palabra}»', {
          palabra: cerca.split('\n')[0]?.slice(0, 40) ?? '',
        }),
        como: tr(
          'Mira esa palabra y la anterior: suele faltar o sobrar una coma, un punto y coma o un paréntesis.',
        ),
        ...linea,
      };
    }
    return null;
  }
  return deMongo(o, mensaje, linea);
}

function deMongo(o: Objeto, mensaje: string, suya: { linea?: number }): FalloExplicado | null {
  const raro =
    /(?:Unrecognized (?:pipeline stage name|expression)|unknown (?:top level )?operator|unknown group operator|Unknown expression):? '?(\$\w+)/i.exec(
      mensaje,
    )?.[1];
  if (raro) {
    const desde = o.armado ? -1 : o.sql.search(new RegExp(`${raro.replace('$', '\\$')}(?![\\w$])`));
    const otro = parecido(raro, DE_MONGO);
    const lugar = { desde, hasta: desde + raro.length };
    return {
      que: tr('{palabra} no es un paso ni un operador de MongoDB', { palabra: raro }),
      como: otro
        ? tr('¿Era {otro}?', { otro })
        : tr('Revisa cómo está escrito. Al escribir $ aparecen los que hay.'),
      ...(desde < 0 ? suya : { linea: lineaEn(o.sql, desde) }),
      ...(otro &&
        desde >= 0 && {
          arreglo: {
            etiqueta: tr('Cambiar por {nombre}', { nombre: otro }),
            aplicar: enCodigo(o, lugar, otro),
          },
        }),
    };
  }
  const caso = CASOS_MONGO.find((x) => x.patron.test(mensaje));
  return caso ? { que: caso.que(), como: caso.como(), ...suya } : null;
}
