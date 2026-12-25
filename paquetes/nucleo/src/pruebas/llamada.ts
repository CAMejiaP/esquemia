import type { ContenidoDiagrama, Objeto, Tabla } from '../diagrama.ts';
import type { Pieza } from '../importar/lexico.ts';
import type { Motor } from '../motor.ts';
import { cabeceraDe, partesDe, sqlDe } from '../objetos.ts';
import { NOMBRAR } from '../renombrar.ts';
import type { MotorSql } from '../tipos.ts';
import { analizar } from '../uso.ts';
import { Ejemplos, FILAS_DE_EJEMPLO, insertar, valorDeTipo, valorSql } from './ejemplos.ts';

/** Lo que se ejecuta para probar un objeto, escrito de una vez con valores de ejemplo. */

export interface Parametro {
  nombre: string;
  tipo: string;
  modo: 'entra' | 'sale' | 'ambos';
}

const palabra = (p: Pieza | undefined) => (p?.clase === 'palabra' ? p.valor.toUpperCase() : '');

function suya(motor: MotorSql, sql: string, clase: Objeto['clase']): Pieza[] {
  try {
    return partesDe(motor, sql).find((p) => cabeceraDe(p)?.clase === clase) ?? [];
  } catch {
    return [];
  }
}

/** Los parámetros de una función o un procedimiento, tal como están escritos. */
export function parametrosDe(motor: MotorSql, o: Objeto): Parametro[] {
  const piezas = suya(motor, o.sql, o.clase);
  const cabecera = cabeceraDe(piezas);
  if (!cabecera) return [];
  let i = piezas.findIndex((p) => p.desde === cabecera.desde) + 1;
  // En SQL Server, un procedimiento no necesita paréntesis.
  const sueltos = motor === 'sqlserver' && piezas[i]?.valor !== '(';
  if (!sueltos && piezas[i]?.valor !== '(') return [];
  if (!sueltos) i++;
  const partes: Pieza[][] = [[]];
  let nivel = 0;
  for (; i < piezas.length; i++) {
    const p = piezas[i] as Pieza;
    if (p.clase === 'signo' && p.valor === '(') nivel++;
    if (p.clase === 'signo' && p.valor === ')' && --nivel < 0) break;
    if (sueltos && !nivel && /^(AS|WITH|FOR)$/.test(palabra(p)) && partes.at(-1)?.length !== 1)
      break;
    if (!nivel && p.clase === 'signo' && p.valor === ',') partes.push([]);
    else partes.at(-1)?.push(p);
  }
  return partes.flatMap((suyas) => {
    let quedan = suyas;
    const modos = new Set<string>();
    const quitarModos = () => {
      while (/^(IN|OUT|INOUT|VARIADIC|NOCOPY)$/.test(palabra(quedan[0])) && quedan.length > 1) {
        modos.add(palabra(quedan[0]));
        quedan = quedan.slice(1);
      }
    };
    quitarModos();
    // `@x` son dos piezas.
    const conArroba = quedan[0]?.valor === '@';
    const [primera] = conArroba ? quedan.slice(1) : quedan;
    if (!primera) return [];
    // En PostgreSQL el nombre es opcional: `f(int)`.
    const sinNombre = motor === 'postgresql' && quedan.length === 1;
    const nombre = sinNombre ? '' : `${conArroba ? '@' : ''}${primera.valor}`;
    if (!sinNombre) quedan = quedan.slice(conArroba ? 2 : 1);
    quitarModos();
    if (sueltos || motor === 'sqlserver') {
      if (palabra(quedan[0]) === 'AS') quedan = quedan.slice(1);
      if (quedan.some((p) => /^(OUTPUT|OUT)$/.test(palabra(p)))) modos.add('INOUT');
    }
    const fin = quedan.findIndex(
      (p) => /^(DEFAULT|OUTPUT|OUT|READONLY)$/.test(palabra(p)) || /^[=:]$/.test(p.valor),
    );
    const delTipo = fin < 0 ? quedan : quedan.slice(0, fin);
    const [desde, hasta] = [delTipo[0], delTipo.at(-1)];
    if (!desde || !hasta) return [];
    const modo = modos.has('INOUT') || (modos.has('IN') && modos.has('OUT'));
    return [
      {
        nombre,
        tipo: o.sql.slice(desde.desde, hasta.hasta),
        modo: modo ? 'ambos' : modos.has('OUT') ? 'sale' : 'entra',
      } as const,
    ];
  });
}

const NUMERICO = /int|dec|num|float|double|real|money|serial|^bit$/i;

