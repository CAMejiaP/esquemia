import type { Campo } from '../diagrama.ts';
import { tr } from '../idioma.ts';
import { defectoOracle, guardadoOracle, nombreOracle } from '../oracle.ts';
import { letrasLista, TIPOS_ORACLE } from '../tipos-oracle.ts';
import {
  ATRIBUTOS,
  comentar,
  comoLista,
  leerDefectoComun,
  nombreDisparador,
  pasarALista,
} from './comun.ts';
import type { Lector } from './lector.ts';
import { LEXICOS } from './lexicos.ts';
import type { Dialecto, Mesa } from './sql.ts';

/** Tipos con otro nombre que guardan lo mismo. */
const IGUALES: Record<string, Partial<Campo>> = {
  VARCHAR: { tipo: 'VARCHAR2' },
  CHARACTER: { tipo: 'CHAR' },
  INTEGER: { tipo: 'NUMBER', parametros: '38' },
  INT: { tipo: 'NUMBER', parametros: '38' },
  SMALLINT: { tipo: 'NUMBER', parametros: '38' },
  FLOAT: { tipo: 'NUMBER', parametros: '' },
  REAL: { tipo: 'NUMBER', parametros: '' },
};
const DE_LARGO_38 = ['DECIMAL', 'NUMERIC', 'DEC'];
/** Y los que cambian un poco: de estos se avisa. */
const PARECIDOS: Record<string, string> = { LONG: 'CLOB', 'LONG RAW': 'BLOB', BFILE: 'BLOB' };

function leerTipo(l: Lector, avisar: (mensaje: string) => void): Partial<Campo> {
  // Un campo calculado puede no decir su tipo: `total AS (precio * cantidad)`.
  if (['AS', 'GENERATED'].includes(l.palabra())) return { tipo: 'VARCHAR2', parametros: '255' };
  // `cliente REFERENCES cliente` toma el tipo del campo al que apunta: se sabe al final.
  if (['CONSTRAINT', 'REFERENCES'].includes(l.palabra())) return { tipo: '' };
  let nombre = l.nombreTabla().toUpperCase();
  if (nombre === 'DOUBLE') l.tomar('PRECISION');
  if (nombre === 'LONG' && l.tomar('RAW')) nombre = 'LONG RAW';
  if (/^(CHAR|CHARACTER)$/.test(nombre) && l.tomar('VARYING')) nombre = 'VARCHAR2';
  // Se puede contar en bytes o en letras: `VARCHAR2(20 BYTE)`.
  const parametros = l.esSigno('(')
    ? l
        .grupo()
        .expresion()
        .replace(/\s+(BYTE|CHAR)$/i, '')
        .replace(/\s+/g, '')
    : '';
  if (nombre === 'TIMESTAMP' && l.palabra() === 'WITH') {
    l.avanzar();
    const local = l.tomar('LOCAL') ? 'LOCAL ' : '';
    l.tomar('TIME', 'ZONE');
    return { tipo: `TIMESTAMP WITH ${local}TIME ZONE`, parametros };
  }
  if (nombre === 'INTERVAL') {
    const dias = l.una('DAY', 'YEAR') === 'DAY';
    if (l.esSigno('(')) l.grupo();
    l.tomar('TO');
    l.una('SECOND', 'MONTH');
    if (l.esSigno('(')) l.grupo();
    return { tipo: dias ? 'INTERVAL DAY TO SECOND' : 'INTERVAL YEAR TO MONTH' };
  }
  const igual = IGUALES[nombre];
  if (igual) return { parametros, ...igual };
  if (nombre === 'DOUBLE') return { tipo: 'NUMBER' };
  if (DE_LARGO_38.includes(nombre)) return { tipo: 'NUMBER', parametros: parametros || '38' };
  // `NUMBER(*, 0)` es un entero de cualquier tamaño, y `NUMBER(5, 0)` es `NUMBER(5)`.
  if (nombre === 'NUMBER') {
    return { tipo: nombre, parametros: parametros.replace('*', '38').replace(/,0$/, '') };
  }
  if (nombre === 'CHAR' || nombre === 'NCHAR') {
    return { tipo: nombre, parametros: parametros || '1' };
  }
  if (TIPOS_ORACLE.some((t) => t.nombre === nombre && nombre !== 'ENUM')) {
    return { tipo: nombre, parametros };
  }
  const queda = PARECIDOS[nombre] ?? 'CLOB';
  avisar(
    tr('el tipo {escrito} no está en Esquemia, y queda como {queda}', { escrito: nombre, queda }),
  );
  return { tipo: queda };
}

