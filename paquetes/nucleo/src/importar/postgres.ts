import type { Campo } from '../diagrama.ts';
import { tr } from '../idioma.ts';
import { defectoPostgres } from '../postgres.ts';
import { campoPostgres, tipoPostgres } from '../tipos-postgres.ts';
import type { Lector } from './lector.ts';
import type { Dialecto, Mesa } from './sql.ts';

/** Otros nombres con los que PostgreSQL conoce un tipo. */
const ALIAS = new Map(
  Object.entries({
    int: 'integer',
    int2: 'smallint',
    int4: 'integer',
    int8: 'bigint',
    oid: 'bigint',
    decimal: 'numeric',
    float: 'double precision',
    float4: 'real',
    float8: 'double precision',
    bool: 'boolean',
    character: 'char',
    nchar: 'char',
    bpchar: 'char',
    name: 'text',
  }),
);

const SERIALES = new Map(
  Object.entries({
    serial: 'integer',
    serial2: 'smallint',
    serial4: 'integer',
    serial8: 'bigint',
    smallserial: 'smallint',
    bigserial: 'bigint',
  }),
);

/** Palabras que terminan un valor por defecto, porque empiezan otro atributo del campo. */
const ATRIBUTOS = [
  'NOT',
  'NULL',
  'CONSTRAINT',
  'PRIMARY',
  'UNIQUE',
  'CHECK',
  'REFERENCES',
  'GENERATED',
  'COLLATE',
  'DEFERRABLE',
  'INITIALLY',
];

/** Si lo que queda son solo conversiones, como `::character varying(20)[]`. */
function soloConversiones(l: Lector): boolean {
  while (l.signo(':')) {
    if (!l.signo(':')) return false;
    l.nombreTabla();
    while (l.palabra()) l.avanzar();
    if (l.esSigno('(')) l.grupo();
    while (l.palabra()) l.avanzar();
    while (l.signo('[')) while (!l.signo(']')) l.avanzar();
  }
  return l.fin;
}

/** El valor escrito de una forma que `defectoPostgres` entienda igual. */
function comoSeEscribe(texto: string, campo: Campo): string {
  if (campoPostgres(campo).lista) {
    return /^\{[^{}"\\]*\}$/.test(texto) ? texto : `('${texto.replaceAll("'", "''")}')`;
  }
  const grupo = tipoPostgres(campo.tipo)?.grupo;
  const ambiguo = !texto.trim() || /^(null|\(.*\)|'.*')$/is.test(texto.trim());
  if (ambiguo && grupo !== 'Números') return `'${texto.replaceAll("'", "''")}'`;
  // Los tipos que el editor no sabe comprobar solo admiten una expresión.
  const conocido = 'sql' in defectoPostgres({ ...campo, porDefecto: texto });
  return conocido || grupo === 'Texto' || grupo === 'Números'
    ? texto
    : `('${texto.replaceAll("'", "''")}')`;
}

const CON_FUNCION = ['timestamptz', 'timestamp', 'date', 'time', 'uuid'];

/** Las expresiones se dejan entre paréntesis, menos las que el editor conoce, como `now()`. */
function leerDefecto(l: Lector, campo: Campo): string | null {
  const entero = l.expresion();
  if (/^nextval\s*\(/i.test(entero)) {
    campo.autoincremento = true;
    return null;
  }
  while (l.signo('(')) {}
  const signo = l.signo('-') ? '-' : '';
  l.signo('+');
  const pieza = l.avanzar();
  // B'01' llega en dos piezas.
  const bits = /^b$/.test(pieza.valor) && l.ver()?.clase === 'texto' ? l.avanzar() : null;
  while (l.signo(')')) {}
  if (soloConversiones(l)) {
    if (bits) return bits.valor;
    if (pieza.clase === 'texto' && !signo) return comoSeEscribe(pieza.valor, campo);
    if (pieza.clase === 'numero') return `${signo}${pieza.valor.replace(/^\./, '0.')}`;
    if (pieza.valor === 'null') return null;
    if (/^(true|false)$/.test(pieza.valor)) return pieza.valor;
  }
  const conocida =
    CON_FUNCION.includes(campo.tipo) && 'sql' in defectoPostgres({ ...campo, porDefecto: entero });
  return conocida ? entero : `(${entero})`;
}

/** Función de disparador que solo pone la fecha de hoy en un campo, y cuál es ese campo. */
function campoQueActualiza(cuerpo: string): string | null {
  const [, citado, simple] =
    /^\s*BEGIN\s+NEW\s*\.\s*(?:"((?:[^"]|"")+)"|(\w+))\s*:?=\s*(?:now\s*\(\s*\)|CURRENT_TIMESTAMP(?:\s*\(\s*\d\s*\))?)\s*;\s*RETURN\s+NEW\s*;\s*END\s*;?\s*$/iu.exec(
      cuerpo,
    ) ?? [];
  return citado?.replaceAll('""', '"') ?? simple?.toLowerCase() ?? null;
}

