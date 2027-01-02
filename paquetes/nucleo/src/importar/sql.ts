import { type AvisoImportacion, type Reales, sinReales } from '../cambios/foto.ts';
import {
  type AccionFk,
  accionesDe,
  type Campo,
  type ClaseObjeto,
  type ContenidoDiagrama,
  contenidoDiagrama,
  diagramaVacio,
  type Indice,
  intercalacionesDe,
  opcionesBase,
  type Tabla,
  type TipoPropio,
} from '../diagrama.ts';
import { type Frase, tr } from '../idioma.ts';
import type { Motor } from '../motor.ts';
import { juntarAtomicas } from '../objetos.ts';
import {
  crearId,
  iniciales,
  mismoTipo,
  nombreLibre,
  nombresDeIndices,
  normalizar,
  nuevoCampo,
} from '../operaciones.ts';
import { tablasPuente } from '../operaciones-relacion.ts';
import { nombreGeneradoPostgres } from '../postgres.ts';
import { recibeRelacion } from '../sqlserver.ts';
import type { MotorSql } from '../tipos.ts';
import { admiteIndice, campoPostgres } from '../tipos-postgres.ts';
import { copiaDe, esHeredado, madresDe } from '../tipos-propios.ts';
import { ATRIBUTOS, sinCitar } from './comun.ts';
import { Lector } from './lector.ts';
import { ErrorLectura, type Lexico, type Pieza, sentencias } from './lexico.ts';
import { dialectoMysql } from './mysql.ts';
import { Recolector, sinTexto } from './objetos.ts';
import { dialectoOracle } from './oracle.ts';
import { dialectoPostgres } from './postgres.ts';
import { dialectoSqlite } from './sqlite.ts';
import { dialectoSqlserver } from './sqlserver.ts';

/**
 * Lee los CREATE TABLE, ALTER TABLE y CREATE INDEX de un script y los convierte en un diagrama.
 * Lo que el diagrama no puede guardar se cuenta en los avisos: nada se pierde en silencio.
 */

/** Lo que un dialecto puede hacer con lo que se lleva leído. */
export interface Mesa {
  avisar(mensaje: string, posicion?: number): void;
  /** Un aviso que se da una sola vez para todas las tablas a las que les pasa. */
  agrupar(mensaje: string, t: Tabla): void;
  /** La tabla con ese nombre, si se está importando. */
  buscar(nombre: string): Tabla | undefined;
  /** Anota cómo se llama en la base algo que el diagrama guarda sin nombre. */
  nombrar(llave: string, nombre: string): void;
}

/** Lo que cambia de un motor a otro. Lo demás de SQL es común. */
export interface Dialecto {
  lexico: Lexico;
  /** Un índice puede llevar una condición: `WHERE activo = 1`. */
  parciales?: boolean;
  /** Palabras con las que empieza lo que no es un campo dentro de CREATE TABLE. */
  restricciones: string[];
  /** Lo que hace una clave foránea que no dice ON DELETE ni ON UPDATE. */
  sinAccion: AccionFk;
  /** En un índice, `nombre(20)` son las primeras 20 letras y no una función. */
  indicesConLargo: boolean;
  /** Dos nombres con la misma clave son el mismo. */
  clave(nombre: string): string;
  /** Lee el tipo de un campo, con sus parámetros. */
  tipo(l: Lector, avisar: (mensaje: string) => void): Partial<Campo>;
  /** Lee lo que sigue a DEFAULT, y lo deja como lo escribiría una persona en el editor. */
  defecto(l: Lector, campo: Campo): string | null;
  /** Lee un atributo propio del motor. Devuelve falso si no lo conoce. */
  atributo(l: Lector, campo: Campo, t: Tabla, mesa: Mesa): boolean;
  /** Devuelve verdadero si la condición ya quedó dicha de otra forma en la tabla. */
  condicion?(expresion: string, tabla: Tabla): boolean;
  /** Cambia lo que una expresión no puede llevar en el diagrama. */
  expresion?(texto: string): string;
  /** Lee algo propio del motor después de los campos de una tabla. */
  opcion?(l: Lector, t: Tabla, mesa: Mesa): boolean;
  /** Los tipos propios que creó el script, o que usa sin crearlos. */
  tipos?(): TipoPropio[];
  /** Lee una sentencia propia del motor. Devuelve falso si no lo es. */
  sentencia?(l: Lector, mesa: Mesa): boolean;
}

/** Motores de los que se puede importar un script. Cada lectura empieza con un dialecto nuevo. */
const DIALECTOS: Partial<Record<Motor, (base: ContenidoDiagrama) => Dialecto>> = {
  mysql: () => dialectoMysql(),
  mariadb: () => dialectoMysql('mariadb'),
  sqlite: dialectoSqlite,
  sqlserver: dialectoSqlserver,
  oracle: dialectoOracle,
  postgresql: dialectoPostgres,
};

export const seImporta = (motor: Motor): boolean => !!DIALECTOS[motor];

/** La tabla como quedaría al importarla: sin las condiciones que solo dicen el tipo de un campo. */
export function sinCondicionesDeTipo(motor: Motor, t: Tabla): Tabla {
  const dialecto = DIALECTOS[motor]?.(diagramaVacio(motor));
  const leida = { ...t, campos: t.campos.map((c) => ({ ...c })) };
  const restricciones = t.restricciones.filter(
    (r) => !dialecto?.condicion?.(r.expresion.trim(), leida),
  );
  return restricciones.length === t.restricciones.length ? t : { ...leida, restricciones };
}

export interface Importacion {
  /** El diagrama con lo nuevo. Las tablas nuevas están todas en el origen, sin acomodar. */
  contenido: ContenidoDiagrama;
  /** Ids de las tablas nuevas. */
  nuevas: string[];
  /** Cuántas de las que ya estaban cambia el script con ALTER TABLE. */
  cambiadas: number;
  relaciones: number;
  /** Ids de los tipos propios nuevos. */
  tipos: string[];
  /** Ids de las vistas, funciones, procedimientos y triggers nuevos. */
  objetos: string[];
  avisos: AvisoImportacion[];
  /** Cómo se llama en la base cada cosa importada, y lo que el diagrama no guarda. */
  reales: Reales;
}

interface Foranea {
  nombre: string;
  tabla: Tabla;
  campos: string[];
  destino: string;
  camposDestino: string[];
  alBorrar: AccionFk;
  alActualizar: AccionFk;
  posicion: number;
}

/** Lo que admite cada parte de un diagrama. */
const MAXIMO = {
  nombre: 1000,
  expresion: 2000,
  parametros: 20,
  valor: 255,
  valores: 20_000,
  indices: 64,
  restricciones: 100,
};

const RUTINAS: Record<string, [Frase, Frase]> = {
  VIEW: ['vista', 'vistas'],
  TRIGGER: ['disparador', 'disparadores'],
  PROC: ['procedimiento', 'procedimientos'],
  PROCEDURE: ['procedimiento', 'procedimientos'],
  FUNCTION: ['función', 'funciones'],
  PARTITION: ['partición', 'particiones'],
  EVENT: ['evento', 'eventos'],
  PACKAGE: ['paquete', 'paquetes'],
  VIRTUAL: ['tabla virtual', 'tablas virtuales'],
  SEQUENCE: ['secuencia', 'secuencias'],
  POLICY: ['política de acceso', 'políticas de acceso'],
  RULE: ['regla', 'reglas'],
};

const SE_BORRAN: Record<string, ClaseObjeto> = {
  VIEW: 'vista',
  FUNCTION: 'funcion',
  PROC: 'procedimiento',
  PROCEDURE: 'procedimiento',
  TRIGGER: 'trigger',
};

const METODOS = ['btree', 'gin', 'gist'] as const;
const PARTICION = 'PARTITION';

class Importador implements Mesa {
  private readonly script: string;
  private readonly dialecto: Dialecto;
  private readonly base: ContenidoDiagrama;
  private readonly c: ContenidoDiagrama;
  private readonly vacio: boolean;
  private readonly tablas: Map<string, Tabla>;
  private readonly nuevas = new Set<string>();
  /** Tablas del script que ya estaban en el diagrama: lo que el script les haga se pasa por alto. */
  private readonly omitidas = new Set<string>();
  private readonly foraneas: Foranea[] = [];
  /** Cómo se llama en el script cada índice, y si es una restricción de la tabla. */
  private readonly indicesNuevos = new Map<string, { nombre: string; restriccion: boolean }>();
  private readonly reales = sinReales();
  private readonly objetos: Recolector;
  /** La sentencia que se está leyendo. */
  private actual: Pieza[] = [];
  private readonly rutinas = new Map<string, Set<string>>();
  /** Esquemas de PostgreSQL que crea el script. */
  private readonly esquemas = new Set<string>();
  private readonly intercalaciones = new Set<string>();
  /** Cuántas tablas usan cada una. */
  private readonly deTablas = new Map<string, number>();
  /** Lo que les pasa a muchas tablas se dice una sola vez. */
  private readonly grupos = new Map<string, Tabla[]>();
  private readonly avisos: { mensaje: string; posicion?: number }[] = [];