/** Un valor de ejemplo para un parámetro. */
export function valorDeParametro(motor: MotorSql, p: Parametro): string {
  const [, tipo = '', medida = ''] = /^([^(]*)(?:\(([^)]*)\))?/.exec(p.tipo) ?? [];
  if (/%(ROW)?TYPE/i.test(p.tipo)) return /_?(id|n|num|cual|cant)/i.test(p.nombre) ? '1' : "'1'";
  const limpio = tipo.trim().replace(/\s+(unsigned|charset.*|character set.*)$/i, '');
  const valor = valorDeTipo(motor, limpio, medida.replace(/\s/g, ''), 1, p.nombre.replace('@', ''));
  if (valor === null) return 'NULL';
  if (/^\(.*\)$/s.test(valor)) return valor;
  if (/^bool/i.test(limpio)) return motor === 'sqlserver' ? '1' : 'TRUE';
  if (motor === 'oracle' && /^date$/i.test(limpio)) return `DATE '${valor.slice(0, 10)}'`;
  if (motor === 'oracle' && /^timestamp/i.test(limpio)) return `TIMESTAMP '${valor}'`;
  if (/^0x/.test(valor) && motor !== 'postgresql' && motor !== 'oracle') return valor;
  return NUMERICO.test(limpio) ? valor : `'${valor.replaceAll("'", "''")}'`;
}

const conEsquema = (motor: MotorSql, nombre: string) =>
  `${motor === 'sqlserver' ? 'dbo.' : ''}${NOMBRAR[motor](nombre)}`;

/** Lo que devuelve una función: la palabra que sigue a RETURNS. */
function devuelveFilas(motor: MotorSql, sql: string): boolean {
  if (motor === 'postgresql') return /\bRETURNS\s+(TABLE|SETOF)\b/i.test(sql);
  return motor === 'sqlserver' && /\bRETURNS\s+(@\w+\s+)?TABLE\b/i.test(sql);
}

/** Un nombre de variable que no necesita comillas. */
const variable = (p: Parametro, i: number) =>
  `${p.nombre.replace(/^@/, '').replace(/[^\p{L}\p{N}_]/gu, '_') || `p${i + 1}`}`;

function deProcedimiento(motor: MotorSql, o: Objeto): string {
  const nombre = conEsquema(motor, o.nombre);
  const todos = parametrosDe(motor, o);
  const salen = todos.filter((p) => p.modo !== 'entra');
  const valor = (p: Parametro) => valorDeParametro(motor, p);
  if (motor === 'sqlserver') {
    const lista = todos.map((p) =>
      p.modo === 'entra' ? `${p.nombre} = ${valor(p)}` : `${p.nombre} = ${p.nombre} OUTPUT`,
    );
    const llamar = `EXEC ${nombre}${lista.length ? ` ${lista.join(', ')}` : ''};`;
    if (!salen.length) return llamar;
    const declarar = salen.map((p) => `DECLARE ${p.nombre} ${p.tipo} = ${valor(p)};`);
    const ver = salen.map((p) => `${p.nombre} AS ${NOMBRAR[motor](variable(p, 0))}`);
    return [...declarar, llamar, `SELECT ${ver.join(', ')};`].join('\n');
  }
  if (motor === 'oracle') {
    const lista = todos.map((p, i) => (p.modo === 'entra' ? valor(p) : `v_${variable(p, i)}`));
    const llamar = `${nombre}${lista.length ? `(${lista.join(', ')})` : ''};`;
    if (!salen.length) return `BEGIN\n  ${llamar}\nEND;`;
    const conLargo = (t: string) => (/^n?varchar2?$/i.test(t.trim()) ? `${t}(4000)` : t);
    const declarar = todos.flatMap((p, i) =>
      p.modo === 'entra'
        ? []
        : `  v_${variable(p, i)} ${conLargo(p.tipo)}${p.modo === 'ambos' ? ` := ${valor(p)}` : ''};`,
    );
    const ver = todos.flatMap((p, i) =>
      p.modo === 'entra'
        ? []
        : `  DBMS_OUTPUT.PUT_LINE('${variable(p, i)} = ' || v_${variable(p, i)});`,
    );
    return `DECLARE\n${declarar.join('\n')}\nBEGIN\n  ${llamar}\n${ver.join('\n')}\nEND;`;
  }
  if (motor === 'postgresql') {
    return `CALL ${nombre}(${todos.map((p) => (p.modo === 'sale' ? 'NULL' : valor(p))).join(', ')});`;
  }
  const lista = todos.map((p, i) => (p.modo === 'entra' ? valor(p) : `@${variable(p, i)}`));
  const antes = todos.flatMap((p, i) =>
    p.modo === 'ambos' ? `SET @${variable(p, i)} = ${valor(p)};` : [],
  );
  const ver = todos.flatMap((p, i) => (p.modo === 'entra' ? [] : `@${variable(p, i)}`));
  return [
    ...antes,
    `CALL ${nombre}(${lista.join(', ')});`,
    ...(ver.length ? [`SELECT ${ver.join(', ')};`] : []),
  ].join('\n');
}

