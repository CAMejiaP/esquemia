import type { Campo, ContenidoDiagrama, TipoPropio } from '../diagrama.ts';
import { tr } from '../idioma.ts';
import { defectoPostgres } from '../postgres.ts';
import { campoPostgres, tipoPostgres } from '../tipos-postgres.ts';
import { comoCampo, nuevaParte, nuevoTipo } from '../tipos-propios.ts';
import { comentar } from './comun.ts';
import type { Lector } from './lector.ts';
import { LEXICOS } from './lexicos.ts';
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

/** `base` es el diagrama al que se importa: sus tipos se usan, y no se crean otra vez. */
export function dialectoPostgres(base: ContenidoDiagrama): Dialecto {
  // De los que no crea Esquemia puede haber varios con otros parámetros: `geometry(Point)`.
  const claveDe = (t: TipoPropio) =>
    t.clase === 'otro' ? `${t.nombre}(${t.parametros})` : t.nombre;
  const propios = new Map((base.tipos ?? []).map((t) => [claveDe(t), t]));
  const nuevos = new Set<TipoPropio>();
  /** Dominios que Esquemia no puede guardar: sus campos quedan con lo que hay debajo. */
  const sueltos = new Map<string, Partial<Campo>>();
  const actualizadores = new Map<string, string>();

  const agregarTipo = (datos: Partial<TipoPropio> & Pick<TipoPropio, 'clase' | 'nombre'>) => {
    const t = nuevoTipo(datos);
    propios.set(claveDe(t), t);
    nuevos.add(t);
    return t;
  };

  const leerTipo = (l: Lector, avisar: (mensaje: string) => void): Partial<Campo> => {
    let escrito = l.nombreTabla();
    const conLista = (extra?: { propio: string }) => {
      let es = l.tomar('ARRAY');
      while (l.signo('[')) {
        es = true;
        while (!l.signo(']')) l.avanzar();
      }
      return es || extra ? { postgres: { lista: es, actualizar: false, ...extra } } : {};
    };
    const usar = (t: TipoPropio) => ({ ...comoCampo(t), ...conLista({ propio: t.id }) });
    const suelto = sueltos.get(escrito);
    if (suelto) return { ...suelto, ...conLista() };
    const propio = propios.get(escrito);
    if (propio) return usar(propio);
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
    if (tipo === 'time' && conZona) tipo = 'timetz';
    if (escrito === 'float' && parametros && Number(parametros) <= 24) tipo = 'real';
    const conocido = tipoPostgres(tipo);
    if (!conocido || conocido.oculto || tipo === 'enum') {
      const cabe = parametros.length <= 20 && /^[\p{L}\p{N}_,.-]*$/u.test(parametros);
      const clave = `${escrito}(${cabe ? parametros : ''})`;
      const yaVisto = propios.get(clave);
      if (yaVisto) return usar(yaVisto);
      avisar(
        tr('el tipo {escrito} no lo crea el script. Queda como uno que ya está en tu base', {
          escrito,
        }),
      );
      const otro = { clase: 'otro', nombre: escrito, parametros: cabe ? parametros : '' } as const;
      return usar(agregarTipo(otro));
    }
    return {
      tipo,
      parametros: conocido.parametros === 'ninguno' ? '' : parametros,
      ...conLista(),
    };
  };

  /** Si el diagrama ya lo tiene, se queda como está. */
  const yaEsta = (nombre: string, mesa: Mesa, posicion: number) => {
    const antes = propios.get(nombre);
    if (!antes) return false;
    mesa.avisar(
      nuevos.has(antes)
        ? tr('{nombre} aparece más de una vez en el script. Queda la primera.', { nombre })
        : tr('{nombre} ya está en el diagrama, y no se cambia.', { nombre }),
      posicion,
    );
    return true;
  };

  const crearTipo = (l: Lector, mesa: Mesa): boolean => {
    const { posicion } = l;
    const nombre = l.nombreTabla();
    if (l.tomar('AS', 'ENUM')) {
      const valores = l
        .grupo()
        .partes()
        .map((p) => p.avanzar().valor);
      if (!yaEsta(nombre, mesa, posicion)) agregarTipo({ clase: 'lista', nombre, valores });
      return true;
    }
    if (!(l.palabra() === 'AS' && l.esSigno('(', 1))) return false;
    l.tomar('AS');
    const partes = l.grupo().partes();
    if (yaEsta(nombre, mesa, posicion)) return true;
    const campos = partes.map((p) => {
      const suyo = p.nombre();
      const lugar = `${nombre}.${suyo}`;
      const c = leerTipo(p, (mensaje) => mesa.avisar(`${lugar}: ${mensaje}.`, posicion));
      return nuevaParte({
        nombre: suyo,
        tipo: c.tipo ?? 'text',
        parametros: c.parametros ?? '',
        lista: !!c.postgres?.lista,
        ...(c.postgres?.propio !== undefined && { propio: c.postgres.propio }),
      });
    });
    agregarTipo({ clase: 'grupo', nombre, campos });
    return true;
  };

  const crearDominio = (l: Lector, mesa: Mesa) => {
    const { posicion } = l;
    const nombre = l.nombreTabla();
    l.tomar('AS');
    if (yaEsta(nombre, mesa, posicion)) return;
    const avisar = (mensaje: string) => mesa.avisar(`${nombre}: ${mensaje}.`, posicion);
    const { postgres, tipo = 'text', parametros = '', valores = [] } = leerTipo(l, avisar);
    if (postgres) {
      // Un dominio sobre una lista, sobre otro dominio o sobre un tipo propio.
      sueltos.set(nombre, { tipo, parametros, valores, postgres });
      mesa.avisar(
        tr('Los campos del dominio {nombre} quedan como {tipo}{resto}.', {
          nombre,
          tipo,
          resto: l.fin ? '' : tr(', sin sus condiciones'),
        }),
        posicion,
      );
      return;
    }
    const t = agregarTipo({ clase: 'regla', nombre, tipo, parametros });
    const reglas: string[] = [];
    let restriccion = '';
    let pierde = false;
    while (!l.fin) {
      if (l.tomar('CONSTRAINT')) restriccion = l.nombre();
      else if (l.tomar('CHECK')) {
        reglas.push(l.grupo().expresion());
        mesa.nombrar(`dom:${t.id}`, restriccion || `${nombre}_check`);
        restriccion = '';
      } else if (l.tomar('COLLATE')) l.nombreTabla();
      else if (l.tomar('NULL')) continue;
      else {
        pierde = true;
        l.tomar('NOT', 'NULL') || l.hasta(['CONSTRAINT', 'CHECK', 'NOT', 'NULL']);
      }
    }
    t.regla = reglas.length > 1 ? reglas.map((x) => `(${x})`).join(' AND ') : (reglas[0] ?? '');
    if (t.regla.length > 2000) {
      t.regla = '';
      pierde = true;
    }
    if (pierde) {
      avisar(tr('su valor por defecto y su NOT NULL no se importan: van en cada campo'));
    }
  };

  /** ALTER TYPE y ALTER DOMAIN, hasta donde el diagrama los guarda. */
  const cambiarElTipo = (l: Lector) => {
    const viejo = l.nombreTabla();
    const t = propios.get(viejo);
    if (!t || !nuevos.has(t)) return;
    if (l.tomar('RENAME', 'TO')) {
      propios.delete(viejo);
      t.nombre = l.nombre();
      propios.set(t.nombre, t);
    } else if (t.clase === 'lista' && l.tomar('RENAME', 'VALUE')) {
      const cual = t.valores.indexOf(l.avanzar().valor);
      if (cual >= 0 && l.tomar('TO')) t.valores.splice(cual, 1, l.avanzar().valor);
    } else if (t.clase === 'lista' && l.tomar('ADD', 'VALUE')) {
      l.tomar('IF', 'NOT', 'EXISTS');
      const { valor } = l.avanzar();
      if (t.valores.includes(valor)) return;
      const junto = l.una('BEFORE', 'AFTER');
      const sitio = junto ? t.valores.indexOf(l.avanzar().valor) : -1;
      // La misma lista está en los campos que ya usan el tipo.
      t.valores.splice(sitio < 0 ? t.valores.length : sitio + Number(junto === 'AFTER'), 0, valor);
    }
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
    const disparador = l.nombre();
    if (!l.tomar('BEFORE', 'UPDATE', 'ON')) return false;
    const t = mesa.buscar(l.nombreTabla());
    l.tomar('FOR', 'EACH', 'ROW') || l.tomar('FOR', 'ROW');
    if (!l.tomar('EXECUTE') || !l.una('FUNCTION', 'PROCEDURE')) return false;
    const nombre = actualizadores.get(l.nombreTabla());
    const campo = t?.campos.find((c) => c.nombre === nombre);
    if (!campo || !tipoPostgres(campo.tipo)?.fecha) return false;
    campo.postgres = { ...campoPostgres(campo), lista: false, actualizar: true };
    mesa.nombrar(`tr:${campo.id}`, disparador);
    return true;
  };

  return {
    tipos: () => [...nuevos],
    lexico: LEXICOS.postgresql,
    restricciones: [
      'CONSTRAINT',
      'PRIMARY',
      'UNIQUE',
      'FOREIGN',
      'CHECK',
      'NOT',
      'EXCLUDE',
      'LIKE',
    ],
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
          propios.get(citado ?? simple?.toLowerCase() ?? '')?.clase === 'lista' ? '' : todo,
      );
    },

    sentencia(l, mesa) {
      if (l.tomar('COMMENT', 'ON')) {
        if (l.una('TYPE', 'DOMAIN')) {
          const t = propios.get(l.nombreTabla());
          if (t && nuevos.has(t) && l.tomar('IS')) {
            const pieza = l.avanzar();
            t.comentario = pieza.clase === 'texto' ? pieza.valor.slice(0, 2000) : '';
          }
          return true;
        }
        comentar(l, mesa, (nombre) => nombre);
        return true;
      }
      if (l.palabra() === 'ALTER' && /^(TYPE|DOMAIN)$/.test(l.palabra(1))) {
        l.tomar('ALTER');
        l.avanzar();
        cambiarElTipo(l);
        return true;
      }
      // Si no es algo que el diagrama guarde, se cuenta con lo demás que no se importa.
      const c = l.copia();
      if (!c.tomar('CREATE')) return false;
      c.tomar('OR', 'REPLACE');
      if (c.tomar('TYPE')) return crearTipo(c, mesa);
      if (c.tomar('FUNCTION')) return crearFuncion(c);
      if (c.tomar('TRIGGER')) return crearDisparador(c, mesa);
      if (!c.tomar('DOMAIN')) return false;
      crearDominio(c, mesa);
      return true;
    },
  };
}

const UNIDADES = ['YEAR', 'MONTH', 'DAY', 'HOUR', 'MINUTE', 'SECOND', 'TO'];