  constructor(motor: MotorSql, script: string, dialecto: Dialecto, base: ContenidoDiagrama) {
    this.script = script;
    this.dialecto = dialecto;
    this.base = base;
    this.c = structuredClone(base);
    this.vacio = !base.tablas.length;
    this.tablas = new Map(this.c.tablas.map((t) => [this.clave(t.nombre), t]));
    this.objetos = new Recolector(
      motor,
      base,
      (x) => this.clave(x),
      (mensaje, posicion) => this.avisar(mensaje, posicion),
    );
  }

  avisar(mensaje: string, posicion?: number) {
    this.avisos.push(posicion === undefined ? { mensaje } : { mensaje, posicion });
  }

  agrupar(mensaje: string, t: Tabla) {
    const tablas = this.grupos.get(mensaje) ?? [];
    if (!tablas.includes(t)) this.grupos.set(mensaje, [...tablas, t]);
  }

  buscar(nombre: string): Tabla | undefined {
    return this.omitidas.has(this.clave(nombre)) ? undefined : this.tablas.get(this.clave(nombre));
  }

  nombrar(llave: string, nombre: string) {
    if (!nombre) return;
    const { nombres } = this.reales;
    let libre = llave;
    for (let n = 2; nombres[libre] !== undefined && nombres[libre] !== nombre; n++) {
      libre = `${llave}#${n}`;
    }
    nombres[libre] = nombre;
  }

  /** Anota algo que un campo o un índice tiene de más, para avisar si un cambio lo quitaría. */
  private detallar(id: string, detalle: string) {
    const antes = this.reales.detalles[id];
    this.reales.detalles[id] = (antes ? `${antes}, ${detalle}` : detalle).slice(0, 4000);
  }

  private clave(nombre: string): string {
    return this.dialecto.clave(nombre);
  }

  private buscarCampo(t: Tabla, nombre: string): Campo | undefined {
    return t.campos.find((c) => this.clave(c.nombre) === this.clave(nombre));
  }

  /** Lo que no se entiende se salta, y el resto se sigue leyendo. */
  private intentar(hacer: () => void, donde = '') {
    try {
      hacer();
    } catch (e) {
      if (!(e instanceof ErrorLectura)) throw e;
      this.avisar(
        tr('{mensaje}{resto}. Esa parte no se importa.', {
          mensaje: e.message,
          resto: donde && tr(' en {donde}', { donde }),
        }),
        e.posicion,
      );
    }
  }

  importar(): Importacion {
    const { lexico } = this.dialecto;
    // En PostgreSQL, `BEGIN ATOMIC … END` trae varias sentencias que son de la misma función.
    const interesa = (p: string) =>
      /^(CREATE|ALTER|DROP|RENAME|COMMENT|EXEC|EXECUTE)$/.test(p) || (lexico.psql && p === 'END');
    const todas = sentencias(this.script, lexico, interesa);
    this.intentar(() => {
      for (const piezas of lexico.psql ? juntarAtomicas(todas) : todas) {
        this.actual = piezas;
        this.intentar(() => this.sentencia(new Lector(this.script, piezas)));
      }
    });
    return this.terminar();
  }

  private sentencia(l: Lector) {
    if (this.dialecto.sentencia?.(l, this)) return;
    if (l.tomar('ALTER')) {
      l.una('ONLINE', 'IGNORE');
      if (l.tomar('TABLE')) this.alterar(l);
    } else if (l.tomar('DROP')) this.borrar(l);
    else if (l.tomar('RENAME', 'TABLE')) {
      for (const parte of l.partes()) {
        const t = this.tabla(parte);
        if (t && parte.tomar('TO')) this.renombrar(t, parte.nombreTabla());
      }
    } else if (l.tomar('CREATE')) this.crear(l);
  }

  // --- CREATE y DROP ---

  private crear(l: Lector) {
    const base = l.una('DATABASE', 'SCHEMA');
    if (base) {
      l.tomar('IF', 'NOT', 'EXISTS');
      const nombre = l.nombre();
      // El diagrama solo guarda el esquema en PostgreSQL, y public ya existe.
      if (this.c.motor === 'postgresql') {
        if (base === 'SCHEMA' && nombre !== 'public') this.esquemas.add(nombre);
        return;
      }
      if (this.c.motor === 'sqlserver' && base === 'SCHEMA') {
        this.esquemas.add(nombre);
        return;
      }
      if (this.vacio) this.c.base = { ...opcionesBase(this.c), crear: true, nombre };
      if (this.c.motor !== 'sqlserver') this.opciones(l);
      return;
    }
    l.tomar('OR', 'REPLACE');
    l.tomar('UNLOGGED');
    if (l.tomar('TABLE')) {
      this.crearTabla(l);
      return;
    }
    l.una('GLOBAL', 'LOCAL');
    if (l.una('TEMPORARY', 'TEMP') && l.tomar('TABLE')) {
      l.tomar('IF', 'NOT', 'EXISTS');
      const nombre = l.nombreTabla();
      this.omitidas.add(this.clave(nombre));
      this.avisar(tr('{nombre} es una tabla temporal, y no se importa.', { nombre }), l.posicion);
      return;
    }
    l.una('ONLINE', 'OFFLINE');
    if (l.palabra(1) === 'INDEX') l.tomar('BITMAP');
    if (l.palabra(1) === 'XML') l.tomar('PRIMARY');
    const especial = l.una('UNIQUE', 'FULLTEXT', 'SPATIAL', 'XML');
    l.una('CLUSTERED', 'NONCLUSTERED');
    if (l.tomar('COLUMNSTORE')) return;
    if (l.tomar('INDEX')) {
      l.tomar('CONCURRENTLY');
      l.tomar('IF', 'NOT', 'EXISTS');
      let nombre = l.palabra() === 'ON' ? '' : l.nombre();
      while (l.signo('.')) nombre = l.nombre();
      if (l.tomar('USING')) l.avanzar();
      if (!l.tomar('ON')) throw new ErrorLectura(tr('Falta la tabla del índice'), l.posicion);
      l.tomar('ONLY');
      const t = this.tabla(l);
      if (t) this.indice(l, t, nombre, especial, false);
      return;
    }
    // Una vista o una rutina puede traer antes su DEFINER y otras opciones.
    while (!l.fin) {
      const tipo = l.una(...Object.keys(RUTINAS).filter((x) => x !== PARTICION));
      // En PostgreSQL suelen ser las que numeran un campo, que ya se importa como autoincremento.
      if (tipo === 'SEQUENCE' && this.c.motor === 'postgresql') return;
      if (tipo) {
        if (tipo === 'VIEW' && l.palabra() === 'LOG') return;
        if (tipo === 'VIRTUAL') l.tomar('TABLE');
        l.tomar('IF', 'NOT', 'EXISTS');
        const nombre = l.nombreTabla();
        if (SE_BORRAN[tipo] && this.objetos.leer(this.script, this.actual))
          this.ocupar(tipo, nombre);
        else this.contar(tipo === 'PROC' ? 'PROCEDURE' : tipo, nombre);
        return;
      }
      l.avanzar();
    }
  }

  /** Algo que no es una tabla. Lo que el script le haga después se pasa por alto. */
  private contar(tipo: string, nombre: string) {
    this.rutinas.set(tipo, (this.rutinas.get(tipo) ?? new Set()).add(this.clave(nombre)));
    this.ocupar(tipo, nombre);
  }

  private ocupar(tipo: string, nombre: string) {
    this.reales.ocupados.push(nombre);
    if (tipo === 'VIEW' || tipo === 'VIRTUAL' || tipo === PARTICION)
      this.omitidas.add(this.clave(nombre));
  }

