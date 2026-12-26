import { type Parametro, parametrosDe } from '../codigo/firma.ts';
import { leerTrigger } from '../codigo/trigger.ts';
import type { ContenidoDiagrama, Objeto, Tabla } from '../diagrama.ts';
import { trNombre } from '../idioma.ts';
import type { Motor } from '../motor.ts';
import { sqlDe } from '../objetos.ts';
import { NOMBRAR } from '../renombrar.ts';
import type { MotorSql } from '../tipos.ts';
import { analizar } from '../uso.ts';
import { Ejemplos, FILAS_DE_EJEMPLO, insertar, valorDeTipo, valorSql } from './ejemplos.ts';

/** Lo que se ejecuta para probar un objeto, escrito de una vez con valores de ejemplo. */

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
  const suyo = leerTrigger(motor, o.sql);
  const nombre = suyo?.tabla.toLowerCase();
  const tabla = c.tablas.find((t) => t.nombre.toLowerCase() === nombre);
  if (!suyo || !tabla) return null;
  const eventos = suyo.eventos
    .map((x) => x.evento)
    .filter((x) => /^(INSERT|UPDATE|DELETE)$/.test(x));
  return { tabla, eventos };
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
      return `SELECT ${llamar} AS ${NOMBRAR[motor](trNombre('resultado'))}${motor === 'oracle' ? ' FROM dual' : ''};`;
    }
  }
}