/** Un disparador que solo pone la fecha al cambiar la fila es un atributo del campo. */
function leerDisparador(l: Lector, mesa: Mesa): boolean {
  const nombre = String.raw`(?:"([^"]+)"|([\p{L}][\p{L}\p{N}_$#]*))`;
  const m = new RegExp(
    String.raw`^CREATE\s+(?:OR\s+REPLACE\s+)?(?:EDITIONABLE\s+)?TRIGGER\s.*\sBEFORE\s+UPDATE\s+ON\s+(?:${nombre}\s*\.\s*)?${nombre}\s+FOR\s+EACH\s+ROW\s+BEGIN\s+IF\s+NOT\s+UPDATING\s*\([^)]*\)\s+THEN\s+:NEW\.${nombre}\s*:=\s*(?:SYSDATE|SYSTIMESTAMP)\s*;\s*END\s+IF;\s*END;?$`,
    'isu',
  ).exec(l.expresion());
  const cual = (m?.[5] ?? m?.[6] ?? '').toLowerCase();
  const campo = mesa
    .buscar(m?.[3] ?? m?.[4] ?? '')
    ?.campos.find((c) => c.nombre.toLowerCase() === cual);
  if (!campo || !TIPOS_ORACLE.find((x) => x.nombre === campo.tipo)?.fecha) return false;
  campo.postgres = { lista: false, actualizar: true };
  mesa.nombrar(`tr:${campo.id}`, nombreDisparador(l));
  return true;
}

/** Lo que dice cómo se guarda o se comprueba, y no cambia el diseño. */
const DE_ALMACEN = ['ENABLE', 'DISABLE', 'VALIDATE', 'NOVALIDATE', 'RELY', 'NORELY', 'VISIBLE'];