  private crearTabla(l: Lector) {
    l.tomar('IF', 'NOT', 'EXISTS');
    const { posicion } = l;
    const nombre = l.nombreTabla();
    if (l.tomar('PARTITION', 'OF')) {
      this.contar(PARTICION, nombre);
      return;
    }
    if (this.tablas.has(this.clave(nombre))) {
      const repetida = this.nuevas.has(this.tablas.get(this.clave(nombre))?.id ?? '');
      if (!repetida) this.omitidas.add(this.clave(nombre));
      this.avisar(
        repetida
          ? tr('{nombre} aparece más de una vez en el script. Queda la primera.', { nombre })
          : tr('{nombre} ya está en el diagrama, y no se cambia.', { nombre }),
        posicion,
      );
      return;
    }
    if (nombre.startsWith('#') && this.c.motor === 'sqlserver') {
      this.omitidas.add(this.clave(nombre));
      this.avisar(tr('{nombre} es una tabla temporal, y no se importa.', { nombre }), posicion);
      return;
    }
    const cuerpo = l.esSigno('(') ? l.grupo() : null;
    if (!cuerpo || cuerpo.una('LIKE', 'SELECT')) {
      this.avisar(
        tr('{nombre} copia a otra tabla o consulta, y no se importa.', { nombre }),
        posicion,
      );
      return;
    }
    const t: Tabla = {
      id: crearId(),
      nombre,
      x: 0,
      y: 0,
      color: 'verde',
      comentario: '',
      campos: [],
      indices: [],
      restricciones: [],
    };
    this.c.tablas.push(t);
    this.tablas.set(this.clave(nombre), t);
    this.nuevas.add(t.id);
    // Una clave puede estar escrita antes que sus campos.
    const [campos, restricciones] = [[], []] as [Lector[], Lector[]];
    for (const parte of cuerpo.partes()) {
      (this.dialecto.restricciones.includes(parte.palabra()) ? restricciones : campos).push(parte);
    }
    for (const parte of campos) this.intentar(() => this.agregarCampo(parte, t), nombre);
    // Sus claves pueden nombrar campos que solo están en la tabla madre.
    if (this.c.motor === 'postgresql') this.leerMadres(l.copia(), t);
    for (const parte of restricciones) this.intentar(() => this.restriccion(parte, t), nombre);
    this.opciones(l, t);
  }

  private leerMadres(l: Lector, t: Tabla) {
    while (!l.fin) {
      if (!l.tomar('INHERITS')) l.avanzar();
      else for (const parte of l.grupo().partes()) this.heredarDe(t, parte.nombreTabla());
    }
  }

  private heredarDe(t: Tabla, nombre: string) {
    const madre = this.buscar(nombre);
    if (!madre || madre === t || !this.nuevas.has(t.id)) {
      this.agrupar(tr('no se importa lo que hereda de {valor}', { valor: nombre }), t);
      return;
    }
    if (madresDe(t).includes(madre.id)) return;
    t.postgres = { hereda: [...madresDe(t), madre.id] };
    for (const c of madre.campos) this.copiarEn(t, c);
    // Van delante de los suyos, como los pone PostgreSQL.
    t.campos.sort((a, b) => Number(esHeredado(b)) - Number(esHeredado(a)));
  }

  /** Si la hija ya tiene uno con ese nombre, es el mismo. */
  private copiarEn(t: Tabla, c: Campo) {
    const suyo = this.buscarCampo(t, c.nombre);
    if (suyo) {
      if (!esHeredado(suyo)) {
        suyo.postgres = { ...campoPostgres(suyo), heredado: c.id };
      }
      return;
    }
    const copia = copiaDe(c, {
      id: crearId(),
      pk: false,
      unico: false,
      // Con `serial` se numera por su valor por defecto, y ese sí se hereda.
      autoincremento: c.autoincremento && this.reales.seriales.includes(c.id),
    });
    if (copia.autoincremento) this.reales.seriales.push(copia.id);
    t.campos.push(copia);
    this.enHijas(t, (h) => this.copiarEn(h, copia));
  }

  private enHijas(t: Tabla, hacer: (hija: Tabla) => void) {
    for (const h of this.c.tablas) if (madresDe(h).includes(t.id)) hacer(h);
  }

  private borrar(l: Lector) {
    l.tomar('TEMPORARY');
    if (l.tomar('INDEX')) {
      l.tomar('IF', 'EXISTS');
      const nombre = l.nombre();
      const t = l.tomar('ON') && this.tabla(l);
      if (t) this.borrarIndice(t, nombre);
      return;
    }
    const clase = SE_BORRAN[l.palabra()];
    if (clase) {
      l.avanzar();
      l.tomar('IF', 'EXISTS');
      this.objetos.borrar(clase, l.nombreTabla());
      return;
    }
    if (!l.tomar('TABLE')) return;
    l.tomar('IF', 'EXISTS');
    for (const parte of l.partes()) {
      const nombre = this.clave(parte.nombreTabla());
      const t = this.tablas.get(nombre);
      // Los scripts suelen borrar cada tabla antes de crearla: las del diagrama no se tocan.
      if (!t || !this.nuevas.has(t.id)) continue;
      this.quitarTabla(t);
    }
  }

  private quitarTabla(t: Tabla) {
    this.tablas.delete(this.clave(t.nombre));
    this.nuevas.delete(t.id);
    this.c.tablas.splice(this.c.tablas.indexOf(t), 1);
    this.quitarForaneas((f) => f.tabla === t);
    for (const [mensaje, tablas] of this.grupos) {
      const quedan = tablas.filter((x) => x !== t);
      if (quedan.length) this.grupos.set(mensaje, quedan);
      else this.grupos.delete(mensaje);
    }
  }

  /** Opciones que van después de los campos de una tabla, o del nombre de la base. */
  private opciones(l: Lector, t?: Tabla) {
    let juego = '';
    let intercalacion = '';
    while (!l.fin) {
      if (l.tomar('PARTITION')) {
        if (t) this.agrupar(tr('sus particiones no se importan'), t);
        break;
      }
      if (l.tomar('INHERITS')) {
        l.grupo();
        continue;
      }
      if (t && this.dialecto.opcion?.(l, t, this)) continue;
      if (l.tomar('WITH', 'SYSTEM', 'VERSIONING')) {
        if (t) this.agrupar(tr('no se importa que guarde su historial'), t);
        continue;
      }
      const opcion = l.tomar('CHARACTER', 'SET')
        ? 'CHARSET'
        : l.una('COMMENT', 'CHARSET', 'COLLATE', 'ENGINE');
      if (!opcion) {
        l.avanzar();
        continue;
      }
      l.signo('=');
      const { valor } = l.avanzar();
      if (opcion === 'COMMENT' && t) t.comentario = valor.slice(0, 2000);
      if (opcion === 'CHARSET') juego = valor;
      if (opcion === 'COLLATE') intercalacion = valor;
      if (opcion === 'ENGINE' && t && !/^innodb$/i.test(valor)) {
        this.agrupar(tr('{valor} pasa a InnoDB', { valor }), t);
      }
    }
    const usada = intercalacion || (/^utf8mb4$/i.test(juego) ? '' : juego);
    this.anotarIntercalacion(usada);
    this.deTablas.set(this.clave(usada), (this.deTablas.get(this.clave(usada)) ?? 0) + 1);
  }

  private anotarIntercalacion(nombre: string) {
    if (nombre) this.intercalaciones.add(nombre.toLowerCase());
  }

  // --- ALTER TABLE ---

  /** La tabla que nombra una sentencia, si está y es de las que se importan. */
  private tabla(l: Lector): Tabla | undefined {
    const { posicion } = l;
    const nombre = l.nombreTabla();
    if (this.omitidas.has(this.clave(nombre))) return undefined;
    const t = this.tablas.get(this.clave(nombre));
    if (!t) this.avisar(tr('El script cambia {nombre}, pero no la crea.', { nombre }), posicion);
    return t;
  }

  private alterar(l: Lector) {
    l.tomar('IF', 'EXISTS');
    l.tomar('ONLY');
    // pg_dump también cambia así el dueño de vistas y secuencias.
    const despues = l.copia();
    despues.nombreTabla();
    if (despues.palabra() === 'OWNER') return;
    const t = this.tabla(l);
    if (!t) return;
    // SQL Server dice así si comprueba las filas que ya están.
    if (l.palabra(1) === 'CHECK' || l.palabra(1) === 'NOCHECK') l.tomar('WITH') && l.avanzar();
    const agrega = this.c.motor === 'sqlserver' && l.palabra() === 'ADD';
    for (const [i, parte] of l.partes().entries()) {
      // Y ahí un solo ADD vale para todo lo que sigue.
      this.intentar(() => (agrega && i ? this.agregar(parte, t) : this.cambio(parte, t)), t.nombre);
    }
  }

  private agregar(l: Lector, t: Tabla) {
    if (this.dialecto.restricciones.includes(l.palabra())) {
      this.restriccion(l, t);
      return;
    }
    if (l.tomar('PARTITION')) return;
    l.tomar('COLUMN');
    l.tomar('IF', 'NOT', 'EXISTS');
    if (l.esSigno('(')) for (const parte of l.grupo().partes()) this.agregar(parte, t);
    else this.agregarCampo(l, t);
  }

