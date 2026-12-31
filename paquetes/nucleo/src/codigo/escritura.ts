import { tr } from '../idioma.ts';
import type { Pieza } from '../importar/lexico.ts';
import { nombreMotor } from '../motor.ts';
import { enCodigo } from '../revision-objetos.ts';
import { deOtroMotor, ordenAjena } from './ajeno.ts';
import { bloques, declaraDentro, puntoYComa, sinSegunda } from './bloques.ts';
import { cabecera, tipoMalo } from './cabecera.ts';
import type { Sentencia } from './consulta.ts';
import type { FalloExplicado } from './fallos.ts';
import {
  antesDe,
  type Cambio,
  cambiar,
  conThen,
  deMysql,
  deRutina,
  dicho,
  enVezDe,
  es,
  type Lugar,
  lineaDe,
  poner,
  quitar,
  type Regla,
  sentenciaDe,
  vistas,
  w,
} from './lugar.ts';
import { nombreEscrito } from './palabras.ts';
import { DOLARES, esNombre, lineaEn, palabra, signo } from './piezas.ts';
import { falta } from './sentencia.ts';

/**
 * Por qué el motor no entendió un texto. Solo se usa cuando ya lo rechazó: casi todo esto se
 * parece a código que sí funciona.
 */

/** Una comilla, un `$$` o un comentario que no se cierran. */
const sinCerrar: Regla = (x) => {
  const { sql } = x.o;
  const i = x.piezas.findIndex((p) => {
    const abre = sql[p.desde] ?? '';
    if (p.clase !== 'texto' && p.clase !== 'nombre') return false;
    if (!/['"`[]/.test(abre)) return false;
    return p.hasta - p.desde < 2 || sql[p.hasta - 1] !== (abre === '[' ? ']' : abre);
  });
  if (i >= 0) {
    return dicho(
      x,
      i,
      tr('Hay una comilla sin cerrar'),
      tr(
        'Agrega la comilla donde termina el texto. Lo que sigue se está leyendo como parte de él.',
      ),
    );
  }
  const dolares = x.piezas.flatMap((p, n) => (signo(p, DOLARES) ? [n] : []));
  if (x.motor === 'postgresql' && dolares.length % 2) {
    const abre = dolares.at(-1) ?? 0;
    const cual = sql.slice(x.piezas[abre]?.desde, x.piezas[abre]?.hasta);
    return dicho(
      x,
      abre,
      tr('Falta el {dolares} que cierra', { dolares: cual }),
      tr('El cuerpo empieza y termina con {dolares}: ponlo después del último END.', {
        dolares: cual,
      }),
      poner([sql.trimEnd().length, sql.length, `\n${cual}`]),
    );
  }
  const quedo = sql.slice(x.piezas.at(-1)?.hasta ?? 0);
  if (quedo.includes('/*') && !quedo.includes('*/')) {
    return {
      que: tr('Hay un comentario sin cerrar'),
      como: tr('Cada /* termina con su */.'),
      linea: lineaEn(sql, sql.length - quedo.length + quedo.indexOf('/*') + 1),
    };
  }
  return undefined;
};

/** Órdenes de los programas de cada base, que no son parte del objeto. */
const deConsola: Regla = (x) => {
  const { sql } = x.o;
  if (deMysql(x.motor) && /^\s*DELIMITER\b/im.test(sql)) {
    const marca = /^\s*DELIMITER\s+(\S+)/im.exec(sql)?.[1] ?? '';
    const limpio = sql.replace(/^[ \t]*DELIMITER\b.*$/gim, '').trimEnd();
    const nuevo = (limpio.endsWith(marca) ? limpio.slice(0, -marca.length) : limpio).trim();
    return dicho(
      x,
      0,
      tr('DELIMITER no hace falta aquí'),
      tr('Es una orden del programa de consola. Esquemia la agrega sola en el script.'),
      quitar([0, sql.length, nuevo]),
    );
  }
  const suelta =
    x.motor === 'sqlserver'
      ? /^[ \t]*GO[ \t]*;?[ \t]*$/im
      : x.motor === 'oracle'
        ? /^[ \t]*\/[ \t]*$/m
        : null;
  const m = suelta?.exec(sql);
  if (!m) return undefined;
  const [marca] = m;
  const ultima = !sql.slice(m.index + marca.length).trim();
  return {
    que: tr('{palabra} no va dentro del objeto', { palabra: marca.trim() }),
    como: ultima
      ? tr('Es una orden del programa de consola. Esquemia la agrega sola en el script.')
      : tr('Separa objetos en un script. Lo que sigue va en otro objeto.'),
    linea: lineaEn(sql, m.index + marca.search(/\S/) + 1),
    ...(ultima && {
      arreglo: {
        etiqueta: tr('Quitarlo'),
        aplicar: enCodigo(x.o, { desde: m.index, hasta: sql.length }, ''),
      },
    }),
  };
};

/** Signos y palabras que son de otro lenguaje o de otro motor. */
const deOtro: Regla = (x) => {
  const { motor, piezas, o } = x;
  const { sql } = o;
  const suyas = vistas(x);
  for (const i of suyas) {
    const p = piezas[i] as Pieza;
    const junto = piezas[i + 1]?.desde === p.hasta;
    if (es(x, i, '/') && es(x, i + 1, '/') && junto) {
      return dicho(
        x,
        i,
        tr('Los comentarios no empiezan con //'),
        tr('Un comentario de una línea empieza con dos guiones y un espacio.'),
        cambiar('--', enVezDe(x, i, '--', i + 1)),
      );
    }
    if (es(x, i, '=') && es(x, i + 1, '=') && junto) {
      return dicho(
        x,
        i,
        tr('Para comparar se usa un solo ='),
        tr('El == es de otros lenguajes.'),
        cambiar('=', enVezDe(x, i, '=', i + 1)),
      );
    }
    if (es(x, i, '{') || es(x, i, '}')) {
      return dicho(
        x,
        i,
        tr('Aquí no se usan llaves'),
        conThen(motor)
          ? tr('Un IF se escribe IF … THEN … END IF.')
          : tr('Lo que va junto se escribe entre BEGIN y END.'),
      );
    }
    if (es(x, i, '`') || (es(x, i, '[') && motor !== 'postgresql' && motor !== 'sqlserver')) {
      return conComillas(x, i);
    }
    if (
      es(x, i, '[') &&
      x.donde === i &&
      /^[[,.(]?$|^(SELECT|FROM|JOIN|INTO|UPDATE)$/.test(w(x, i - 1) || (piezas[i - 1]?.valor ?? ''))
    ) {
      return conComillas(x, i);
    }
    const palabraDe = w(x, i);
    const seguido = { oracle: 'ELSIF', sqlserver: 'ELSE IF' }[motor as string];
    if (palabraDe === 'ELSEIF' && seguido) {
      return dicho(
        x,
        i,
        tr('{palabra} no es una palabra del motor', { palabra: palabraDe }),
        tr('¿Era {otro}?', { otro: seguido }),
        cambiar(seguido, enVezDe(x, i, seguido)),
      );
    }
    if (palabraDe === 'TOP' && w(x, i - 1) === 'SELECT' && motor !== 'sqlserver') {
      const n = piezas[i + 1];
      const cuantas = n?.clase === 'numero' ? n.valor : 'n';
      return dicho(
        x,
        i,
        tr('TOP es de SQL Server'),
        tr('Aquí se escribe {otro}, al final de la consulta.', {
          otro: motor === 'oracle' ? `FETCH FIRST ${cuantas} ROWS ONLY` : `LIMIT ${cuantas}`,
        }),
      );
    }
    if (palabraDe === 'LIMIT' && (motor === 'sqlserver' || motor === 'oracle')) {
      const n = piezas[i + 1];
      const cuantas = n?.clase === 'numero' ? n.valor : 'n';
      const otro =
        motor === 'oracle' ? `FETCH FIRST ${cuantas} ROWS ONLY` : `SELECT TOP (${cuantas})`;
      return dicho(
        x,
        i,
        tr('{motor} no tiene LIMIT', { motor: nombreMotor(motor) }),
        motor === 'oracle'
          ? tr('Aquí se escribe {otro}, al final de la consulta.', { otro })
          : tr('Aquí se escribe {otro}, al principio de la consulta.', { otro }),
        motor === 'oracle' && n?.clase === 'numero'
          ? cambiar(otro, enVezDe(x, i, otro, i + 1))
          : undefined,
      );
    }
    if (
      signo(piezas[i + 1], '(') &&
      p.clase === 'palabra' &&
      x.donde >= 0 &&
      Math.abs(i - x.donde) < 2
    ) {
      const empieza = x.sentencias.some((s) => s.desde === i);
      const otra = empieza ? null : deOtroMotor(motor, x.c, o, sql.slice(p.desde, p.hasta));
      if (otra) return otra;
    }
  }
  const s = sentenciaDe(x, x.donde >= 0 ? x.donde : (suyas[0] ?? -1));
  const aqui = s && ordenAjena(motor, s.primera);
  if (s && aqui) {
    return dicho(
      x,
      s.desde,
      tr('{motor} no tiene {nombre}', { motor: nombreMotor(motor), nombre: s.primera }),
      tr('Aquí se escribe así: {otro}', { otro: aqui }),
    );
  }
  if (s?.primera === 'FOR' && motor === 'mysql') {
    return dicho(
      x,
      s.desde,
      tr('{nombre} se escribe distinto en {motor}', { motor: nombreMotor(motor), nombre: 'FOR' }),
      tr('Aquí se escribe así: {otro}', { otro: 'WHILE i <= 3 DO … SET i = i + 1; END WHILE;' }),
    );
  }
  if (s?.primera === 'START' && motor === 'oracle') {
    return dicho(
      x,
      s.desde,
      tr('{motor} no tiene {nombre}', { motor: nombreMotor(motor), nombre: 'START TRANSACTION' }),
      tr('En Oracle, la transacción empieza sola con el primer cambio.'),
      quitar(enVezDe(x, s.desde, '', s.hasta)),
    );
  }
  if (s && motor === 'sqlite' && /^(SET|IF|DECLARE|WHILE|CALL)$/.test(s.primera)) {
    return dicho(
      x,
      s.desde,
      tr('{motor} no tiene {nombre}', { motor: 'SQLite', nombre: s.primera }),
      tr(
        'Un trigger de SQLite solo lleva INSERT, UPDATE, DELETE y SELECT. La condición va en WHEN, antes del BEGIN.',
      ),
    );
  }
  if (s && deRutina(x) && motor === 'oracle' && /^(CREATE|ALTER|DROP)$/.test(s.primera)) {
    if (s.desde > 0) {
      return dicho(
        x,
        s.desde,
        tr('En Oracle, {palabra} no va suelto en el código', { palabra: s.primera }),
        tr("Escríbelo como texto: EXECUTE IMMEDIATE '…';"),
      );
    }
  }
  return undefined;
};

/** Nombres con las comillas de otro motor: `a` o [a]. */
function conComillas(x: Lugar, i: number): FalloExplicado {
  const { motor, o } = x;
  const { sql } = o;
  const cambios: Cambio[] = [];
  const patron = /`([^`\n]+)`|\[([\p{L}_][^\]\n]*)\]/gu;
  for (const m of sql.matchAll(patron)) {
    // Dentro de un texto, o el lugar de un arreglo de PostgreSQL: `lista[n]`.
    if (x.piezas.some((p) => p.clase === 'texto' && p.desde <= m.index && m.index < p.hasta))
      continue;
    if (/[\p{L}\p{N}_\])]/u.test(sql[m.index - 1] ?? '')) continue;
    cambios.push([m.index, m.index + m[0].length, nombreEscrito(motor, m[1] ?? m[2] ?? '')]);
  }
  const comilla = deMysql(motor) ? '`nombre`' : motor === 'sqlserver' ? '[nombre]' : '"nombre"';
  return dicho(
    x,
    i,
    tr('Esas comillas son de otro motor'),
    tr('En {motor}, un nombre va solo, o como {ejemplo} si lleva espacios.', {
      motor: nombreMotor(motor),
      ejemplo: comilla,
    }),
    cambios.length ? { etiqueta: tr('Cambiarlas'), cambios } : undefined,
  );
}

/** `x = 1` donde el motor lo escribe de otra forma. */
const asignar: Regla = (x) => {
  if (x.motor === 'sqlite' || !deRutina(x)) return undefined;
  return enCadaUna(x, (s) => asignarEn(x, s));
};

/** La sentencia que señaló el motor o, si no dijo cuál, las de esas líneas. */
function enCadaUna(
  x: Lugar,
  mirar: (s: Sentencia) => FalloExplicado | undefined,
): FalloExplicado | undefined {
  const suyas = vistas(x);
  const cuales =
    x.donde >= 0
      ? [sentenciaDe(x, x.donde)]
      : x.sentencias.filter(
          (s) => suyas.includes(s.desde) && lineaDe(x, s.hasta) >= (x.linea ?? 0),
        );
  for (const s of cuales) {
    const suyo = s && mirar(s);
    if (suyo) return suyo;
  }
  return undefined;
}

function asignarEn(x: Lugar, s: Sentencia): FalloExplicado | undefined {
  const { motor, piezas } = x;
  const conSet = s.primera === 'SET';
  const i = s.desde + Number(conSet);
  if (!esNombre(piezas[i])) return undefined;
  const dosPuntos = es(x, i + 1, ':') && es(x, i + 2, '=');
  const igual = dosPuntos ? i + 2 : es(x, i + 1, '=') ? i + 1 : -1;
  if (igual < 0) return undefined;
  const nombre = x.o.sql.slice(piezas[i]?.desde, piezas[i]?.hasta);
  const signoIgual = (texto: string) => enVezDe(x, i + 1, texto, igual);
  if (motor === 'oracle' || motor === 'postgresql') {
    if (dosPuntos && !conSet) return undefined;
    return dicho(
      x,
      s.desde,
      tr('Una variable se cambia con :='),
      tr('Escríbelo como {ejemplo}', { ejemplo: `${nombre} := valor;` }),
      cambiar(':=', signoIgual(':='), ...(conSet ? [enVezDe(x, s.desde, '')] : [])),
    );
  }
  if (motor === 'sqlserver' && conSet && !dosPuntos && !nombre.startsWith('@')) {
    return dicho(
      x,
      i,
      tr('A {nombre} le falta la @', { nombre }),
      tr('En SQL Server, los parámetros y las variables empiezan con @.'),
      poner(antesDe(x, i, '@')),
    );
  }
  if (conSet && !dosPuntos) return undefined;
  return dicho(
    x,
    s.desde,
    conSet ? tr('Aquí va =, no :=') : tr('Falta SET'),
    tr('Una variable se cambia con SET: {ejemplo}', { ejemplo: `SET ${nombre} = valor;` }),
    {
      etiqueta: conSet ? tr('Cambiar por {nombre}', { nombre: '=' }) : tr('Ponerlo'),
      cambios: [
        ...(conSet ? [] : [antesDe(x, s.desde, 'SET ')]),
        ...(dosPuntos && motor === 'sqlserver' ? [signoIgual('=')] : []),
        ...(dosPuntos && conSet && motor !== 'sqlserver' ? [signoIgual('=')] : []),
      ],
    },
  );
}

/** Un campo repetido, un alias, y otros nombres que no son lo que parecen. */
export function explicarNombre(x: Lugar, nombre: string): FalloExplicado | undefined {
  const { motor, piezas, o } = x;
  const mismo = (p: Pieza | undefined) => p?.valor.toLowerCase() === nombre.toLowerCase();
  const { sql } = o;
  const i = piezas.findIndex((p) => mismo(p) && p.clase === 'nombre' && sql[p.desde] === '"');
  if (i >= 0 && !deMysql(motor)) {
    const texto = `'${nombre.replaceAll("'", "''")}'`;
    const p = piezas[i];
    const compara =
      (piezas[i - 1]?.clase === 'signo' && /^[=<>,(|]$/.test(piezas[i - 1]?.valor ?? '')) ||
      /^(LIKE|IN|THEN|ELSE|RETURN)$/.test(w(x, i - 1));
    if (p && compara) {
      return dicho(
        x,
        i,
        tr('Los textos van entre comillas simples'),
        tr('Las comillas dobles son para nombres de campos y tablas.'),
        cambiar(texto, [p.desde, p.hasta, texto]),
      );
    }
  }
  if (motor === 'oracle' && /^(new|old)$/i.test(nombre)) {
    const n = piezas.findIndex((p, k) => mismo(p) && es(x, k + 1, '.') && !es(x, k - 1, ':'));
    if (n >= 0 && o.clase === 'trigger') {
      const cambios = piezas.flatMap((p, k): Cambio[] =>
        k > 0 && /^(NEW|OLD)$/.test(palabra(p)) && es(x, k + 1, '.') && !es(x, k - 1, ':') && k >= n
          ? [antesDe(x, k, ':')]
          : [],
      );
      return dicho(
        x,
        n,
        tr('En Oracle se escribe :{nombre}', { nombre: nombre.toUpperCase() }),
        tr('Dentro del trigger, la fila lleva dos puntos antes.'),
        poner(...cambios),
      );
    }
  }
  const usado = piezas.findIndex(
    (p, k) => mismo(p) && w(x, k - 1) !== 'AS' && !es(x, k - 1, '.') && !es(x, k + 1, '('),
  );
  const s = sentenciaDe(x, usado);
  if (!s) return undefined;
  const g = s.grupos.find((y) => y.piezas.includes(usado));
  const propio = g?.piezas.some((k) => mismo(piezas[k]) && w(x, k - 1) === 'AS');
  if (propio && g?.piezas.some((k) => k < usado && w(x, k) === 'WHERE')) {
    return dicho(
      x,
      usado,
      tr('WHERE todavía no conoce a {nombre}', {
        nombre: sql.slice(piezas[usado]?.desde, piezas[usado]?.hasta),
      }),
      tr('Es un alias del SELECT, y WHERE va antes. Repite ahí la operación completa.'),
    );
  }
  const consulta = g?.piezas.find((k) => w(x, k) === 'SELECT');
  if (consulta !== undefined && !s.grupos.some((y) => y.piezas.some((k) => w(x, k) === 'FROM'))) {
    return dicho(
      x,
      usado,
      tr('A esta consulta le falta el FROM'),
      tr('Agrega FROM y la tabla de la que salen los campos.'),
    );
  }
  return undefined;
}

const COMILLAS: readonly Regla[] = [sinCerrar, deConsola];
const PRIMERO: readonly Regla[] = [
  cabecera,
  deOtro,
  declaraDentro,
  asignar,
  sinSegunda,
  puntoYComa,
];
const DESPUES: readonly Regla[] = [falta, bloques];

const primeraDe = (reglas: readonly Regla[]) => (x: Lugar) => {
  for (const regla of reglas) {
    const suyo = regla(x);
    if (suyo) return suyo;
  }
  return undefined;
};

/** Antes de contar paréntesis: una comilla abierta los esconde. */
export const mirarComillas = primeraDe(COMILLAS);
/** Antes y después de buscar una palabra mal escrita. */
export const mirarAntes = primeraDe(PRIMERO);
export const mirarDespues = primeraDe(DESPUES);

/** Una variable con un tipo que no existe: `DECLARE x INTT`. */
export const mirarTipo: Regla = (x) => {
  const s = sentenciaDe(x, x.donde);
  if (s?.primera !== 'DECLARE') return undefined;
  const tipo = x.piezas.findIndex(
    (p, i) =>
      i > s.desde + 1 && !signo(p, ',') && !signo(x.piezas[i - 1], ',') && p.clase === 'palabra',
  );
  return tipo === x.donde || tipo + 1 === x.donde ? tipoMalo(x, tipo) : undefined;
};
