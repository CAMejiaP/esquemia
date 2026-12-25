import type { ClaseObjeto, ContenidoDiagrama, Objeto } from '../diagrama.ts';
import { type Frase, tr } from '../idioma.ts';
import { cabeceraDe, clasesDe, nombreClase, partesDe } from '../objetos.ts';
import { crearId } from '../operaciones.ts';
import type { MotorSql } from '../tipos.ts';
import { ErrorLectura, type Pieza } from './lexico.ts';

/** Las vistas, funciones, procedimientos y triggers de un script, para llevarlos al diagrama. */

const LARGO_SQL = 200_000;
const MAXIMO_OBJETOS = 1000;

const palabra = (p: Pieza | undefined) => (p?.clase === 'palabra' ? p.valor.toUpperCase() : '');
const esMysql = (motor: MotorSql) => motor === 'mysql' || motor === 'mariadb';

/** Lo que mysqldump esconde a las versiones viejas: `!50003`. Los comentarios se quedan. */
const sinMarcasMysql = (hueco: string) =>
  hueco.replace(/\/\*!\d*|\/\*[\s\S]*?\*\/|--[^\n]*|#[^\n]*|\*\//g, (x) =>
    x.startsWith('/*!') || x === '*/' ? '' : x,
  );

/** El texto entre dos piezas, como estaba escrito. */
function trozo(motor: MotorSql, script: string, piezas: Pieza[]): string {
  const [primera] = piezas;
  if (!primera) return '';
  if (!esMysql(motor)) return script.slice(primera.desde, piezas.at(-1)?.hasta);
  let texto = '';
  let i = primera.desde;
  for (const p of piezas) {
    texto += sinMarcasMysql(script.slice(i, p.desde)) + script.slice(p.desde, p.hasta);
    i = p.hasta;
  }
  return texto;
}

/** Opciones del CREATE que dicen algo de la vista o la rutina, y no solo de quién la creó. */
const CONSERVA = new Set([
  'MATERIALIZED',
  'RECURSIVE',
  'CONSTRAINT',
  'TEMP',
  'TEMPORARY',
  'FORCE',
  'NONEDITIONABLE',
  'AGGREGATE',
]);

export interface ObjetoLeido {
  clase: ClaseObjeto;
  nombre: string;
  sql: string;
  /** El script no trae su texto, o viene cortado. */
  falta: '' | 'texto' | 'final';
}

/** Lo que crea una sentencia, con el nombre sin esquema y sin quién lo creó. */
export function leerObjeto(motor: MotorSql, script: string, piezas: Pieza[]): ObjetoLeido | null {
  const cabecera = cabeceraDe(piezas);
  if (!cabecera) return null;
  const { clase, nombre } = cabecera;
  const deClase = piezas.findIndex((p) =>
    /^(VIEW|FUNCTION|PROC|PROCEDURE|TRIGGER)$/.test(palabra(p)),
  );
  const deNombre = piezas.findIndex((p) => p.desde === cabecera.desde);
  const [quees] = piezas.slice(deClase);
  const cuerpo = piezas.slice(deNombre + 1);
  const datos = { clase, nombre };
  if (!quees || !cuerpo.some((p) => p.valor !== ';')) return { ...datos, sql: '', falta: 'texto' };
  if (esMysql(motor) && clase !== 'vista' && !terminada(cuerpo)) {
    return { ...datos, sql: '', falta: 'final' };
  }
  const antes = piezas.slice(1, deClase);
  const opciones = antes.map(palabra).filter((x) => CONSERVA.has(x));
  // En Oracle el script no se deshace si falla a la mitad: con OR REPLACE se puede repetir.
  if (motor === 'oracle' && opciones[0] !== 'MATERIALIZED') opciones.unshift('OR', 'REPLACE');
  if (antes.some((p, i) => palabra(p) === 'SECURITY' && palabra(antes[i + 1]) === 'INVOKER')) {
    opciones.push('SQL', 'SECURITY', 'INVOKER');
  }
  const crear = ['CREATE', ...opciones, script.slice(quees.desde, quees.hasta).toUpperCase()];
  const [propio] = piezas.slice(deNombre);
  const resto = trozo(motor, script, [propio as Pieza, ...cuerpo])
    .replaceAll('\r\n', '\n')
    .trim();
  return { ...datos, sql: `${crear.join(' ')} ${resto}`, falta: '' };
}

