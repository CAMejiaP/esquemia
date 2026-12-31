import type { ContenidoDiagrama, Objeto } from '../diagrama.ts';
import { enMedio, tr } from '../idioma.ts';
import type { Motor } from '../motor.ts';
import { nombreClase } from '../objetos.ts';
import type { Problema } from '../problema.ts';
import type { Resultado } from '../pruebas/correr.ts';
import { enCodigo } from '../revision-objetos.ts';
import type { MotorSql } from '../tipos.ts';
import { analizar } from '../uso.ts';
import { deOtroMotor } from './ajeno.ts';
import { declaraDentro } from './bloques.ts';
import { explicarTipo } from './cabecera.ts';
import { escenaEn } from './consulta.ts';
import { explicarNombre, mirarAntes, mirarComillas, mirarDespues, mirarTipo } from './escritura.ts';
import { leerFirma } from './firma.ts';
import { enNombre, type Lugar, lugarDe } from './lugar.ts';
import { nombreEscrito, PALABRAS, parecido, RESERVADAS, USUALES } from './palabras.ts';
import { lineaEn, palabra, piezasDeCodigo, signo } from './piezas.ts';
import { type Pista, pistasDe } from './pistas.ts';
import { sinNombre } from './sentencia.ts';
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
  /ORA-0304[789]: [^']*'([^']+)' is not/i,
  /missing expression at or near "([^"]*)"/i,
  /'([^']*)' is not a recognized (?:CURSOR option|trigger)/i,
  // Estos no dicen junto a qué, solo la línea.
  /ORA-0*(?:900|903|905|907|908|911|917|92[2-8]|933|936|969|971|1740|1756|2000|3083|3405|4079)\b()/i,
  /missing "(?:THEN|LOOP)" at end of()/i,
  /unterminated (?:quoted|dollar-quoted|\/\* comment)()/i,
  /(?:unrecognized token|Unclosed quotation mark|Missing end comment mark|PLS-00111)()/i,
  /unexpected end of function definition()/i,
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
    como: () =>
      tr(
        'Guarda lo que da en una variable con INTO. Para mostrar filas, usa una vista o una función.',
      ),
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
    patron:
      /must appear in the GROUP BY|(?:not in|without) GROUP BY|isn't in GROUP BY|not contained in either an aggregate|ORA-00979|ORA-00937/i,
    que: () => tr('Hay un campo que no está en el GROUP BY'),
    como: () =>
      tr(
        'Al usar COUNT, SUM y las demás, cada otro campo del SELECT va también en GROUP BY, o dentro de una de ellas.',
      ),
  },
  {
    patron:
      /aggregate functions are not allowed in WHERE|Invalid use of group function|aggregate may not appear in the WHERE|misuse of aggregate|ORA-00934/i,
    que: () => tr('WHERE no puede usar COUNT, SUM ni las demás'),
    como: () => tr('Pon esa condición en HAVING, después del GROUP BY.'),
  },
  {
    patron:
      /specified more than once|Duplicate column name|Column names in each view or function must be unique|ORA-00957/i,
    que: () => tr('Hay dos campos con el mismo nombre'),
    como: () => tr('Ponle otro nombre a uno con AS, como p.id AS pedido_id.'),
  },
  {
    patron:
      /must have the same number of columns|different number of columns|equal number of expressions|same number of result columns|ORA-01789/i,
    que: () => tr('No hay la misma cantidad de campos en cada parte'),
    como: () =>
      tr(
        'Cada SELECT de un UNION da la misma cantidad, y cada campo de un INTO tiene su variable.',
      ),
  },
  {
    patron: /no column name was specified for column|ORA-00998/i,
    que: () => tr('A un campo de la vista le falta su nombre'),
    como: () => tr('Las operaciones llevan un nombre con AS, como COUNT(*) AS cuantos.'),
  },
  {
    patron: /ORDER BY clause is invalid in views/i,
    que: () => tr('En SQL Server, una vista no lleva ORDER BY'),
    como: () => tr('Quítalo, y ordena al consultar la vista.'),
  },
  {
    patron:
      /duplicate declaration|Duplicate (?:variable|parameter)|has already been declared|parameter name .* used more than once|PLS-00371|PLS-00410/i,
    que: () => tr('Hay un nombre declarado dos veces'),
    como: () => tr('Quita uno, o ponle otro nombre. Cuentan también los parámetros.'),
  },
  {
    patron:
      /RETURN cannot have a parameter in (?:a procedure|function returning void)|RETURN is only allowed in a FUNCTION|PLS-00372/i,
    que: () => tr('Aquí RETURN no puede llevar un valor'),
    como: () => tr('Para devolver algo, usa una función, o un parámetro de salida (OUT).'),
  },
  {
    patron: /RETURN cannot have a parameter in function returning set/i,
    que: () => tr('Esta función devuelve filas, no un valor'),
    como: () => tr('Usa RETURN QUERY y la consulta, o RETURN NEXT para una fila.'),
  },
  {
    patron: /cannot use RETURN (?:QUERY|NEXT) in a non-SETOF/i,
    que: () => tr('Esta función devuelve un solo valor, no filas'),
    como: () => tr('Para devolver filas, di RETURNS TABLE (campo tipo) o RETURNS SETOF tabla.'),
  },
  {
    patron: /structure of query does not match function result type|return type mismatch/i,
    que: () => tr('La consulta no da lo mismo que dice devolver la función'),
    como: () =>
      tr(
        'Los campos van en el mismo orden y con el mismo tipo. Conviértelos con CAST si hace falta.',
      ),
  },
  {
    patron:
      /RETURN statements in scalar valued functions must include an argument|PLS-00503|RETURN must specify/i,
    que: () => tr('A este RETURN le falta su valor'),
    como: () => tr('Una función devuelve algo en cada RETURN.'),
  },
  {
    patron:
      /Not allowed to return a result set from a (?:function|trigger)|Select statements included within a function cannot return/i,
    que: () => tr('Aquí un SELECT no puede mostrar filas'),
    como: () =>
      tr('Guarda lo que da en una variable. Para mostrar filas, usa un procedimiento o una vista.'),
  },
  {
    patron: /side-effecting operator/i,
    que: () => tr('En SQL Server, una función no puede cambiar datos ni lanzar errores'),
    como: () => tr('Hazlo en un procedimiento.'),
  },
  {
    patron: /function result type must be specified/i,
    que: () => tr('Falta decir qué devuelve la función'),
    como: () => tr('Después de los parámetros va {palabra} y el tipo.', { palabra: 'RETURNS' }),
  },
  {
    patron: /no language specified/i,
    que: () => tr('Falta decir en qué lenguaje está'),
    como: () => tr('Agrega LANGUAGE plpgsql antes de AS, o LANGUAGE sql si son solo consultas.'),
  },
  {
    patron: /language "[^"]*" does not exist/i,
    que: () => tr('Ese lenguaje no existe'),
    como: () => tr('Usa LANGUAGE plpgsql, o LANGUAGE sql si son solo consultas.'),
  },
  {
    patron: /must return type trigger/i,
    que: () => tr('La función del trigger tiene que devolver trigger'),
    como: () => tr('Escribe RETURNS trigger, y termina con RETURN NEW o RETURN OLD.'),
  },
  {
    patron: /control reached end of trigger procedure/i,
    que: () => tr('La función del trigger terminó sin devolver nada'),
    como: () =>
      tr('Agrega RETURN NEW antes del END, o RETURN OLD al borrar. RETURN NULL cancela el cambio.'),
  },
  {
    patron:
      /(?:unsupported|invalid) transaction (?:command|termination)|ORA-04092|no corresponding BEGIN TRANSACTION/i,
    que: () => tr('Aquí no se puede empezar ni terminar una transacción'),
    como: () => tr('Quítalo: la transacción la maneja quien lo llama.'),
  },
  {
    patron: /too (?:many|few) parameters specified for RAISE/i,
    que: () => tr('El RAISE no tiene un valor por cada %'),
    como: () => tr("Cada % del texto se cambia por un valor: RAISE NOTICE 'Son % de %', uno, dos;"),
  },
  {
    patron: /unrecognized exception condition/i,
    que: () => tr('Al RAISE le faltan las comillas'),
    como: () => tr("El texto va entre comillas simples: RAISE EXCEPTION 'texto';"),
  },
  {
    patron:
      /operator is not unique: (?:unknown|text) \+|operator does not exist: (?:text|character varying|unknown) \+/i,
    que: () => tr('En PostgreSQL, los textos no se juntan con +'),
    como: () => tr("Se juntan con ||, como 'Hola ' || nombre, o con CONCAT."),
  },
  {
    patron:
      /cannot create INSTEAD OF trigger on table|INSTEAD OF .* (?:not supported|cannot be) .*table|is a table.*INSTEAD OF|ORA-25002/i,
    que: () => tr('INSTEAD OF es solo para vistas'),
    como: () => tr('En una tabla, usa BEFORE o AFTER.'),
  },
  {
    patron: /Incorrect parameter count/i,
    que: () => tr('Esa función recibe otra cantidad de valores'),
    como: () => tr('Compara cuántos lleva. En otros motores puede ser distinto.'),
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
    patron: /ORA-21000/,
    que: () => tr('Ese número de error no se puede usar'),
    como: () => tr('En RAISE_APPLICATION_ERROR va uno entre -20999 y -20000.'),
  },
  {
    patron:
      /value too long|Data too long|would be truncated|out of range|overflow|ORA-12899|ORA-06502(?!.*character to number)|ORA-01438/i,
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
      /ORA-01422|query returned more than one row|more than one row returned|Subquery return(?:s|ed) more than 1|Result consisted of more than one row/i,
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
      /invalid input syntax|Incorrect .* value|Conversion failed|Error converting|Operand type clash|is of type .* but expression|operator does not exist|datatype mismatch|inconsistent datatypes|ORA-01722|ORA-0093[02]|ORA-018\d\d|PLS-00382|cannot be cast|character to number conversion/i,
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
  {
    patron: /PLS-00302: component '/i,
    que: () => tr('Eso no tiene ese campo'),
    como: () => tr('Revisa cómo está escrito el nombre que va después del punto.'),
  },
  {
    patron: /multi-part identifier|column prefix '.*' does not match/i,
    que: () => tr('Aquí no hay una tabla con ese nombre'),
    como: () => tr('Usa el nombre o el alias que tiene la tabla en el FROM de esta consulta.'),
  },
  {
    patron: /Only one expression can be specified in the select list/i,
    que: () => tr('Esta consulta de adentro debe dar un solo campo'),
    como: () => tr('Deja uno en su SELECT, o usa EXISTS si solo quieres saber si hay filas.'),
  },
  {
    patron: /function requires .+ argument|ORA-009(?:09|38|39)\b|PLS-00306/i,
    que: () => tr('Esa función no recibe esa cantidad de valores'),
    como: () => tr('Cuenta los que lleva entre los paréntesis.'),
  },
  {
    patron: /have the same exposed names/i,
    que: () => tr('Hay dos tablas con el mismo nombre en esta consulta'),
    como: () => tr('Ponle un alias distinto a cada una.'),
  },
  {
    patron: /ORA-01785|ORDER BY position number/i,
    que: () => tr('El ORDER BY dice un número de campo que no hay'),
    como: () => tr('Usa un número que esté en el SELECT, o el nombre del campo.'),
  },
  {
    patron: /ORA-01730/i,
    que: () => tr('La vista no lleva tantos nombres como campos'),
    como: () => tr('Pon un nombre por cada campo del SELECT.'),
  },
  {
    patron: /assigns a value to a variable must not be combined/i,
    que: () => tr('Este SELECT guarda en una variable y además muestra campos'),
    como: () => tr('Haz las dos cosas en consultas separadas.'),
  },
  {
    patron: /variables declared in the INTO list must match|PLS-00394/i,
    que: () => tr('El FETCH no guarda la misma cantidad que da el cursor'),
    como: () => tr('Pon una variable por cada campo del cursor, en el mismo orden.'),
  },
  {
    patron: /Windowed functions can only appear|ORA-30483/i,
    que: () => tr('Una función con OVER no puede ir aquí'),
    como: () =>
      tr(
        'Solo va en el SELECT o en el ORDER BY. Para filtrar por ella, ponla en una consulta de adentro.',
      ),
  },
  {
    patron: /ORA-04085/i,
    que: () => tr('Los valores de :OLD no se pueden cambiar'),
    como: () => tr('Son los de antes. Cambia los de :NEW, en un trigger BEFORE.'),
  },
  {
    patron: /PLS-00363/i,
    que: () => tr('Ahí no se puede guardar un valor'),
    como: () =>
      tr('Es una constante, un parámetro de entrada o el índice de un ciclo. Usa una variable.'),
  },
  {
    patron: /outside the valid range\. Specify an error number|ORA-21000/i,
    que: () => tr('Ese número de error está fuera de lo permitido'),
    como: () => tr('En SQL Server va de 50000 en adelante, y en Oracle de -20000 a -20999.'),
  },
  {
    patron: /Cannot access temporary tables from within a function/i,
    que: () => tr('Una función no puede usar tablas temporales'),
    como: () => tr('Usa una variable de tabla, o hazlo en un procedimiento.'),
  },
  {
    patron: /A cursor with the name/i,
    que: () => tr('No hay un cursor con ese nombre'),
    como: () => tr('Decláralo antes, o revisa cómo está escrito.'),
  },
  {
    patron: /Subqueries are not allowed in this context/i,
    que: () => tr('Aquí no puede ir una consulta'),
    como: () => tr('Guarda antes su resultado en una variable.'),
  },
  {
    patron: /RETURN statement with a return value cannot/i,
    que: () => tr('Este RETURN no puede llevar un valor'),
    como: () => tr('Quita el valor, o hazlo en una función.'),
  },
  {
    patron:
      /columns in the INSERT statement than values|supplied values does not match|items than the insert list/i,
    que: () => tr('El INSERT no lleva tantos valores como campos'),
    como: () => tr('Pon un valor por cada campo, en el mismo orden.'),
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
  const deMysql = motor === 'mysql' || motor === 'mariadb';
  const entero = sql.trimEnd();
  const alCierre = deMysql && !!cerca.trim() && entero.endsWith(cerca.trimEnd());
  const copiado = alCierre
    ? entero.length - cerca.trimEnd().length
    : cerca.length > 8
      ? sql.indexOf(cerca)
      : -1;
  const exacto = alCierre || (copiado >= 0 && sql.indexOf(cerca, copiado + 1) < 0);
  const linea = exacto
    ? lineaDe(copiado)
    : deMysql && !cerca.trim()
      ? lineaDe(entero.length)
      : dicha;
  const primera = /^[\p{L}\p{N}_@#$]+|^\S/u.exec(cerca.trim())?.[0] ?? '';
  // Lo que se queda sin terminar se nota donde ya no hay más.
  const alFinal =
    /^end$/i.test(primera) && linea !== undefined && lineaDe(sql.trimEnd().length) - linea <= 1;
  const sinFin = !primera || alFinal || /^(syntax|incomplete|<EOF>)$/i.test(primera);

  // Un paréntesis sin pareja en su sentencia.
  const x = lugarDe(motor, c, o, linea);
  const deComillas = mirarComillas(x);
  if (deComillas) return deComillas;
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

  // Algunos motores cuentan una línea de más o de menos.
  const lejos = (i: number) => (linea === undefined ? 0 : Math.abs((x.lineas[i] ?? 1) - linea));
  /** Donde puede estar, de lo más cercano a lo más lejano. */
  const cercanas = piezas
    .map((_, i) => i)
    .filter((i) => lejos(i) <= 1)
    .sort((a, b) => lejos(a) - lejos(b));
  const sinDecir = !primera && linea !== undefined;
  const posibles = cercanas.filter((i) => {
    const p = piezas[i];
    if (exacto) return p?.desde === copiado;
    return (
      p &&
      (clave(sql.slice(p.desde, p.hasta)) === clave(primera) ||
        // Oracle y SQL Server copian un texto sin sus comillas.
        (p.clase === 'texto' && !!p.valor && p.valor === cerca))
    );
  });
  const donde = posibles[0] ?? -1;
  const lugar = { ...x, donde, posibles, sinFin };
  const deLugar = mirarAntes(lugar) ?? mirarTipo(lugar);
  if (deLugar) return deLugar;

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
  // Sin una palabra señalada, solo cuentan las que casi son de las más comunes.
  const sospechosas = sinDecir
    ? cercanas.filter((i) => {
        const p = piezas[i];
        return p && p.hasta - p.desde > 3 && palabra(piezas[i - 1]) !== 'AS';
      })
    : donde < 0
      ? []
      : [donde, donde - 1, donde - 2, donde + 1];
  for (const i of sospechosas) {
    const p = piezas[i];
    if (p?.clase !== 'palabra') continue;
    const escrita = sql.slice(p.desde, p.hasta);
    const suya = clave(escrita);
    if (RESERVADAS.has(suya) || nombres.has(suya) || USUALES.has(suya) || claves.includes(suya))
      continue;
    // Un tipo, un alias, o `OVERRIDING SYSTEM VALUE`.
    const previa = palabra(piezas[i - 1]);
    if (signo(piezas[i - 1], '.') || /^(AS|SYSTEM|USER|CONSTANT)$/.test(previa) || suya === 'text')
      continue;
    // Una función: su nombre no se confunde con una orden.
    if (signo(piezas[i + 1], '(') && !suya.startsWith('val')) continue;
    const otra = parecido(suya, sinDecir ? USUALES : claves)?.toUpperCase();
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
  const otro = mirarDespues(lugar);
  if (otro) return otro;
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

const enLinea = (x: Lugar, nombre: string) => {
  const i = enNombre(x, nombre);
  return i < 0 ? {} : { linea: lineaEn(x.o.sql, x.piezas[i]?.desde ?? 0) };
};
const seLlama = (x: Lugar, nombre: string) => {
  const i = enNombre(x, nombre);
  return i >= 0 && signo(x.piezas[i + 1], '(');
};
/** La primera pieza de la línea que dijo el motor. */
const enPrimera = (x: Lugar) => x.piezas.findIndex((p) => lineaEn(x.o.sql, p.desde) === x.linea);
/** En Oracle, un tipo que no existe se llama como una variable sin declarar. */
const explicarTipoDe = (x: Lugar, nombre: string) => {
  const inicio = x.piezas.findIndex((p) => palabra(p) === 'BEGIN');
  const i = enNombre(x, nombre);
  return i >= 0 && i < inicio ? explicarTipo(x, nombre) : undefined;
};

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

/** Un campo mal escrito, sin decir de qué tabla es, y el más parecido de las que lee esa consulta. */
function columnaParecida(x: Lugar, nombre: string): FalloExplicado | undefined {
  const { motor, c, o } = x;
  const i = enNombre(x, nombre);
  const p = x.piezas[i];
  if (!p || signo(x.piezas[i - 1], '.')) return undefined;
  const { fuentes } = escenaEn(motor, c, o, p.desde);
  const otro = parecido(
    nombre,
    fuentes.flatMap((f) => f.columnas ?? []).map((y) => y.nombre),
  );
  if (!otro) return undefined;
  return {
    que: tr('{nombre} no existe', { nombre: o.sql.slice(p.desde, p.hasta) }),
    como: tr('¿Era {otro}?', { otro }),
    linea: lineaEn(o.sql, p.desde),
    arreglo: {
      etiqueta: tr('Cambiar por {nombre}', { nombre: otro }),
      aplicar: enCodigo(o, p, nombreEscrito(motor, otro)),
    },
  };
}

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
    if (alias !== null && motor === 'sqlserver' && /^(new|old)$/i.test(alias)) {
      const enFilas = /new/i.test(alias) ? 'inserted' : 'deleted';
      return {
        que: tr('SQL Server no tiene {nombre}', { nombre: alias.toUpperCase() }),
        como: tr('Las filas están en la tabla {tabla}: úsala en un FROM o un JOIN.', {
          tabla: enFilas,
        }),
        ...linea,
      };
    }
    const deAlias = alias === null ? undefined : conPista(alias);
    if (deAlias) return dePista(deAlias);
    const lugar = lugarDe(motor, c, o, fallo.linea);
    const tipo =
      /type "([^"]+)" does not exist|Unknown data type: '([^']+)'|Cannot find data type ([^\s.]+)/i.exec(
        mensaje,
      );
    const deTipo =
      deEste && tipo && explicarTipo(lugar, ultimo(tipo[1] ?? tipo[2] ?? tipo[3] ?? ''));
    if (deTipo) return deTipo;
    if (/PLS-00049|ORA-04082/.test(mensaje) && deEste && !/\bEACH\s+ROW\b/i.test(o.sql)) {
      return {
        que: tr('Falta FOR EACH ROW'),
        como: tr('Sin eso, el trigger corre una vez por sentencia y no tiene :NEW ni :OLD.'),
        ...linea,
      };
    }
    const variable = buscar(NO_EXISTE.variable, mensaje);
    const campo = variable === null ? buscar(NO_EXISTE.campo, mensaje) : null;
    // Para Oracle, una función que no existe es un campo que no existe.
    const llamada = motor === 'oracle' && campo && deEste && seLlama(lugar, campo) ? campo : null;
    const nombre = llamada === null ? (variable ?? campo) : null;
    if (nombre !== null) {
      const corto = ultimo(nombre);
      const deNombre =
        deEste &&
        (explicarNombre(lugar, nombre.split('.')[0] ?? '') ?? explicarNombre(lugar, corto));
      if (deNombre) return deNombre;
      const ajena = deEste && deOtroMotor(motor, c, o, corto, fallo.linea);
      if (ajena) return ajena;
      const pista = conPista(corto) ?? conPista(`@${corto}`);
      if (pista) return dePista(pista);
      const deVariable = motor === 'oracle' && deEste ? explicarTipoDe(lugar, corto) : undefined;
      if (deVariable) return deVariable;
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
      const parecida = variable === null && deEste ? columnaParecida(lugar, corto) : undefined;
      if (parecida) return parecida;
      return {
        que: tr('{nombre} no existe', { nombre: corto }),
        como:
          variable !== null
            ? tr('Revisa cómo está escrito. Si es una variable, declárala antes de usarla.')
            : tr(
                'No es un campo de las tablas de esa consulta, ni un parámetro, ni una variable. Revisa cómo está escrito.',
              ),
        ...(fallo.linea === undefined && deEste ? enLinea(lugar, corto) : linea),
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
    const rutina = llamada ?? buscar(NO_EXISTE.rutina, mensaje);
    if (rutina !== null) {
      const corto = ultimo(rutina);
      const suya = c.objetos?.find((x) => clave(x.nombre) === clave(corto) && x.clase !== 'vista');
      if (suya) {
        return {
          que: tr('{nombre} no se pudo llamar con esos valores', { nombre: corto }),
          como: tr('Compara cuántos valores recibe y de qué tipo son con los de su {clase}.', {
            clase: enMedio(nombreClase(suya.clase)),
          }),
          ...linea,
        };
      }
      const ajena = deEste && deOtroMotor(motor, c, o, corto, fallo.linea);
      if (ajena) return ajena;
      return {
        que: tr('No hay una función o un procedimiento que se llame {nombre}', { nombre: corto }),
        como: tr(
          'Revisa cómo está escrito. Si está en tu base, agrégalo al diagrama para probar con él.',
        ),
        ...(fallo.linea === undefined && deEste ? enLinea(lugar, corto) : linea),
      };
    }
    if (
      deEste &&
      /derived table must have its own alias|subquery in FROM must have an alias/i.test(mensaje)
    ) {
      const suya = sinNombre(lugar);
      if (suya) return suya;
    }
    // `==` y los demás signos de otro lenguaje.
    if (
      deEste &&
      /operator does not exist: .* ==|unrecognized configuration parameter/i.test(mensaje)
    ) {
      const suyo = mirarAntes({ ...lugar, donde: enPrimera(lugar), posibles: [] });
      if (suyo) return suyo;
    }
    const caso = CASOS.find((x) => x.patron.test(mensaje));
    const dentro = deEste && /duplicate declaration/i.test(mensaje) && declaraDentro(lugar);
    if (dentro) return dentro;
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