export const dialectoOracle = (): Dialecto => ({
  lexico: LEXICOS.oracle,
  restricciones: ['CONSTRAINT', 'PRIMARY', 'UNIQUE', 'CHECK', 'FOREIGN', 'SUPPLEMENTAL'],
  sinAccion: 'NO ACTION',
  indicesConLargo: false,
  clave: (nombre) => nombre.toLowerCase(),
  tipo: leerTipo,

  defecto(l, campo) {
    l.tomar('ON', 'NULL');
    const valor = l.hasta(ATRIBUTOS);
    const [, bytes] = /^hextoraw\s*\(\s*'([0-9a-f]*)'\s*\)$/i.exec(valor.expresion()) ?? [];
    if (bytes !== undefined) return `0x${bytes}`;
    return leerDefectoComun(valor, campo, {
      tipo: TIPOS_ORACLE.find((t) => t.nombre === campo.tipo),
      defecto: defectoOracle,
      // CURRENT_TIMESTAMP es otra cosa: la hora de quien está conectado.
      funciones: {
        momento: { admite: campo.tipo === 'DATE' ? /^sysdate$/i : /^systimestamp$/i },
        binario: { admite: /^sys_guid\s*\(\s*\)$/i },
      },
    });
  },

  atributo(l, campo, t, mesa) {
    const fin = [...ATRIBUTOS, ...DE_ALMACEN];
    const porDefecto = l.copia().tomar('GENERATED', 'BY', 'DEFAULT');
    if (porDefecto || (l.palabra() === 'GENERATED' && l.palabra(3) === 'IDENTITY')) {
      l.hasta(['IDENTITY']);
      l.tomar('IDENTITY');
      campo.autoincremento = true;
      const opciones = l.esSigno('(')
        ? l.grupo().expresion()
        : /^(START|INCREMENT|MINVALUE|MAXVALUE|CACHE|NOCACHE)$/.test(l.palabra())
          ? l.hasta(fin.filter((x) => x !== 'WITH')).expresion()
          : '';
      const [, inicio = '1'] = /START\s+WITH\s+(\d+)/i.exec(opciones) ?? [];
      if (inicio !== '1') {
        mesa.agrupar(tr('su numeración empieza en 1, y no en {inicio}', { inicio }), t);
      }
    } else if (l.tomar('GENERATED', 'ALWAYS', 'AS') || l.tomar('AS')) {
      l.grupo();
      l.una('VIRTUAL', 'STORED');
      mesa.avisar(
        `${t.nombre}.${campo.nombre}: ${tr('es un campo calculado, y queda como uno normal')}.`,
        l.posicion,
      );
    } else if (l.tomar('USING', 'INDEX')) {
      if (!l.fin && !fin.includes(l.palabra())) l.hasta(fin);
    } else if (l.tomar('COLLATE')) {
      mesa.agrupar(tr('sus campos quedan sin COLLATE {nombre}', { nombre: l.nombre() }), t);
    } else return !!l.una(...DE_ALMACEN, 'INVISIBLE', 'SORT');
    return true;
  },

  condicion(expresion, tabla) {
    const nombre = String.raw`(?:"([^"]+)"|([\p{L}][\p{L}\p{N}_$#]*))`;
    const buscar = (patron: string, en = expresion) => {
      const m = new RegExp(`^${nombre}\\s+${patron}$`, 'iu').exec(en);
      const cual = (m?.[1] ?? m?.[2] ?? '').toLowerCase();
      return m && tabla.campos.find((c) => c.nombre.toLowerCase() === cual);
    };
    // Oracle guarda así los campos obligatorios.
    const obligatorio = buscar(String.raw`IS\s+NOT\s+NULL`);
    if (obligatorio) {
      obligatorio.nulo = false;
      return true;
    }
    // Al cambiarle el nombre al campo, Oracle la guarda como `IS JSON  FORMAT JSON (LAX)`.
    const json = buscar(String.raw`IS\s+JSON(?:\s+FORMAT\s+JSON)?(?:\s*\(\s*LAX\s*\))?`);
    if (json && json.tipo === 'CLOB') {
      json.tipo = 'JSON';
      return true;
    }
    // Al cambiarle el nombre al campo, Oracle la guarda como `X=0 OR X=1`.
    const [, uno, otro] = /^(.+?)\s*=\s*0\s+OR\s+(.+?)\s*=\s*1$/is.exec(expresion.trim()) ?? [];
    const escrita = uno && uno === otro ? `${uno} IN (0, 1)` : expresion;
    const booleano = buscar(String.raw`IN\s*\(\s*(?:0\s*,\s*1|1\s*,\s*0)\s*\)`, escrita);
    if (booleano && booleano.tipo === 'NUMBER' && booleano.parametros === '1') {
      Object.assign(booleano, { tipo: 'BOOLEAN', parametros: '' });
      return true;
    }
    const lista = comoLista(expresion, tabla, (c) => c.tipo === 'VARCHAR2');
    if (!lista || String(letrasLista(lista.valores)) !== lista.campo.parametros) return false;
    pasarALista(lista.campo, 'ENUM', lista.valores);
    return true;
  },

  /** `"PRECIO" > 0` queda como `PRECIO > 0`, que sirve aunque el nombre se vea en minúsculas. */
  expresion: (texto) =>
    texto.replace(/'(?:[^']|'')*'|"([^"]+)"/g, (trozo, nombre?: string) =>
      nombre && guardadoOracle(nombre) !== nombre ? nombre : nombre ? nombreOracle(nombre) : trozo,
    ),

  sentencia(l, mesa) {
    if (l.tomar('COMMENT', 'ON')) {
      comentar(l, mesa, (nombre) => nombre.toLowerCase());
      return true;
    }
    if (l.palabra() !== 'CREATE') return false;
    for (let i = 1; i < 4; i++) {
      if (l.palabra(i) === 'TRIGGER') return leerDisparador(l.copia(), mesa);
    }
    return false;
  },
});