/** Sin DELIMITER, un script de MySQL se corta en el primer punto y coma de la rutina. */
function terminada(cuerpo: Pieza[]): boolean {
  let abiertos = 0;
  cuerpo.forEach((p, i) => {
    const x = palabra(p);
    if (x === 'BEGIN' || x === 'CASE') abiertos += palabra(cuerpo[i - 1]) === 'END' ? 0 : 1;
    // `END IF`, `END LOOP` y los demás cierran lo que aquí no se cuenta.
    if (x === 'END' && !/^(IF|LOOP|WHILE|REPEAT)$/.test(palabra(cuerpo[i + 1]))) abiertos--;
  });
  return abiertos <= 0;
}

/** Las piezas de los parámetros de una función, para distinguir las que se llaman igual. */
function parametros(sql: string): string {
  try {
    const piezas = partesDe('postgresql', sql).flat();
    const abre = piezas.findIndex((p) => p.valor === '(');
    let nivel = 0;
    const suyas: string[] = [];
    for (const p of abre < 0 ? [] : piezas.slice(abre)) {
      nivel += Number(p.valor === '(') - Number(p.valor === ')');
      suyas.push(p.valor.toLowerCase());
      if (!nivel) break;
    }
    return suyas.join(' ');
  } catch (e) {
    if (e instanceof ErrorLectura) return '';
    throw e;
  }
}

/** La tabla de un trigger: en PostgreSQL dos tablas pueden tener uno con el mismo nombre. */
function tablaDelTrigger(sql: string): string {
  try {
    const piezas = partesDe('postgresql', sql)
      .find((x) => cabeceraDe(x)?.clase === 'trigger')
      ?.slice(1);
    let i = (piezas ?? []).findIndex((p) => palabra(p) === 'ON') + 1;
    while (piezas?.[i + 1]?.valor === '.') i += 2;
    return piezas?.[i]?.valor ?? '';
  } catch (e) {
    if (e instanceof ErrorLectura) return '';
    throw e;
  }
}

/** Dos objetos con la misma identidad son el mismo. */
export function identidad(
  motor: MotorSql | 'mongodb',
  o: Pick<Objeto, 'clase' | 'nombre' | 'sql'>,
  clave: (nombre: string) => string,
): string {
  const propia = `${o.clase}:${clave(o.nombre)}`;
  if (motor !== 'postgresql' || o.clase === 'vista') return propia;
  return `${propia}:${o.clase === 'trigger' ? tablaDelTrigger(o.sql) : parametros(o.sql)}`;
}

/** Junta los objetos de un script. Si uno sale dos veces, queda el último: así lo hace la base. */
export class Recolector {
  readonly nuevos = new Map<string, Objeto>();
  readonly sinTexto = new Map<ClaseObjeto, Set<string>>();
  private readonly motor: MotorSql;
  private readonly clave: (nombre: string) => string;
  private readonly propios: Set<string>;
  private readonly hueco: number;
  private readonly avisar: (mensaje: string, posicion?: number) => void;

  constructor(
    motor: MotorSql,
    base: ContenidoDiagrama,
    clave: (nombre: string) => string,
    avisar: (mensaje: string, posicion?: number) => void,
  ) {
    this.motor = motor;
    this.clave = clave;
    this.avisar = avisar;
    this.propios = new Set((base.objetos ?? []).map((o) => identidad(motor, o, clave)));
    this.hueco = MAXIMO_OBJETOS - (base.objetos?.length ?? 0);
  }