  private cambio(l: Lector, t: Tabla) {
    const { posicion } = l;
    if (this.c.motor === 'oracle' && ['ADD', 'MODIFY'].includes(l.palabra())) {
      // Varios cambios pueden ir seguidos, sin comas.
      while (!l.fin) {
        const agrega = l.una('ADD', 'MODIFY') === 'ADD';
        const este = l.hasta(['ADD', 'MODIFY']);
        if (agrega) this.agregar(este, t);
        else {
          const partes = este.esSigno('(') ? este.grupo().partes() : [este];
          for (const parte of partes) this.retocar(parte, t);
        }
      }
    } else if (l.tomar('ADD')) this.agregar(l, t);
    else if (l.tomar('ATTACH', 'PARTITION')) {
      // pg_dump crea cada partición como una tabla más, y luego la une a la suya.
      const nombre = l.nombreTabla();
      const particion = this.buscar(nombre);
      if (particion && this.nuevas.has(particion.id)) this.quitarTabla(particion);
      this.contar(PARTICION, nombre);
    } else if (l.una('MODIFY', 'CHANGE')) {
      const cambia = l.ver(-1)?.valor.toUpperCase() === 'CHANGE';
      l.tomar('COLUMN');
      l.tomar('IF', 'EXISTS');
      const viejo = this.buscarCampo(t, cambia ? l.nombre() : (l.ver()?.valor ?? ''));
      if (!viejo) throw new ErrorLectura(tr('Se cambia un campo que no existe'), posicion);
      this.agregarCampo(l, t, viejo);
    } else if (l.tomar('DROP')) this.quitar(l, t);
    else if (l.tomar('ALTER')) {
      l.tomar('COLUMN');
      const entero = l.copia();
      const campo = this.buscarCampo(t, l.nombre());
      if (!campo) return;
      if (l.tomar('SET', 'DEFAULT')) campo.porDefecto = this.dialecto.defecto(l, campo);
      else if (l.tomar('DROP', 'DEFAULT')) campo.porDefecto = null;
      else if (l.tomar('SET', 'NOT', 'NULL')) campo.nulo = false;
      else if (l.tomar('DROP', 'NOT', 'NULL')) campo.nulo = true;
      else if (l.tomar('SET', 'DATA', 'TYPE') || l.tomar('TYPE')) {
        const lugar = `${t.nombre}.${campo.nombre}`;
        const avisar = (mensaje: string) => this.avisar(`${lugar}: ${mensaje}.`, posicion);
        const { tipo, parametros, valores, sinSigno, postgres } = nuevoCampo(
          this.dialecto.tipo(l, avisar),
        );
        Object.assign(campo, { tipo, parametros, valores, sinSigno, postgres });
        if (!postgres) delete campo.postgres;
      } else if (l.tomar('ADD')) this.dialecto.atributo(l, campo, t, this);
      else if (this.c.motor === 'sqlserver') {
        // Dice otra vez el tipo y si acepta NULL. Lo demás se queda como estaba.
        const { porDefecto, autoincremento, comentario } = campo;
        this.agregarCampo(entero.copia(), t, campo);
        Object.assign(campo, { porDefecto, autoincremento, comentario });
      }
    } else if (l.tomar('RENAME')) {
      const cual = l.una('COLUMN', 'INDEX', 'KEY', 'CONSTRAINT');
      if (!cual) {
        l.una('TO', 'AS');
        this.renombrar(t, l.nombreTabla());
        return;
      }
      const viejo = l.nombre();
      l.tomar('TO');
      const nuevo = l.nombre();
      if (cual === 'CONSTRAINT') {
        const r = t.restricciones.find((x) => this.clave(x.nombre) === this.clave(viejo));
        if (r) r.nombre = nuevo;
      } else if (cual === 'COLUMN') {
        const campo = this.buscarCampo(t, viejo);
        if (campo) this.renombrarCampo(t, campo, nuevo);
      } else {
        const indice = t.indices.find((i) => this.clave(i.nombre) === this.clave(viejo));
        if (indice) indice.nombre = nuevo;
      }
    } else if (l.tomar('INHERIT')) this.heredarDe(t, l.nombreTabla());
    else if (l.tomar('NO', 'INHERIT')) {
      const madre = this.buscar(l.nombreTabla());
      const suyos = new Set(madre?.campos.map((c) => c.id));
      for (const c of t.campos) {
        if (!suyos.has(c.postgres?.heredado ?? '')) continue;
        const { heredado: _, ...resto } = campoPostgres(c);
        c.postgres = resto;
      }
      const hereda = madresDe(t).filter((id) => id !== madre?.id);
      if (hereda.length) t.postgres = { hereda };
      else delete t.postgres;
    } else this.opciones(l, t);
  }

  /** En Oracle, MODIFY solo dice lo que cambia: `MODIFY (precio NOT NULL)`. */
  private retocar(l: Lector, t: Tabla) {
    const entero = l.copia();
    const campo = this.buscarCampo(t, l.nombre());
    if (!campo) return;
    const antes = { ...campo };
    const conTipo = !l.fin && !ATRIBUTOS.includes(l.palabra());
    if (conTipo) this.agregarCampo(entero.copia(), t, campo);
    else this.atributos(l, t, campo);
    const dice = (palabra: string) => {
      const resto = entero.copia();
      while (!resto.fin) if (resto.avanzar().valor.toUpperCase() === palabra) return true;
      return false;
    };
    if (!conTipo) return;
    campo.comentario = antes.comentario;
    campo.autoincremento ||= antes.autoincremento;
    if (!dice('NULL')) campo.nulo = antes.nulo;
    if (!dice('DEFAULT')) campo.porDefecto = antes.porDefecto;
  }

  private quitar(l: Lector, t: Tabla) {
    if (l.tomar('PRIMARY', 'KEY')) {
      for (const c of t.campos) c.pk = false;
      return;
    }
    const foranea = l.tomar('FOREIGN', 'KEY');
    const cual = foranea ? 'FOREIGN' : l.una('INDEX', 'KEY', 'CONSTRAINT', 'CHECK', 'COLUMN');
    l.tomar('IF', 'EXISTS');
    const nombre = l.nombre();
    if (cual === 'INDEX' || cual === 'KEY') this.borrarIndice(t, nombre);
    else if (cual && cual !== 'COLUMN') {
      this.quitarForaneas((f) => f.tabla === t && this.clave(f.nombre) === this.clave(nombre));
      if (foranea) return;
      t.restricciones = t.restricciones.filter((r) => this.clave(r.nombre) !== this.clave(nombre));
      this.borrarIndice(t, nombre);
    } else {
      const campo = this.buscarCampo(t, nombre);
      if (!campo) return;
      t.campos.splice(t.campos.indexOf(campo), 1);
      for (const i of t.indices) i.campos = i.campos.filter((id) => id !== campo.id);
      t.indices = t.indices.filter((i) => i.campos.length);
      this.quitarForaneas((f) => f.tabla === t && f.campos.includes(campo.id));
    }
  }

  private quitarForaneas(cuales: (f: Foranea) => boolean) {
    const quedan = this.foraneas.filter((f) => !cuales(f));
    this.foraneas.splice(0, this.foraneas.length, ...quedan);
  }

  private borrarIndice(t: Tabla, nombre: string) {
    t.indices = t.indices.filter((i) => this.clave(i.nombre) !== this.clave(nombre));
  }

  private renombrar(t: Tabla, nombre: string) {
    const vieja = this.clave(t.nombre);
    this.tablas.delete(vieja);
    this.tablas.set(this.clave(nombre), t);
    for (const f of this.foraneas) if (this.clave(f.destino) === vieja) f.destino = nombre;
    t.nombre = nombre;
  }

  private renombrarCampo(t: Tabla, campo: Campo, nombre: string) {
    const viejo = this.clave(campo.nombre);
    for (const f of this.foraneas) {
      if (this.clave(f.destino) !== this.clave(t.nombre)) continue;
      f.camposDestino = f.camposDestino.map((x) => (this.clave(x) === viejo ? nombre : x));
    }
    campo.nombre = nombre;
    this.enHijas(t, (h) => {
      const suyo = h.campos.find((x) => x.postgres?.heredado === campo.id);
      if (suyo) this.renombrarCampo(h, suyo, nombre);
    });
  }

  // --- Campos ---

