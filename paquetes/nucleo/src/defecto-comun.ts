import type { Campo } from './diagrama.ts';
import { tr } from './idioma.ts';
import { type Defecto, fechaValida, HORA } from './mysql.ts';
import type { Clase, TipoComun } from './tipos-comun.ts';

/** Cómo escribe un motor los valores que no son un número. */
export interface ReglasDefecto {
  texto(valor: string): string;
  booleano: { si: string; no: string };
  fecha(valor: string): string;
  /** Si falta, el motor no tiene un tipo para eso. */
  hora?(valor: string): string;
  momento(valor: string, campo: Campo): string;
  /** Cuántas letras cuenta el motor en un texto. */
  largo?(valor: string, campo: Campo): number;
  binario(hexadecimal: string): string;
  /** Lo que se puede escribir sin paréntesis, como `CURRENT_TIMESTAMP`, y en qué se convierte. */
  funciones: Partial<Record<Clase, { admite: RegExp; sql: string; nombre: string }>>;
  /** Tipo con sus parámetros, para decir en qué no cabe. */
  tipo(campo: Campo): string;
  cerrada(expresion: string): boolean;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function literal(campo: Campo, tipo: TipoComun, texto: string, r: ReglasDefecto): Defecto {
  const escrito = texto.trim();
  const noCabe: Defecto = { error: tr('no cabe en {tipoSql}', { tipoSql: r.tipo(campo) }) };
  const funcion = r.funciones[tipo.clase]?.nombre ?? '';
  switch (tipo.clase) {
    case 'entero': {
      if (!/^[+-]?\d{1,40}$/.test(escrito)) return { error: tr('debe ser un número entero') };
      const valor = BigInt(escrito.replace('+', ''));
      const [minimo, maximo] = tipo.rango ?? [valor, valor];
      return valor < minimo || valor > maximo ? noCabe : { sql: String(valor) };
    }
    case 'decimal': {
      const [, enteros] = /^[+-]?(\d{1,1000})(?:\.\d{1,1000})?$/.exec(escrito) ?? [];
      if (!enteros) return { error: tr('debe ser un número') };
      const [precision, escala = 0] = (campo.parametros || tipo.porOmision || '')
        .split(',')
        .map(Number);
      if (tipo.rango && BigInt(enteros) > tipo.rango[1]) return noCabe;
      return precision && enteros.replace(/^0+/, '').length > precision - escala
        ? noCabe
        : { sql: escrito.replace('+', '') };
    }
    case 'flotante':
      if (!/^[+-]?\d+(\.\d+)?(e[+-]?\d{1,2})?$/i.test(escrito)) {
        return { error: tr('debe ser un número') };
      }
      return Number.isFinite(tipo.simple ? Math.fround(+escrito) : +escrito)
        ? { sql: escrito.replace(/^\+/, '') }
        : noCabe;
    case 'booleano':
      if (/^(true|1)$/i.test(escrito)) return { sql: r.booleano.si };
      return /^(false|0)$/i.test(escrito)
        ? { sql: r.booleano.no }
        : { error: tr('debe ser TRUE o FALSE') };
    case 'texto':
      return campo.parametros &&
        (r.largo?.(texto, campo) ?? [...texto].length) > Number(campo.parametros)
        ? noCabe
        : { sql: r.texto(texto) };
    case 'valores':
      return campo.valores.includes(texto)
        ? { sql: r.texto(texto) }
        : { error: tr('debe ser uno de los valores permitidos') };
    case 'fecha':
      return fechaValida(escrito)
        ? { sql: r.fecha(escrito) }
        : { error: tr('debe ser una fecha como 2026-01-31, o {funcion}', { funcion }) };
    case 'hora':
      return HORA.test(escrito) && r.hora
        ? { sql: r.hora(escrito) }
        : { error: tr('debe ser una hora como 08:30:00, o {funcion}', { funcion }) };
    case 'momento': {
      const [fecha = '', hora] = escrito.split(/[ T](.*)/s);
      return fechaValida(fecha) && (hora === undefined || HORA.test(hora))
        ? { sql: r.momento(escrito, campo) }
        : { error: tr('debe ser {funcion} o una fecha como 2026-01-31 08:30:00', { funcion }) };
    }
    case 'uuid':
      return UUID.test(escrito)
        ? { sql: r.texto(escrito) }
        : { error: tr('debe ser un UUID, o {funcion}', { funcion }) };
    case 'json':
      try {
        JSON.parse(texto);
        return { sql: r.texto(texto) };
      } catch {
        return { error: tr('no es un JSON válido') };
      }
    case 'binario': {
      const [, hexadecimal] = /^(?:0x|\\x|x')?((?:[0-9a-f]{2})*)'?$/i.exec(escrito) ?? [];
      if (hexadecimal === undefined) {
        return { error: tr('debe ser una lista de bytes como 0x1f2e') };
      }
      return campo.parametros && hexadecimal.length / 2 > Number(campo.parametros)
        ? noCabe
        : { sql: r.binario(hexadecimal) };
    }
  }
  return { error: tr('este tipo solo admite una expresión entre paréntesis') };
}

/** Convierte lo que la persona escribió como valor por defecto en su cláusula SQL. */
export function defectoComun(campo: Campo, tipo: TipoComun, reglas: ReglasDefecto): Defecto {
  const escrito = campo.porDefecto?.trim() ?? '';
  if (campo.porDefecto === null || campo.autoincremento) return { sql: '' };
  const conValor = (d: Defecto): Defecto => ('sql' in d ? { sql: `DEFAULT ${d.sql}` } : d);
  if (/^null$/i.test(escrito)) {
    return campo.nulo ? conValor({ sql: 'NULL' }) : { error: tr('el campo no acepta NULL') };
  }
  if (escrito.startsWith('(') && escrito.endsWith(')')) {
    return reglas.cerrada(escrito.slice(1, -1))
      ? conValor({ sql: escrito })
      : { error: tr('la expresión no está bien cerrada') };
  }
  // Quien ya conoce SQL suele escribir las comillas.
  const entreComillas = /^N?'(.*)'$/s.exec(escrito);
  const texto = entreComillas ? (entreComillas[1] ?? '').replaceAll("''", "'") : campo.porDefecto;
  const funcion = reglas.funciones[tipo.clase];
  if (!entreComillas && funcion?.admite.test(escrito)) return conValor({ sql: funcion.sql });
  return conValor(literal(campo, tipo, texto, reglas));
}

/** Con qué comillas cita un nombre cada motor. */
export type Comillas = 'dobles' | 'corchetes' | 'todas';

const CITADOS: Record<Comillas, string> = {
  dobles: '"(?:[^"]|"")*"',
  corchetes: String.raw`"(?:[^"]|"")*"|\[(?:[^\]]|\]\])*\]`,
  todas: String.raw`"(?:[^"]|"")*"|\[[^\]]*\]|\`(?:[^\`]|\`\`)*\``,
};

const sinComillas = (citado: string) => {
  const cierre = citado.at(-1) ?? '';
  return citado.slice(1, -1).replaceAll(cierre + cierre, cierre);
};

/** Cambia los textos por `''` y los nombres entre comillas por lo que devuelva `alNombrar`. */
export const sinTextosComun = (
  expresion: string,
  comillas: Comillas,
  alNombrar = (_: string) => ' x ',
) =>
  expresion.replace(new RegExp(`'(?:[^']|'')*'|${CITADOS[comillas]}`, 'g'), (trozo) =>
    trozo.startsWith("'") ? "''" : alNombrar(sinComillas(trozo)),
  );

/**
 * Comprueba que una expresión se pueda poner entre paréntesis sin cerrarlos antes de tiempo ni
 * comentar el resto del script.
 */
export function expresionCerradaComun(expresion: string, comillas: Comillas): boolean {
  const limpia = sinTextosComun(expresion, comillas).replaceAll("''", ' x ');
  if (/['"`;\\\0[\]{}]|--|\/\*/.test(limpia) || !limpia.trim()) return false;
  // Una línea con solo GO o una barra parte el script en SQL Server y en Oracle.
  if (/^\s*(go(\s+\d+)?|\/)\s*$/im.test(expresion)) return false;
  let nivel = 0;
  for (const letra of limpia) {
    if (letra === '(') nivel++;
    if (letra === ')' && --nivel < 0) return false;
  }
  return nivel === 0;
}