export function dialectoPostgres(): Dialecto {
  /** Enums y dominios que crea el script. */
  const propios = new Map<string, Partial<Campo>>();
  const actualizadores = new Map<string, string>();

  const leerTipo = (l: Lector, avisar: (mensaje: string) => void): Partial<Campo> => {
    let escrito = l.nombreTabla();
    const lista = () => {
      let es = l.tomar('ARRAY');
      while (l.signo('[')) {
        es = true;
        while (!l.signo(']')) l.avanzar();
      }
      return es ? { postgres: { lista: true, actualizar: false } } : {};
    };
    const propio = propios.get(escrito);
    if (propio) return { ...propio, ...lista() };
    const serial = SERIALES.get(escrito);
    if (serial) return { tipo: serial, autoincremento: true, nulo: false };

    if (escrito === 'national') escrito = l.nombre();
    if (escrito === 'double') l.tomar('PRECISION');
    const varia = l.tomar('VARYING');
    let tipo = ALIAS.get(escrito) ?? (escrito === 'double' ? 'double precision' : escrito);
    if (varia) tipo = tipo === 'bit' ? 'varbit' : 'varchar';
    if (tipo === 'interval') while (l.una(...UNIDADES)) {}
    const parametros = l.esSigno('(') ? l.grupo().expresion().replace(/\s+/g, '') : '';
    const conZona = l.tomar('WITH', 'TIME', 'ZONE');
    l.tomar('WITHOUT', 'TIME', 'ZONE');
    if (tipo === 'timestamp' && conZona) tipo = 'timestamptz';
    if (escrito === 'float' && parametros && Number(parametros) <= 24) tipo = 'real';
    if (tipo === 'timetz' || (tipo === 'time' && conZona)) {
      avisar(tr('Esquemia no tiene horas con zona, y queda como time'));
      tipo = 'time';
    }
    const conocido = tipoPostgres(tipo);
    if (!conocido || tipo === 'enum') {
      avisar(tr('el tipo {escrito} no está en Esquemia, y queda como text', { escrito }));
      return { tipo: 'text', ...lista() };
    }
    return {
      tipo,
      parametros: conocido.parametros === 'ninguno' ? '' : parametros,
      ...lista(),
    };
  };

  const crearTipo = (l: Lector): boolean => {
    const nombre = l.nombreTabla();
    if (!l.tomar('AS', 'ENUM')) return false;
    const valores = l
      .grupo()
      .partes()
      .map((p) => p.avanzar().valor);
    propios.set(nombre, { tipo: 'enum', valores });
    return true;
  };

  const crearDominio = (l: Lector, mesa: Mesa) => {
    const { posicion } = l;
    const nombre = l.nombreTabla();
    l.tomar('AS');
    const tipo = leerTipo(l, (mensaje) => mesa.avisar(`${nombre}: ${mensaje}.`, posicion));
    propios.set(nombre, tipo);
    const resto = l.fin ? '' : tr(', sin sus condiciones');
    mesa.avisar(
      tr('Los campos del dominio {nombre} quedan como {tipo}{resto}.', {
        nombre,
        tipo: tipo.tipo,
        resto,
      }),
      posicion,
    );
  };

  const crearFuncion = (l: Lector): boolean => {
    const nombre = l.nombreTabla();
    while (!l.fin) {
      if (!l.tomar('AS')) {
        l.avanzar();
        continue;
      }
      const campo = l.ver()?.clase === 'texto' && campoQueActualiza(l.avanzar().valor);
      if (campo) actualizadores.set(nombre, campo);
      return !!campo;
    }
    return false;
  };

  /** Un disparador que pone la fecha al cambiar la fila es un atributo del campo. */
  const crearDisparador = (l: Lector, mesa: Mesa): boolean => {
    l.nombre();
    if (!l.tomar('BEFORE', 'UPDATE', 'ON')) return false;
    const t = mesa.buscar(l.nombreTabla());
    l.tomar('FOR', 'EACH', 'ROW') || l.tomar('FOR', 'ROW');
    if (!l.tomar('EXECUTE') || !l.una('FUNCTION', 'PROCEDURE')) return false;
    const nombre = actualizadores.get(l.nombreTabla());
    const campo = t?.campos.find((c) => c.nombre === nombre);
    if (!campo || !tipoPostgres(campo.tipo)?.fecha) return false;
    campo.postgres = { lista: false, actualizar: true };
    return true;
  };

  const comentar = (l: Lector, mesa: Mesa) => {
    const cual = l.una('TABLE', 'COLUMN');
    if (!cual) return;
    const ruta = [l.nombre()];
    while (l.signo('.')) ruta.push(l.nombre());
    const campo = cual === 'COLUMN' ? ruta.pop() : undefined;
    const t = mesa.buscar(ruta.at(-1) ?? '');
    if (!t || !l.tomar('IS')) return;
    const pieza = l.avanzar();
    const comentario = pieza.clase === 'texto' ? pieza.valor.slice(0, 2000) : '';
    if (cual === 'TABLE') t.comentario = comentario;
    else for (const c of t.campos) if (c.nombre === campo) c.comentario = comentario;
  };

  return {
    lexico: { comillaNombre: '"', escapes: false, comentariosMysql: false, psql: true },
    restricciones: ['CONSTRAINT', 'PRIMARY', 'UNIQUE', 'FOREIGN', 'CHECK', 'EXCLUDE', 'LIKE'],
    sinAccion: 'NO ACTION',
    indicesConLargo: false,
    clave: (nombre) => nombre,
    tipo: leerTipo,
    defecto: (l, campo) => leerDefecto(l.hasta(ATRIBUTOS), campo),

    atributo(l, campo, t, mesa) {
      if (
        l.tomar('GENERATED', 'BY', 'DEFAULT') ||
        (l.palabra() === 'GENERATED' && l.palabra(3) === 'IDENTITY')
      ) {
        while (!l.tomar('IDENTITY')) l.avanzar();
        if (l.esSigno('(')) l.grupo();
        campo.autoincremento = true;
      } else if (l.tomar('COLLATE')) {
        const nombre = l.nombreTabla();
        if (nombre !== 'default')
          mesa.agrupar(tr('sus campos quedan sin COLLATE {nombre}', { nombre }), t);
      } else if (l.una('STORAGE', 'COMPRESSION', 'INITIALLY')) l.avanzar();
      else if (l.tomar('WITH')) l.grupo();
      else if (l.tomar('USING', 'INDEX', 'TABLESPACE')) l.nombre();
      else {
        return (
          l.tomar('NOT', 'DEFERRABLE') ||
          l.tomar('DEFERRABLE') ||
          l.tomar('NOT', 'VALID') ||
          l.tomar('NO', 'INHERIT') ||
          l.tomar('NULLS', 'NOT', 'DISTINCT')
        );
      }
      return true;
    },

    expresion(texto) {
      // Cada campo tiene su propio enum, con otro nombre: sin la conversión, PostgreSQL lo deduce.
      return texto.replace(
        /::\s*(?:(?:"[^"]+"|[\w$]+)\s*\.\s*)?(?:"([^"]+)"|([\p{L}_][\p{L}\p{N}_$]*))(?:\[\])?/gu,
        (todo, citado?: string, simple?: string) =>
          propios.get(citado ?? simple?.toLowerCase() ?? '')?.tipo === 'enum' ? '' : todo,
      );
    },

    sentencia(l, mesa) {
      if (l.tomar('COMMENT', 'ON')) {
        comentar(l, mesa);
        return true;
      }
      if (l.palabra() === 'ALTER' && l.palabra(1) === 'TYPE') {
        l.tomar('ALTER', 'TYPE');
        const enTipo = propios.get(l.nombreTabla());
        if (enTipo?.valores && l.tomar('ADD', 'VALUE')) {
          l.tomar('IF', 'NOT', 'EXISTS');
          const { valor } = l.avanzar();
          const junto = l.una('BEFORE', 'AFTER');
          const sitio = junto ? enTipo.valores.indexOf(l.avanzar().valor) : -1;
          // La misma lista está en los campos que ya usan el tipo.
          enTipo.valores.splice(
            sitio < 0 ? enTipo.valores.length : sitio + Number(junto === 'AFTER'),
            0,
            valor,
          );
        }
        return true;
      }
      // Si no es algo que el diagrama guarde, se cuenta con lo demás que no se importa.
      const c = l.copia();
      if (!c.tomar('CREATE')) return false;
      c.tomar('OR', 'REPLACE');
      if (c.tomar('TYPE')) return crearTipo(c);
      if (c.tomar('FUNCTION')) return crearFuncion(c);
      if (c.tomar('TRIGGER')) return crearDisparador(c, mesa);
      if (!c.tomar('DOMAIN')) return false;
      crearDominio(c, mesa);
      return true;
    },
  };
}

const UNIDADES = ['YEAR', 'MONTH', 'DAY', 'HOUR', 'MINUTE', 'SECOND', 'TO'];