  /** Agrega un campo, o cambia la definición de `viejo` y conserva sus claves. */
  private agregarCampo(l: Lector, t: Tabla, viejo?: Campo) {
    const { posicion } = l;
    const nombre = l.nombre();
    const lugar = `${t.nombre}.${nombre}`;
    const avisar = (mensaje: string) => this.avisar(`${lugar}: ${mensaje}.`, posicion);
    const desde = l.posicion;
    const campo = nuevoCampo({ nombre, ...this.dialecto.tipo(l, avisar) });
    const escrito = this.script.slice(desde, l.anterior);
    if (viejo) {
      this.renombrarCampo(t, viejo, nombre);
      const { id, pk, unico } = viejo;
      Object.assign(viejo, campo, { id, pk, unico: unico || campo.unico });
    } else {
      t.campos.push(campo);
      this.enHijas(t, (h) => this.copiarEn(h, campo));
    }
    const actual = viejo ?? campo;
    this.reales.tipos[actual.id] = escrito.slice(0, 4000);
    delete this.reales.colaciones[actual.id];
    delete this.reales.detalles[actual.id];
    const automatico = this.nombreAutomatico(t, [actual.id], true);
    if (actual.unico) {
      // Como índice hasta el final, para que el script pueda borrarlo por su nombre.
      actual.unico = false;
      this.agregarIndice(t, automatico, [actual.id], true, undefined, true);
    }

    this.atributos(l, t, actual);
  }

  /** Lo que sigue al tipo de un campo. */
  private atributos(
    l: Lector,
    t: Tabla,
    actual: Campo,
    automatico = this.nombreAutomatico(t, [actual.id], true),
  ) {
    const { posicion } = l;
    const avisar = (mensaje: string) =>
      this.avisar(`${t.nombre}.${actual.nombre}: ${mensaje}.`, posicion);
    let restriccion = '';
    let intercalacion = '';
    let desde = l.posicion;
    const anotar = () => {
      this.anotarAtributo(actual, this.script.slice(desde, l.anterior));
      desde = l.posicion;
    };
    while (!l.fin) {
      if (l.posicion > desde) anotar();
      if (this.dialecto.atributo(l, actual, t, this)) continue;
      if (l.tomar('NOT', 'NULL')) actual.nulo = false;
      else if (l.tomar('NULL')) actual.nulo = true;
      else if (l.tomar('DEFAULT')) {
        actual.porDefecto = this.dialecto.defecto(l, actual);
        this.nombrar(`df:${actual.id}`, restriccion);
        restriccion = '';
      } else if (l.tomar('PRIMARY', 'KEY')) {
        actual.pk = true;
        this.nombrar(`pk:${t.id}`, restriccion);
        restriccion = '';
      } else if (l.tomar('UNIQUE')) {
        l.tomar('KEY');
        this.agregarIndice(t, restriccion || automatico, [actual.id], true, undefined, true);
        restriccion = '';
      } else if (l.tomar('CONSTRAINT')) {
        restriccion = l.palabra() === 'CHECK' ? '' : l.nombre();
      } else if (l.tomar('CHECK')) {
        this.condicion(l, t, restriccion);
        restriccion = '';
      } else if (l.palabra() === 'REFERENCES') {
        this.foranea(l, t, [actual.id], restriccion);
        restriccion = '';
      } else if (l.tomar('COLLATE')) intercalacion = l.avanzar().valor;
      else if (l.tomar('CHARSET') || l.tomar('CHARACTER', 'SET')) {
        const { valor } = l.avanzar();
        if (!/^utf8mb4$/i.test(valor) && l.palabra() !== 'COLLATE') this.anotarIntercalacion(valor);
      } else if (l.tomar('GENERATED', 'ALWAYS', 'AS') || l.tomar('AS')) {
        l.grupo();
        l.una('STORED', 'VIRTUAL', 'PERSISTENT');
        avisar(tr('es un campo calculado, y queda como uno normal'));
      } else if (l.tomar('FIRST')) this.mover(t, actual, 0);
      else if (l.tomar('AFTER')) {
        const anterior = this.buscarCampo(t, l.nombre());
        if (anterior && anterior !== actual) {
          this.mover(t, actual, 0);
          this.mover(t, actual, t.campos.indexOf(anterior) + 1);
        }
      } else {
        avisar(tr('no se importa «{valor}», que Esquemia no conoce', { valor: l.avanzar().valor }));
        if (l.esSigno('(')) l.grupo();
      }
    }
    if (l.anterior > desde) anotar();
    // MariaDB la escribe siempre en un campo JSON: no es de la persona.
    if (intercalacion && actual.tipo !== 'JSON') this.anotarIntercalacion(intercalacion);
    actual.comentario = actual.comentario.slice(0, 2000);
  }