/** Lo que vigila un trigger y con qué. */
export function vigila(
  motor: MotorSql,
  c: ContenidoDiagrama,
  o: Objeto,
): { tabla: Tabla; eventos: string[] } | null {
  const piezas = suya(motor, o.sql, 'trigger');
  const on = piezas.findIndex(
    (p, i) => palabra(p) === 'ON' && i > 2 && !/^OF$/.test(palabra(piezas[i - 1])),
  );
  if (on < 0) return null;
  let n = on + 1;
  while (piezas[n + 1]?.valor === '.') n += 2;
  const nombre = piezas[n]?.valor.toLowerCase();
  const tabla = c.tablas.find((t) => t.nombre.toLowerCase() === nombre);
  // En SQL Server los eventos van después de la tabla.
  const donde = motor === 'sqlserver' ? piezas.slice(n + 1, n + 12) : piezas.slice(0, on);
  const corte = donde.findIndex((p) => palabra(p) === 'AS');
  const eventos = (corte < 0 ? donde : donde.slice(0, corte))
    .map(palabra)
    .filter((x) => /^(INSERT|UPDATE|DELETE)$/.test(x));
  return tabla ? { tabla, eventos } : null;
}

function deTrigger(motor: MotorSql, c: ContenidoDiagrama, o: Objeto): string {
  const suyo = vigila(motor, c, o);
  if (!suyo) return '';
  const { tabla: t, eventos } = suyo;
  const nombrar = NOMBRAR[motor];
  const ejemplos = new Ejemplos(motor, c);
  const nombre = nombrar(t.nombre);
  const mirar = `SELECT * FROM ${nombre};`;
  const clave = t.campos.find((x) => x.pk);
  const primera = ejemplos.inventada(t, 1);
  const valorClave = clave && valorSql(motor, clave, primera[clave.id] ?? '1');
  const donde =
    clave && valorClave && 'sql' in valorClave
      ? `\nWHERE ${nombrar(clave.nombre)} = ${valorClave.sql}`
      : '';
  if (!eventos.length || eventos.includes('INSERT')) {
    const sql = insertar(motor, t, ejemplos.inventada(t, FILAS_DE_EJEMPLO + 1));
    return 'sql' in sql ? `${sql.sql};` : mirar;
  }
  if (eventos.includes('UPDATE')) {
    const usados = analizar(motor, c, o).usos.filter((u) => u.tabla === t.id);
    const enClave = new Set(
      c.relaciones.flatMap((r) => r.pares.flatMap((p) => [p.origen, p.destino])),
    );
    const libres = t.campos.filter(
      (x) =>
        !x.pk && !x.unico && !enClave.has(x.id) && ejemplos.inventada(t, 2)[x.id] !== undefined,
    );
    // Mejor uno del que habla el trigger.
    const campo = libres.find((x) => usados.some((u) => u.campo === x.id)) ?? libres[0] ?? clave;
    const nueva = campo && valorSql(motor, campo, ejemplos.inventada(t, 2)[campo.id] ?? '1');
    return campo && nueva && 'sql' in nueva
      ? `UPDATE ${nombre}\nSET ${nombrar(campo.nombre)} = ${nueva.sql}${donde};`
      : mirar;
  }
  return `DELETE FROM ${nombre}${donde};`;
}

/** Con qué se prueba un objeto si la persona todavía no escribió nada. Vacío en MongoDB. */
export function llamadaInicial(motor: Motor, c: ContenidoDiagrama, o: Objeto): string {
  if (motor === 'mongodb') return '';
  const nombre = conEsquema(motor, o.nombre);
  switch (o.clase) {
    case 'vista':
      return `SELECT * FROM ${nombre};`;
    case 'trigger':
      return deTrigger(motor, c, o);
    case 'procedimiento':
      return deProcedimiento(motor, o);
    case 'funcion': {
      const sql = sqlDe(motor, c, o);
      const lista = parametrosDe(motor, o)
        .filter((p) => p.modo !== 'sale')
        .map((p) => valorDeParametro(motor, p));
      const llamar = `${nombre}(${lista.join(', ')})`;
      if (devuelveFilas(motor, sql)) return `SELECT * FROM ${llamar};`;
      return `SELECT ${llamar} AS ${NOMBRAR[motor]('resultado')}${motor === 'oracle' ? ' FROM dual' : ''};`;
    }
  }
}