  /** Falso si es algo que el diagrama no guarda en este motor. */
  leer(script: string, piezas: Pieza[]): boolean {
    const leido = leerObjeto(this.motor, script, piezas);
    if (!leido || !clasesDe(this.motor).includes(leido.clase)) return false;
    const { falta, ...datos } = leido;
    const posicion = piezas[0]?.desde;
    const que = { que: `${nombreClase(datos.clase)} ${datos.nombre}` };
    if (falta === 'texto') {
      this.sinTexto.set(
        datos.clase,
        (this.sinTexto.get(datos.clase) ?? new Set()).add(this.clave(datos.nombre)),
      );
      return true;
    }
    if (falta === 'final') {
      this.avisar(
        tr(
          '{que}: el script no trae DELIMITER y se corta antes de terminar, así que no se importa.',
          que,
        ),
        posicion,
      );
      return true;
    }
    if (datos.sql.length > LARGO_SQL || datos.nombre.length > 1000) {
      this.avisar(tr('{que}: es demasiado largo, y no se importa.', que), posicion);
      return true;
    }
    const cual = identidad(this.motor, datos, this.clave);
    if (this.propios.has(cual)) {
      this.avisar(tr('{que} ya está en el diagrama, y no se cambia.', que), posicion);
      return true;
    }
    const antes = this.nuevos.get(cual);
    this.nuevos.delete(cual);
    this.nuevos.set(cual, antes ? { ...antes, ...datos } : { id: crearId(), ...datos, x: 0, y: 0 });
    return true;
  }

  borrar(clase: ClaseObjeto, nombre: string) {
    for (const [cual, o] of this.nuevos) {
      if (o.clase === clase && this.clave(o.nombre) === this.clave(nombre))
        this.nuevos.delete(cual);
    }
  }

  terminar(): Objeto[] {
    if (this.motor === 'postgresql') this.juntarFunciones();
    const todos = [...this.nuevos.values()];
    if (todos.length > this.hueco) {
      this.avisar(
        tr(
          'Un diagrama admite {maximo} vistas, funciones, procedimientos y triggers: no caben todos.',
          {
            maximo: MAXIMO_OBJETOS,
          },
        ),
      );
    }
    return todos.slice(0, Math.max(this.hueco, 0));
  }

  /** En PostgreSQL un trigger ejecuta una función. Si solo la usa él, van juntos, como en el editor. */
  private juntarFunciones() {
    const funciones = Map.groupBy(
      [...this.nuevos].filter(([, o]) => o.clase === 'funcion'),
      ([, o]) => o.nombre,
    );
    const usos = Map.groupBy(
      [...this.nuevos.values()].filter((o) => o.clase === 'trigger'),
      (o) => /\bEXECUTE\s+(?:FUNCTION|PROCEDURE)\s+([^(]+)\(/i.exec(o.sql)?.[1] ?? '',
    );
    for (const [escrito, triggers] of usos) {
      const nombre = escrito.trim().replace(/^(?:"(?:[^"]|"")+"|[^".]+)\s*\.\s*(?=.)/, '');
      const limpio = nombre.startsWith('"')
        ? nombre.slice(1, -1).replaceAll('""', '"')
        : nombre.toLowerCase();
      const [suya, ...otras] = funciones.get(limpio) ?? [];
      const [trigger, ...mas] = triggers;
      if (!suya || otras.length || !trigger || mas.length) continue;
      const sql = `${suya[1].sql.replace(/;\s*$/, '')};\n\n${trigger.sql}`;
      if (sql.length > LARGO_SQL) continue;
      trigger.sql = sql;
      this.nuevos.delete(suya[0]);
    }
  }
}

const SIN_TEXTO: Record<ClaseObjeto, [Frase, Frase]> = {
  vista: ['vista', 'vistas'],
  funcion: ['función', 'funciones'],
  procedimiento: ['procedimiento', 'procedimientos'],
  trigger: ['trigger', 'triggers'],
};

/** Lo que la cuenta ve que existe, pero no cómo está hecho. */
export const sinTexto = (cuales: Map<ClaseObjeto, Set<string>>): string =>
  tr(
    'La cuenta no puede ver cómo está hecho lo siguiente: {cuantas}. Para traerlo, importa un script de la base.',
    {
      cuantas: [...cuales]
        .map(([clase, x]) => `${x.size} ${tr(SIN_TEXTO[clase][x.size === 1 ? 0 : 1])}`)
        .join(', '),
    },
  );