  /** Guarda lo que el diagrama no dice de un campo, y un cambio de su tipo podría quitarle. */
  private anotarAtributo(campo: Campo, escrito: string) {
    const { calculados, seriales, colaciones } = this.reales;
    const texto = escrito.trim();
    if (/^(COLLATE|CHARACTER\s+SET|CHARSET)\b/i.test(texto)) {
      colaciones[campo.id] = `${colaciones[campo.id] ?? ''} ${texto}`.trim().slice(0, 4000);
    } else if (/^(GENERATED\s+ALWAYS\s+)?AS\b(?!\s+(IDENTITY|ROW))/i.test(texto)) {
      calculados.push(campo.id);
      // En SQLite, cambiar algo de la tabla obliga a escribirlo de nuevo.
      if (this.c.motor === 'sqlite') this.detallar(campo.id, texto);
    } else if (/^DEFAULT\s.*\bnextval\s*\(/is.test(texto)) seriales.push(campo.id);
    else if (
      /^(INVISIBLE|COLUMN_FORMAT|STORAGE|SRID|ZEROFILL|MASKED|SPARSE|ROWGUIDCOL|GENERATED\s+ALWAYS\s+AS\s+ROW)\b/i.test(
        texto,
      )
    ) {
      this.detallar(campo.id, texto);
    }
  }

  private mover(t: Tabla, campo: Campo, hasta: number) {
    const desde = t.campos.indexOf(campo);
    t.campos.splice(desde, 1);
    t.campos.splice(hasta > desde ? hasta - 1 : hasta, 0, campo);
  }

  // --- Claves, índices y condiciones ---

  private restriccion(l: Lector, t: Tabla) {
    let nombre = '';
    if (l.tomar('CONSTRAINT') && !this.dialecto.restricciones.includes(l.palabra()))
      nombre = l.nombre();
    l.tomar('IF', 'NOT', 'EXISTS');
    if (l.tomar('PRIMARY', 'KEY')) {
      this.nombrar(`pk:${t.id}`, nombre);
      // MySQL admite un nombre aquí, y no lo usa.
      if (!l.esSigno('(') && l.palabra() !== 'USING') l.nombre();
      const campos = this.camposIndice(l, t)?.campos ?? [];
      for (const c of t.campos) c.pk = campos.includes(c.id);
      const enOrden = t.campos.filter((c) => c.pk).map((c) => c.id);
      if (enOrden.join() !== campos.join()) {
        this.agrupar(tr('la clave primaria queda en el orden de los campos'), t);
      }
    } else if (l.tomar('FOREIGN', 'KEY')) {
      l.tomar('IF', 'NOT', 'EXISTS');
      if (!l.esSigno('(')) nombre ||= l.nombre();
      const campos = l
        .grupo()
        .partes()
        .map((p) => this.exigirCampo(p, t));
      this.foranea(l, t, campos, nombre);
    } else if (l.tomar('CHECK')) {
      l.tomar('NOT', 'FOR', 'REPLICATION');
      this.condicion(l, t, nombre);
    } else if (l.tomar('DEFAULT')) {
      // `ADD CONSTRAINT df DEFAULT 0 FOR campo`.
      const valor = l.hasta(['FOR']);
      l.tomar('FOR');
      const id = this.exigirCampo(l, t);
      this.nombrar(`df:${id}`, nombre);
      for (const c of t.campos) if (c.id === id) c.porDefecto = this.dialecto.defecto(valor, c);
    } else if (l.tomar('PERIOD')) this.agrupar(tr('no se importa que guarde su historial'), t);
    else if (l.tomar('NOT', 'NULL')) {
      const id = this.exigirCampo(l, t);
      for (const c of t.campos) if (c.id === id) c.nulo = false;
    } else if (l.tomar('EXCLUDE')) this.agrupar(tr('sus restricciones EXCLUDE no se importan'), t);
    else if (l.tomar('LIKE')) {
      this.agrupar(tr('no se importa lo que copia de {l} con LIKE', { l: l.nombreTabla() }), t);
    } else {
      const especial = l.una('UNIQUE', 'FULLTEXT', 'SPATIAL');
      l.una('CLUSTERED', 'NONCLUSTERED');
      l.una('INDEX', 'KEY');
      let unico = false;
      l.tomar('IF', 'NOT', 'EXISTS');
      l.tomar('NULLS', 'NOT', 'DISTINCT');
      if (!l.esSigno('(') && l.palabra() !== 'USING') nombre = l.nombre();
      if (l.una('UNIQUE') && !especial) unico = true;
      l.una('CLUSTERED', 'NONCLUSTERED');
      this.indice(l, t, nombre, unico ? 'UNIQUE' : especial, true);
    }
  }

  private exigirCampo(l: Lector, t: Tabla): string {
    const { posicion } = l;
    const nombre = l.nombre();
    const campo = this.buscarCampo(t, nombre);
    if (!campo) throw new ErrorLectura(tr('Falta el campo {nombre}', { nombre }), posicion);
    return campo.id;
  }

  /** Nulo si se indexa una expresión y no solo campos. */
  private camposIndice(
    l: Lector,
    t: Tabla,
  ): {
    campos: string[];
    recortados: string[];
    alTope: boolean;
    alReves: boolean;
    metodo: string;
  } | null {
    const metodo = l.tomar('USING') ? l.nombre().toLowerCase() : 'btree';
    const partes = l.grupo().partes();
    const conFuncion = (p: Lector) => p.esSigno('(', 1) && !this.dialecto.indicesConLargo;
    if (partes.some((p) => p.esSigno('(') || conFuncion(p))) return null;
    const campos = partes.map((p) => this.exigirCampo(p, t));
    // `nombre(20)` indexa solo las primeras 20 letras.
    const recortados = campos.filter((_, i) => partes[i]?.esSigno('('));
    // MariaDB recorta él solo el índice de un campo largo, y así lo muestra: 3072 bytes son 768 letras.
    // Un TINYTEXT entero son 255.
    const corto = /^TINY/.test(t.campos.find((c) => c.id === campos[0])?.tipo ?? '');
    const alTope =
      this.c.motor === 'mariadb' &&
      partes.length === 1 &&
      (corto ? /^255$/ : /^(768|3072)$/).test(partes[0]?.ver(1)?.valor ?? '');
    let alReves = false;
    partes.forEach((p, i) => {
      while (!p.fin) {
        const palabra = p.avanzar().valor.toUpperCase();
        if (palabra === 'DESC') alReves = true;
        // SQLite también lo admite aquí: `PRIMARY KEY (id AUTOINCREMENT)`.
        const campo = palabra === 'AUTOINCREMENT' && t.campos.find((c) => c.id === campos[i]);
        if (campo) campo.autoincremento = true;
      }
    });
    if (alReves) this.agrupar(tr('sus índices con DESC quedan en el orden normal'), t);
    return { campos, recortados, alTope, alReves, metodo };
  }

  private indice(l: Lector, t: Tabla, nombre: string, especial: string, restriccion: boolean) {
    const { posicion } = l;
    const lugar = tr('{nombre}: el índice {nombre2}', {
      nombre: t.nombre,
      nombre2: nombre,
    }).trimEnd();
    if (especial && especial !== 'UNIQUE') {
      this.avisar(tr('{lugar} es {especial}, y no se importa.', { lugar, especial }), posicion);
      return;
    }
    const leido = this.camposIndice(l, t);
    if (!leido) {
      this.avisar(tr('{lugar} usa una expresión, y no se importa.', { lugar }), posicion);
      return;
    }
    if (leido.recortados.length && (especial === 'UNIQUE' || !leido.alTope)) {
      const largo = t.campos.some(
        (c) => leido.recortados.includes(c.id) && /TEXT$|BLOB$/.test(c.tipo),
      );
      this.avisar(
        largo
          ? tr('{lugar} cubre solo el principio de un texto largo, y no se importa.', { lugar })
          : tr('{lugar} cubre solo el principio de un campo, y pasa a cubrirlo entero.', { lugar }),
        posicion,
      );
      if (largo) return;
    }
    let donde = '';
    const detalles = [leido.alReves && 'DESC', leido.recortados.length && !leido.alTope && '(…)'];
    while (!l.fin) {
      if (l.tomar('INCLUDE')) {
        this.agrupar(tr('sus índices no llevan los campos de INCLUDE'), t);
        detalles.push('INCLUDE');
      } else if (l.tomar('WHERE')) {
        // Después SQL Server puede decir cómo lo guarda.
        donde = this.expresion(l.hasta(['WITH', 'ON']).expresion());
        break;
      } else l.avanzar();
    }
    const agregar = (propio?: Indice['postgres']) => {
      const unico = especial === 'UNIQUE';
      const id = this.agregarIndice(t, nombre, leido.campos, unico, propio, restriccion && unico);
      const lista = detalles.filter(Boolean).join(', ');
      if (lista) this.detallar(id, lista);
    };
    const metodo = METODOS.find((m) => m === leido.metodo);
    if (this.c.motor !== 'postgresql') {
      if (donde && !this.dialecto.parciales) {
        this.avisar(tr('{lugar} solo mira algunas filas, y no se importa.', { lugar }), posicion);
        return;
      }
      const parcial = donde ? { metodo: 'btree' as const, donde } : undefined;
      agregar(parcial);
      return;
    }
    const campos = t.campos.filter((c) => leido.campos.includes(c.id));
    if (!metodo || !campos.every((c) => admiteIndice(c, metodo))) {
      this.avisar(
        tr('{lugar} es de una clase que Esquemia no tiene, y no se importa.', { lugar }),
        posicion,
      );
      return;
    }
    const propio = metodo === 'btree' && !donde ? undefined : { metodo, donde };
    agregar(propio);
  }

  private expresion(texto: string): string {
    return this.dialecto.expresion?.(texto) ?? texto;
  }

  /** El que le pone el motor a un índice sin nombre, o vacío si lo inventa cada vez. */
  private nombreAutomatico(t: Tabla, campos: string[], restriccion: boolean): string {
    const nombres = campos.map((id) => t.campos.find((c) => c.id === id)?.nombre ?? '');
    if (this.c.motor === 'postgresql') {
      return [t.nombre, ...nombres, restriccion ? 'key' : 'idx'].join('_');
    }
    return /^(mysql|mariadb)$/.test(this.c.motor ?? '') ? (nombres[0] ?? '') : '';
  }

  private agregarIndice(
    t: Tabla,
    nombre: string,
    campos: string[],
    unico: boolean,
    postgres?: Indice['postgres'],
    restriccion = false,
  ): string {
    const id = crearId();
    const nombres = campos.map((x) => t.campos.find((c) => c.id === x)?.nombre);
    const libre = nombreLibre(
      nombre || [unico ? 'uq' : 'ix', t.nombre, ...nombres].join('_').slice(0, 59),
      nombresDeIndices(this.c, t),
      (x) => this.clave(x),
    );
    t.indices.push({ id, nombre: libre, campos, unico, ...(postgres && { postgres }) });
    this.indicesNuevos.set(id, { nombre, restriccion });
    return id;
  }

  private condicion(l: Lector, t: Tabla, nombre: string) {
    const { posicion } = l;
    const expresion = this.expresion(l.grupo().expresion());
    if (l.tomar('NOT', 'ENFORCED') || l.tomar('DISABLE')) {
      this.avisar(
        tr('{nombre}: la condición {expresion} está desactivada, y no se importa.', {
          nombre: t.nombre,
          expresion,
        }),
        posicion,
      );
      return;
    }
    l.tomar('ENFORCED');
    const tipos = t.campos.map((c) => c.tipo);
    if (this.dialecto.condicion?.(expresion, t)) {
      const cual = t.campos.find((c, i) => c.tipo !== tipos[i]);
      if (cual) this.nombrar(`tipo:${cual.id}`, nombre);
      else this.nombrarObligatorio(expresion, t, nombre);
      return;
    }
    // MySQL y MariaDB numeran las que no tienen nombre: se deja que lo vuelvan a hacer.
    const automatico =
      this.clave(nombre).startsWith(`${this.clave(t.nombre)}_chk_`) ||
      /^constraint_\d+$/i.test(nombre) ||
      // Y SQL Server les pone uno distinto en cada base.
      (this.c.motor === 'sqlserver' && /^CK__.*__[0-9A-F]{8}$/i.test(nombre));
    const id = crearId();
    t.restricciones.push({ id, nombre: automatico ? '' : nombre, expresion });
    this.nombrar(`ck:${id}`, nombre);
  }

  /** Para que el campo deje de ser obligatorio hay que quitar la condición por su nombre. */
  private nombrarObligatorio(expresion: string, t: Tabla, nombre: string) {
    const campo = /^"?(.+?)"?\s+IS\s+NOT\s+NULL$/is.exec(expresion.trim())?.[1];
    const suyo = t.campos.find((c) => this.clave(c.nombre) === this.clave(campo ?? ''));
    if (suyo) this.nombrar(`nn:${suyo.id}`, nombre);
  }

  private foranea(l: Lector, t: Tabla, campos: string[], nombre: string) {
    const { posicion } = l;
    if (!l.tomar('REFERENCES')) throw new ErrorLectura(tr('Falta REFERENCES'), posicion);
    const destino = l.nombreTabla();
    const camposDestino = l.esSigno('(')
      ? l
          .grupo()
          .partes()
          .map((p) => p.nombre())
      : [];
    const f: Foranea = {
      nombre,
      tabla: t,
      campos,
      destino,
      camposDestino,
      alBorrar: this.dialecto.sinAccion,
      alActualizar: this.dialecto.sinAccion,
      posicion,
    };
    for (;;) {
      if (l.tomar('MATCH')) l.avanzar();
      else if (l.tomar('ON', 'DELETE')) f.alBorrar = this.accion(l);
      else if (l.palabra() === 'ON' && l.palabra(1) === 'UPDATE') {
        l.tomar('ON', 'UPDATE');
        f.alActualizar = this.accion(l);
      } else break;
    }
    if (l.palabra() === 'DEFERRABLE') {
      this.agrupar(tr('sus claves foráneas dejan de ser DEFERRABLE'), t);
    }
    this.foraneas.push(f);
  }

  private accion(l: Lector): AccionFk {
    if (l.tomar('SET', 'NULL')) {
      if (l.esSigno('(')) l.grupo();
      return 'SET NULL';
    }
    if (l.tomar('NO', 'ACTION')) return 'NO ACTION';
    if (l.tomar('SET', 'DEFAULT')) {
      if (l.esSigno('(')) l.grupo();
      const { alBorrar } = accionesDe(this.c.motor);
      if (alBorrar.includes('SET DEFAULT')) return 'SET DEFAULT';
      const [accion = 'RESTRICT'] = alBorrar;
      this.avisar(
        tr('SET DEFAULT queda como {accion}, porque Esquemia no lo tiene.', { accion }),
        l.posicion,
      );
      return accion;
    }
    return l.una('CASCADE', 'RESTRICT') === 'CASCADE' ? 'CASCADE' : 'RESTRICT';
  }

  // --- Final ---

  private relacionar() {
    for (const f of this.foraneas) {
      const destino = this.tablas.get(this.clave(f.destino));
      const lugar = tr('{nombre} apunta a {destino}', {
        nombre: f.tabla.nombre,
        destino: f.destino,
      });
      if (!destino) {
        this.avisar(
          tr('{lugar}, que no está en el script. Esa relación no se importa.', { lugar }),
          f.posicion,
        );
        continue;
      }
      const claves = f.camposDestino.length
        ? f.camposDestino.map((n) => this.buscarCampo(destino, n)?.id)
        : destino.campos.filter((c) => c.pk).map((c) => c.id);
      const pares = f.campos.flatMap((origen, i) => {
        const id = claves[i];
        return id ? [{ origen, destino: id }] : [];
      });
      if (!pares.length || pares.length !== claves.length || pares.length !== f.campos.length) {
        this.avisar(
          tr('{lugar}, pero no encontré sus campos. Esa relación no se importa.', { lugar }),
          f.posicion,
        );
        continue;
      }
      for (const par of pares) {
        const campo = f.tabla.campos.find((c) => c.id === par.origen);
        const clave = destino.campos.find((c) => c.id === par.destino);
        if (campo?.tipo === '') {
          Object.assign(campo, { tipo: clave?.tipo, parametros: clave?.parametros });
        }
      }
      const repetida = this.c.relaciones.find(
        (r) => r.origen === f.tabla.id && JSON.stringify(r.pares) === JSON.stringify(pares),
      );
      const id = repetida?.id ?? crearId();
      this.nombrar(`fk:${id}`, f.nombre);
      if (repetida) continue;
      this.c.relaciones.push({
        id,
        origen: f.tabla.id,
        destino: destino.id,
        pares,
        alBorrar: f.alBorrar,
        alActualizar: f.alActualizar,
      });
    }
    for (const t of this.c.tablas) {
      for (const c of t.campos) if (!c.tipo) Object.assign(c, iniciales(this.c).campo);
    }
  }

  /** Deja los índices como los guarda el editor. */
  private ordenarIndices() {
    const deForaneas = new Map(
      this.c.relaciones.map((r) => [r.pares.map((p) => p.origen).join(), r.id]),
    );
    for (const t of this.c.tablas) {
      t.indices = t.indices.filter((i) => {
        const nuevo = this.indicesNuevos.get(i.id);
        if (!nuevo) return true;
        if (this.c.motor === 'sqlserver' && i.unico) this.sinValor(t, i);
        // Oracle deja crear antes el índice que usará la clave, y no admite otro igual.
        const deClave = t.campos.filter((c) => c.pk).map((c) => c.id);
        if (this.c.motor === 'oracle' && i.campos.join() === deClave.join()) return false;
        const [unico, ...mas] = i.campos;
        const completo = !i.postgres;
        const campo = completo && !mas.length && i.unico && t.campos.find((c) => c.id === unico);
        if (campo) campo.unico = true;
        // El índice de una clave foránea lo pone el generador.
        const relacion = !i.unico && completo ? deForaneas.get(i.campos.join()) : undefined;
        const llave = campo ? `uq:${campo.id}` : relacion ? `ix:${relacion}` : `in:${i.id}`;
        const { nombres, restricciones, detalles } = this.reales;
        // Si hay dos iguales, `nombrar` les pone llaves distintas.
        this.nombrar(
          llave,
          nuevo.nombre || this.nombreAutomatico(t, i.campos, i.unico && !!nuevo.restriccion),
        );
        if (nuevo.restriccion) {
          for (const [k, nombre] of Object.entries(nombres)) {
            if (k.split('#')[0] === llave && nombre === nuevo.nombre) restricciones.push(k);
          }
        }
        const detalle = detalles[i.id];
        if (detalle && llave !== `in:${i.id}`) {
          delete detalles[i.id];
          detalles[llave] = detalle;
        }
        return !campo && !relacion;
      });
    }
  }

  /** En SQL Server, un índice único puede dejar repetir las filas sin valor, o no. */
  private sinValor(t: Tabla, i: Indice) {
    const nulos = t.campos.filter((c) => i.campos.includes(c.id) && c.nulo && !c.pk);
    if (!i.postgres) {
      if (nulos.length && !recibeRelacion(this.c, t, i.campos)) {
        this.agrupar(tr('sus campos únicos pasan a aceptar varias filas sin valor'), t);
      }
      return;
    }
    const partes = i.postgres.donde
      .split(/\s+AND\s+/i)
      .map((x) => /^\(?(.+?)\s+IS\s+NOT\s+NULL\)?$/i.exec(x.trim())?.[1] ?? '')
      .map((x) => this.clave(sinCitar(x)));
    const mismos =
      partes.length === nulos.length && nulos.every((c) => partes.includes(this.clave(c.nombre)));
    // Así lo escribe Esquemia, y no hace falta decirlo.
    if (mismos) delete i.postgres;
  }

  /** Lo que no cabe se quita y se avisa: que una parte sea muy larga no impide importar el resto. */
  private ajustar() {
    const recortar = <T extends { nombre: string }>(x: T, de: string) => {
      if (x.nombre.length <= MAXIMO.nombre) return;
      this.avisar(tr('Un nombre muy largo se recorta en {de}.', { de }));
      x.nombre = x.nombre.slice(0, MAXIMO.nombre);
    };
    for (const t of this.c.tablas) {
      recortar(t, tr('una tabla'));
      for (const c of t.campos) {
        recortar(c, t.nombre);
        const lugar = `${t.nombre}.${c.nombre}`;
        if ((c.porDefecto?.length ?? 0) > MAXIMO.expresion) {
          this.avisar(
            tr('{lugar}: su valor por defecto es muy largo, y no se importa.', { lugar }),
          );
          c.porDefecto = null;
        }
        if (c.parametros.length > MAXIMO.parametros) {
          this.avisar(
            tr('{lugar}: no se importa ({parametros}…).', {
              lugar,
              parametros: c.parametros.slice(0, 20),
            }),
          );
          c.parametros = '';
        }
        const caben = c.valores.filter((v) => v.length <= MAXIMO.valor).slice(0, MAXIMO.valores);
        if (caben.length < c.valores.length) {
          this.avisar(tr('{lugar}: algunos de sus valores no caben, y no se importan.', { lugar }));
          c.valores = caben;
        }
      }
      for (const x of [...t.indices, ...t.restricciones]) recortar(x, t.nombre);
      const cortas = t.restricciones.filter((x) => x.expresion.length <= MAXIMO.expresion);
      if (cortas.length < t.restricciones.length) {
        this.avisar(
          tr('{nombre}: una condición es muy larga, y no se importa.', { nombre: t.nombre }),
        );
      }
      if (cortas.length > MAXIMO.restricciones) {
        this.avisar(
          tr('{nombre}: solo se importan {restricciones} condiciones.', {
            nombre: t.nombre,
            restricciones: MAXIMO.restricciones,
          }),
        );
      }
      t.restricciones = cortas.slice(0, MAXIMO.restricciones);
      if (t.indices.length > MAXIMO.indices) {
        this.avisar(
          tr('{nombre}: solo se importan {indices} índices.', {
            nombre: t.nombre,
            indices: MAXIMO.indices,
          }),
        );
        t.indices = t.indices.slice(0, MAXIMO.indices);
      }
    }
  }

  /**
   * Un tipo que usa un solo campo, y que se llama como los que pone Esquemia, es la lista de valores
   * de ese campo: no hace falta verlo aparte.
   */
  private guardarTipos() {
    const nuevos = this.dialecto.tipos?.() ?? [];
    if (!nuevos.length) return;
    const destinos = new Map(
      this.c.relaciones.flatMap((r) => r.pares.map((p) => [p.origen, p.destino] as const)),
    );
    const usan = new Map<string, { t: Tabla; c: Campo }[]>();
    const enGrupos = new Set(nuevos.flatMap((x) => x.campos.map((p) => p.propio)));
    for (const t of this.c.tablas) {
      for (const c of t.campos) {
        const propio = c.postgres?.propio;
        if (propio !== undefined) usan.set(propio, [...(usan.get(propio) ?? []), { t, c }]);
      }
    }
    const quedan = nuevos.filter((x) => {
      const suyos = usan.get(x.id) ?? [];
      const ids = new Set(suyos.map(({ c }) => c.id));
      const [sola, ...mas] = suyos.filter(
        ({ c }) => !ids.has(destinos.get(c.id) ?? '') && !esHeredado(c),
      );
      const deUno =
        x.clase === 'lista' &&
        !x.comentario &&
        !enGrupos.has(x.id) &&
        sola &&
        !mas.length &&
        x.nombre.replace(/_\d+$/, '') ===
          nombreGeneradoPostgres(`${sola.t.nombre}_${sola.c.nombre}`, []).replace(/_\d+$/, '');
      if (!deUno) return true;
      for (const { c } of suyos) {
        const { propio: _, ...resto } = campoPostgres(c);
        c.valores = x.valores;
        if (resto.lista || resto.actualizar || resto.heredado !== undefined) c.postgres = resto;
        else delete c.postgres;
      }
      return false;
    });
    if (quedan.length) this.c.tipos = [...(this.c.tipos ?? []), ...quedan];
  }

  private elegirIntercalacion() {
    if (this.c.motor && this.c.motor !== 'mariadb') return;
    const veces = (x: string) => this.deTablas.get(x) ?? 0;
    const conocida = intercalacionesDe(this.c.motor)
      .filter(veces)
      .sort((a, b) => veces(b) - veces(a))[0];
    if (this.vacio && conocida) {
      this.c.base = { ...opcionesBase(this.c), intercalacion: conocida };
    }
    const { intercalacion } = opcionesBase(this.c);
    const otras = [...this.intercalaciones].filter((x) => x !== intercalacion);
    if (otras.length) {
      this.avisar(
        tr(
          'El script usa {otras}. En el diagrama todo queda con {intercalacion}, que puedes cambiar en Script, Opciones de la base.',
          { otras: otras.join(', '), intercalacion },
        ),
      );
    }
  }

  private terminar(): Importacion {
    const antes = this.c.relaciones.length;
    this.relacionar();
    this.guardarTipos();
    this.ordenarIndices();
    this.ajustar();
    this.elegirIntercalacion();
    for (const [mensaje, tablas] of this.grupos) {
      const nombres = tablas.slice(0, 3).map((t) => t.nombre);
      const mas = tablas.length - nombres.length;
      this.avisar(`${nombres.join(', ')}${mas ? tr(' y {mas} más', { mas }) : ''}: ${mensaje}.`);
    }
    const [esquema, ...mas] = this.esquemas;
    const enPostgres = this.c.motor === 'postgresql';
    if (enPostgres && esquema && !mas.length && this.vacio) {
      this.c.base = { ...opcionesBase(this.c), crear: true, nombre: esquema };
    } else if (mas.length || (esquema && !enPostgres)) {
      this.avisar(
        tr('Las tablas de todos los esquemas quedan juntas: {valor}.', {
          valor: [...this.esquemas].join(', '),
        }),
      );
    }
    if (this.rutinas.size) {
      const cuantas = [...this.rutinas].map(([tipo, nombres]) => {
        const [una, varias] = RUTINAS[tipo] as [Frase, Frase];
        return `${nombres.size} ${tr(nombres.size === 1 ? una : varias)}`;
      });
      this.avisar(
        tr('Lo que el diagrama no guarda, no se importa: {cuantas}.', {
          cuantas: cuantas.join(', '),
        }),
      );
    }
    const objetos = this.objetos.terminar();
    if (objetos.length) this.c.objetos = [...(this.c.objetos ?? []), ...objetos];
    if (this.objetos.sinTexto.size) this.avisar(sinTexto(this.objetos.sinTexto));

    const contenido = normalizar(this.c);
    const tipoSql = (c: Campo) =>
      `${c.tipo}${c.parametros && `(${c.parametros})`}${c.sinSigno ? ' UNSIGNED' : ''}${campoPostgres(c).lista ? '[]' : ''}`;
    contenido.tablas.forEach((t, i) => {
      t.campos.forEach((c, j) => {
        const leido = this.c.tablas[i]?.campos[j];
        if (!leido || mismoTipo(leido, c)) return;
        this.avisar(
          tr('{nombre}.{cNombre} pasa de {tipoSql} a {tipoSql2}, como el campo al que apunta.', {
            nombre: t.nombre,
            cNombre: c.nombre,
            tipoSql: tipoSql(leido),
            tipoSql2: tipoSql(c),
          }),
        );
      });
    });
    const puentes = tablasPuente(contenido);
    const final: ContenidoDiagrama = {
      ...contenido,
      tablas: contenido.tablas.map((t) =>
        this.nuevas.has(t.id) && puentes.has(t.id) ? { ...t, color: 'gris' } : t,
      ),
    };
    if (!contenidoDiagrama.safeParse(final).success) {
      const mensaje = tr(
        'El script pasa de lo que admite un diagrama: 1000 tablas, 1000 campos por tabla y 5000 relaciones.',
      );
      return {
        contenido: this.base,
        nuevas: [],
        cambiadas: 0,
        relaciones: 0,
        tipos: [],
        objetos: [],
        avisos: [{ mensaje }],
        reales: sinReales(),
      };
    }
    const antesDe = new Map(this.base.tablas.map((t) => [t.id, JSON.stringify(t)]));
    return {
      contenido: final,
      nuevas: [...this.nuevas],
      cambiadas: final.tablas.filter(
        (t) => antesDe.has(t.id) && antesDe.get(t.id) !== JSON.stringify(t),
      ).length,
      relaciones: final.relaciones.length - antes,
      tipos: (final.tipos ?? [])
        .filter((t) => !this.base.tipos?.some((x) => x.id === t.id))
        .map((t) => t.id),
      objetos: objetos.map((o) => o.id),
      avisos: this.conLineas(),
      reales: this.reales,
    };
  }

  /** Los avisos con su línea, contando los saltos una sola vez. Los repetidos se dicen una vez. */
  private conLineas(): AvisoImportacion[] {
    const vistos = new Set<string>();
    const unicos = this.avisos.filter(({ mensaje }) => !vistos.has(mensaje) && vistos.add(mensaje));
    const enOrden = unicos
      .flatMap(({ posicion }) => (posicion === undefined ? [] : [posicion]))
      .sort((a, b) => a - b);
    const lineas = new Map<number, number>();
    let linea = 1;
    let salto = this.script.indexOf('\n');
    for (const posicion of enOrden) {
      for (; salto >= 0 && salto < posicion; salto = this.script.indexOf('\n', salto + 1)) linea++;
      lineas.set(posicion, linea);
    }
    return unicos.map(({ mensaje, posicion }) => {
      const suya = posicion === undefined ? undefined : lineas.get(posicion);
      return suya === undefined ? { mensaje } : { mensaje, linea: suya };
    });
  }
}

/** Agrega a un diagrama las tablas de un script. Las que ya estaban se quedan como están. */
export function importarSql(motor: Motor, script: string, base: ContenidoDiagrama): Importacion {
  const dialecto = DIALECTOS[motor];
  if (!dialecto) throw new Error(tr('No se puede importar un script de {motor}', { motor }));
  return new Importador(motor as MotorSql, script, dialecto(base), base).importar();
}
