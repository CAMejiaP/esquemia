import type { ContenidoDiagrama, Objeto } from '../diagrama.ts';
import { tipoDeParametro } from '../esqueletos.ts';
import { tr } from '../idioma.ts';
import type { Pieza } from '../importar/lexico.ts';
import type { Motor } from '../motor.ts';
import { tipoSql } from '../mysql.ts';
import { cambiarObjeto } from '../objetos.ts';
import { tipoOracle } from '../oracle.ts';
import { nombrePostgres, nombresEnum, tipoPostgresSql } from '../postgres.ts';
import type { Problema } from '../problema.ts';
import { enCodigo } from '../revision-objetos.ts';
import { tipoSqlserver } from '../sqlserver.ts';
import type { MotorSql } from '../tipos.ts';
import { type Escena, escenasDe, type Sentencia, sentenciasDe } from './consulta.ts';
import { agregarParametro, leerFirma } from './firma.ts';
import { nombreEscrito, PALABRAS, parecido, RESERVADAS, VALORES } from './palabras.ts';
import { esNombre, lineaEn, palabra, piezasDeCodigo, signo } from './piezas.ts';

/** Lo que casi seguro va a fallar al ejecutarse, dicho mientras se escribe. */

export interface Pista {
  desde: number;
  hasta: number;
  linea: number;
  /** Qué pasa. */
  mensaje: string;
  /** Cómo se arregla. */
  ayuda: string;
  arreglo?: Problema['arreglo'];
}

/** Después o antes de estas, lo que sigue es un valor. */
const COMPARA = /^[=<>]$/;
/** Las más comunes que RESERVADAS no trae. */
const OTRAS = new Set(
  'end any some prior escape date time timestamp interval row array begin strict n binary uuid json'.split(
    ' ',
  ),
);

const conocida = (motor: MotorSql, x: string) =>
  RESERVADAS.has(x) || VALORES.has(x) || OTRAS.has(x) || PALABRAS[motor].includes(x);

const clave = (x: string) => x.toLowerCase();

/** Todo lo que se puede nombrar solo en una escena. Nulo si de algo no se sabe qué campos tiene. */
function nombresDe(e: Escena): Map<string, string> | null {
  const nombres = new Map<string, string>();
  for (const f of e.fuentes) {
    if (!f.columnas) return null;
    nombres.set(clave(f.alias), '');
    for (const x of f.columnas) nombres.set(clave(x.nombre), x.tipo);
  }
  for (const f of e.filas) nombres.set(clave(f.alias), '');
  for (const x of [...e.parametros, ...e.variables]) nombres.set(clave(x.nombre), x.tipo);
  for (const x of e.nombradas) nombres.set(clave(x), '');
  // Los nombres que recibe algo en la misma consulta: `SUM(x) AS total … HAVING total > 1`.
  if (e.s) {
    // Un cursor recibe los suyos: `CURSOR (quien bigint) FOR SELECT …`.
    let deCursor = false;
    for (let i = e.s.desde; i < e.s.hasta; i++) {
      const w = palabra(e.piezas[i]);
      if (w === 'CURSOR') deCursor = true;
      else if (/^(FOR|IS|SELECT)$/.test(w)) deCursor = false;
      else if (deCursor && w) nombres.set(clave(e.piezas[i]?.valor ?? ''), '');
    }
    for (let i = e.s.desde; i < e.s.hasta; i++) {
      if (palabra(e.piezas[i]) === 'AS') nombres.set(clave(e.piezas[i + 1]?.valor ?? ''), '');
    }
  }
  return nombres;
}

/** Un nombre que no es de nadie: ni un campo, ni un parámetro, ni una variable. */
function sinDeclarar(
  motor: MotorSql,
  c: ContenidoDiagrama,
  o: Objeto,
  piezas: readonly Pieza[],
  sentencias: readonly Sentencia[],
): Pista[] {
  const escenaDe = escenasDe(motor, c, o);
  const pistas: Pista[] = [];
  const vistos = new Set<string>();
  for (const s of sentencias) {
    if (s.primera === 'CREATE' && o.clase !== 'vista') continue;
    // Lo que va a la derecha es del motor: `GET DIAGNOSTICS n = ROW_COUNT`.
    if (s.primera === 'GET') continue;
    const deOtro = /^EXEC(UTE)?$/.test(s.primera);
    for (let i = s.desde; i <= s.hasta; i++) {
      const p = piezas[i] as Pieza;
      if (p.clase !== 'palabra' || /^[\d$]/.test(p.valor)) continue;
      const nombre = o.sql.slice(p.desde, p.hasta);
      const [antes, sigue] = [piezas[i - 1], piezas[i + 1]];
      if (vistos.has(clave(nombre)) || conocida(motor, clave(nombre))) continue;
      if (
        signo(antes, '.') ||
        signo(sigue, '.') ||
        (signo(sigue, '(') && !nombre.startsWith('@')) ||
        sigue?.clase === 'texto'
      )
        continue;
      if (signo(antes, ':') || signo(antes, '%') || signo(antes, '@') || palabra(antes) === 'AS')
        continue;
      const nombra = signo(sigue, '=') && (deOtro || signo(piezas[i + 2], '>'));
      if (nombra) continue;
      const deVariable = motor === 'sqlserver' && /^@[^@]/.test(nombre);
      if (nombre.startsWith('@') && !deVariable) continue;
      if (!deVariable) {
        const izquierda = COMPARA.test(sigue?.valor ?? '') && sigue?.clase === 'signo';
        const derecha = COMPARA.test(antes?.valor ?? '') && antes?.clase === 'signo';
        const asigna =
          signo(sigue, ':') &&
          signo(piezas[i + 2], '=') &&
          // `total numeric := 0` declara `total`, y `numeric` es su tipo.
          (i === s.desde || /^(SET|THEN|ELSE|BEGIN|LOOP)$/.test(palabra(antes)));
        const suelto = signo(sigue, '!') || asigna;
        if (!izquierda && !derecha && !suelto) continue;
        // Una etiqueta: `<<afuera>>`.
        if (signo(antes, '<') && signo(piezas[i - 2], '<')) continue;
        // `RAISE … USING ERRCODE = '…'`.
        if (izquierda && s.primera === 'RAISE') continue;
        // `SET autocommit = 0` y `SELECT nombre = valor` de SQL Server.
        if (izquierda && s.primera === 'SET') continue;
        if (
          izquierda &&
          motor === 'sqlserver' &&
          s.primera === 'SELECT' &&
          !tieneAntes(piezas, s, i)
        )
          continue;
      }
      const e = escenaDe(p.desde);
      if (!e.s || e.patron) continue;
      // En `INSERT ALL WHEN total > 1 …` se usan los nombres que da su SELECT, que va después.
      const siguen = piezas.slice(i, s.hasta).some((y) => palabra(y) === 'SELECT');
      if (s.primera === 'INSERT' && /^(ALL|FIRST)$/.test(palabra(piezas[s.desde + 1])) && siguen) {
        continue;
      }
      const nombres = nombresDe(e);
      if (!nombres && !deVariable) continue;
      if (deVariable) {
        const suyas = [...e.parametros, ...e.variables].map((x) => clave(x.nombre));
        if (suyas.includes(clave(nombre))) continue;
      } else if (nombres?.has(clave(nombre))) continue;
      vistos.add(clave(nombre));
      const posibles = deVariable
        ? [...e.parametros, ...e.variables].map((x) => x.nombre)
        : [
            ...e.fuentes.flatMap((f) => f.columnas?.map((x) => x.nombre) ?? []),
            ...[...e.parametros, ...e.variables].map((x) => x.nombre),
          ];
      const otro = parecido(nombre, posibles);
      const junto = clave(comparado(piezas, i));
      const tipo = tipoComo(motor, c, e, junto) || nombres?.get(junto) || tipoDeParametro(motor);
      const conFirma = leerFirma(motor, o.sql, o.clase);
      const lugar = { desde: p.desde, hasta: p.hasta };
      const enOtra = c.tablas.find((t) => t.campos.some((x) => clave(x.nombre) === clave(nombre)));
      pistas.push({
        ...lugar,
        linea: lineaEn(o.sql, p.desde),
        mensaje: tr('{nombre} no está declarado', { nombre }),
        ayuda: otro
          ? tr('No es un campo de esta consulta, ni un parámetro, ni una variable. ¿Era {otro}?', {
              otro,
            })
          : enOtra && !deVariable
            ? tr('Es un campo de {tabla}, y esta consulta no la usa.', { tabla: enOtra.nombre })
            : conFirma
              ? tr(
                  'No es un campo de esta consulta, ni un parámetro, ni una variable. Si es un dato que se recibe, agrégalo como parámetro.',
                )
              : tr('No es un campo de esta consulta, ni un parámetro, ni una variable.'),
        ...(otro
          ? {
              arreglo: {
                etiqueta: tr('Cambiar por {nombre}', { nombre: otro }),
                aplicar: enCodigo(o, lugar, deVariable ? otro : nombreEscrito(motor, otro, false)),
              },
            }
          : conFirma && !(enOtra && !deVariable)
            ? {
                arreglo: {
                  etiqueta: tr('Agregarlo como parámetro'),
                  aplicar: (x: ContenidoDiagrama) =>
                    cambiarObjeto(x, o.id, (y) => ({
                      ...y,
                      sql: agregarParametro(motor, y.sql, y.clase, { nombre, tipo }),
                    })),
                },
              }
            : {}),
      });
    }
  }
  return pistas;
}

/** `p.total` donde ninguna tabla de la consulta se llama `p`. */
function sinTabla(
  motor: MotorSql,
  c: ContenidoDiagrama,
  o: Objeto,
  piezas: readonly Pieza[],
  sentencias: readonly Sentencia[],
): Pista[] {
  const escenaDe = escenasDe(motor, c, o);
  const pistas: Pista[] = [];
  const vistos = new Set<string>();
  const dibujados = [...c.tablas, ...(c.objetos ?? [])].map((x) => clave(x.nombre));
  for (const s of sentencias) {
    if (s.primera === 'CREATE' && o.clase !== 'vista') continue;
    for (let i = s.desde; i + 2 <= s.hasta; i++) {
      const p = piezas[i] as Pieza;
      const [antes, campo, tras] = [piezas[i - 1], piezas[i + 2], piezas[i + 3]];
      if (!esNombre(p) || !signo(piezas[i + 1], '.') || !esNombre(campo)) continue;
      if (/^[.:%@]$/.test(antes?.valor ?? '') && antes?.clase === 'signo') continue;
      // `esquema.tabla`, `paquete.funcion()` y `secuencia.NEXTVAL`.
      if (/^(FROM|JOIN|INTO|UPDATE|TABLE|ONLY|USING|CALL|EXEC|EXECUTE)$/.test(palabra(antes)))
        continue;
      if (signo(tras, '(') || signo(tras, '.') || signo(tras, '%')) continue;
      if (/^(NEXTVAL|CURRVAL)$/.test(palabra(campo)) || dibujados.includes(clave(campo.valor))) {
        continue;
      }
      if (vistos.has(clave(p.valor)) || /^(excluded|inserted|deleted|new|old)$/i.test(p.valor)) {
        continue;
      }
      const e = escenaDe(p.desde);
      if (!e.s || e.patron || !e.fuentes.length) continue;
      const hay = [
        ...e.fuentes.flatMap((f) => [f.alias, f.nombre]),
        ...e.filas.map((f) => f.alias),
        ...[...e.parametros, ...e.variables].map((x) => x.nombre),
        ...e.nombradas,
      ].map(clave);
      if (hay.includes(clave(p.valor))) continue;
      vistos.add(clave(p.valor));
      const lugar = { desde: p.desde, hasta: p.hasta };
      const conCampo = e.fuentes.filter((f) =>
        f.columnas?.some((x) => clave(x.nombre) === clave(campo.valor)),
      );
      const otro =
        parecido(
          p.valor,
          e.fuentes.map((f) => f.alias),
        ) ?? (conCampo.length === 1 ? conCampo[0]?.alias : undefined);
      pistas.push({
        ...lugar,
        linea: lineaEn(o.sql, p.desde),
        mensaje: tr('Esta consulta no usa ninguna tabla que se llame {nombre}', {
          nombre: p.valor,
        }),
        ayuda: tr('Las que usa son: {tablas}.', {
          tablas: e.fuentes.map((f) => f.alias).join(', '),
        }),
        ...(otro && {
          arreglo: {
            etiqueta: tr('Cambiar por {nombre}', { nombre: otro }),
            aplicar: enCodigo(o, lugar, nombreEscrito(motor, otro)),
          },
        }),
      });
    }
  }
  return pistas;
}

/** El tipo con el que un parámetro recibe lo que guarda un campo de la consulta. */
function tipoComo(motor: MotorSql, c: ContenidoDiagrama, e: Escena, nombre: string): string {
  const campo = e.fuentes
    .flatMap((f) => c.tablas.find((t) => t.id === f.tabla)?.campos ?? [])
    .find((x) => clave(x.nombre) === nombre);
  if (!campo) return '';
  if (motor === 'postgresql') {
    const tipos = [...nombresEnum(c).porCampo].map(([id, x]) => [id, nombrePostgres(x)] as const);
    return tipoPostgresSql(campo, new Map(tipos));
  }
  // PL/SQL no admite el tamaño en un parámetro: `VARCHAR2`, y no `VARCHAR2(50)`.
  if (motor === 'oracle') return tipoOracle(campo).replace(/\s*\([^)]*\)/g, '');
  if (motor === 'sqlserver') return tipoSqlserver(campo);
  return motor === 'sqlite' ? '' : tipoSql(campo);
}

/** Con qué se compara la pieza `i`: el nombre al otro lado del signo. */
function comparado(piezas: readonly Pieza[], i: number): string {
  const esSigno = (p: Pieza | undefined) => p?.clase === 'signo' && /^[=<>!:]$/.test(p.valor);
  const paso = esSigno(piezas[i - 1]) ? -1 : 1;
  let n = i + paso;
  while (esSigno(piezas[n])) n += paso;
  while (paso > 0 && signo(piezas[n + 1], '.')) n += 2;
  return piezas[n]?.valor ?? '';
}

/** Si antes de la pieza `i` ya terminó la lista del SELECT. */
function tieneAntes(piezas: readonly Pieza[], s: Sentencia, i: number): boolean {
  for (let j = i; j > s.desde; j--) if (palabra(piezas[j]) === 'FROM') return true;
  return false;
}

/** Un SELECT que no guarda lo que da: PL/pgSQL y PL/SQL no lo admiten. */
function sinDestino(
  motor: MotorSql,
  o: Objeto,
  piezas: readonly Pieza[],
  sentencias: readonly Sentencia[],
): Pista[] {
  const deBloque =
    motor === 'oracle' ||
    (motor === 'postgresql' &&
      piezas.some(
        (p, i) => palabra(p) === 'LANGUAGE' && /^plpgsql$/i.test(piezas[i + 1]?.valor ?? ''),
      ));
  if (!deBloque || o.clase === 'vista') return [];
  const deFilas =
    o.clase === 'funcion' &&
    /^(SETOF|TABLE)\b/i.test(leerFirma(motor, o.sql, 'funcion')?.devuelve?.texto ?? '');
  return sentencias.flatMap((s, n) => {
    const p = piezas[s.desde] as Pieza;
    if (s.primera !== 'SELECT' || s.hasta === s.desde || sentencias[n - 1]?.primera === 'CURSOR')
      return [];
    if (
      s.grupos.some((g) => g.padre === null && g.piezas.some((i) => palabra(piezas[i]) === 'INTO'))
    )
      return [];
    const nuevo = deFilas ? 'RETURN QUERY SELECT' : 'PERFORM';
    return [
      {
        desde: p.desde,
        hasta: p.hasta,
        linea: lineaEn(o.sql, p.desde),
        mensaje: tr('Este SELECT no guarda lo que da'),
        ayuda:
          motor === 'oracle'
            ? tr('Guarda lo que da en una variable: SELECT campo INTO variable FROM tabla.')
            : deFilas
              ? tr('Para que la función devuelva esas filas, va RETURN QUERY antes.')
              : o.clase === 'procedimiento'
                ? tr(
                    'Un procedimiento no devuelve filas: para eso crea una función con RETURNS TABLE. Para un solo valor usa INTO. PERFORM la ejecuta y descarta lo que da.',
                  )
                : tr(
                    'Para un solo valor usa INTO, y para devolver filas, RETURNS TABLE con RETURN QUERY. PERFORM la ejecuta y descarta lo que da.',
                  ),
        ...(motor === 'postgresql' && {
          arreglo: {
            etiqueta: deFilas
              ? tr('Cambiar por {nombre}', { nombre: 'RETURN QUERY' })
              : tr('Cambiar por PERFORM y descartar las filas'),
            aplicar: enCodigo(o, p, nuevo),
          },
        }),
      },
    ];
  });
}

/** `SELECT … INTO x` y `FETCH … INTO x` con una `x` que nadie declaró. */
function destinoSinDeclarar(
  motor: MotorSql,
  c: ContenidoDiagrama,
  o: Objeto,
  piezas: readonly Pieza[],
  sentencias: readonly Sentencia[],
): Pista[] {
  if (motor === 'sqlserver' || motor === 'sqlite' || o.clase === 'vista') return [];
  const enCuerpo = motor !== 'postgresql' || piezas.some((p) => palabra(p) === 'PLPGSQL');
  if (!enCuerpo) return [];
  const escenaDe = escenasDe(motor, c, o);
  return sentencias.flatMap((s) => {
    if (!/^(SELECT|FETCH)$/.test(s.primera)) return [];
    const suyas = s.grupos[0]?.piezas ?? [];
    const n = suyas.findIndex((i) => palabra(piezas[i]) === 'INTO');
    if (n < 0) return [];
    const pistas: Pista[] = [];
    for (let k = n + 1; k < suyas.length; k++) {
      const p = piezas[suyas[k] as number] as Pieza;
      const w = palabra(p);
      if (/^(STRICT)$/.test(w) || signo(p, ',')) continue;
      if (
        p.clase === 'signo' ||
        p.clase === 'texto' ||
        conocida(motor, clave(p.valor)) ||
        p.valor.startsWith('@')
      )
        break;
      const previa = piezas[(suyas[k] as number) - 1];
      if (!signo(previa, ',') && !/^(INTO|STRICT)$/.test(palabra(previa))) break;
      const e = escenaDe(p.desde);
      const suyos = [...e.parametros, ...e.variables].map((x) => x.nombre);
      const deFila = e.filas.some((f) => clave(f.alias) === clave(p.valor));
      if (deFila || suyos.some((x) => clave(x) === clave(p.valor))) continue;
      const nombre = o.sql.slice(p.desde, p.hasta);
      const otro = parecido(nombre, suyos);
      pistas.push({
        desde: p.desde,
        hasta: p.hasta,
        linea: lineaEn(o.sql, p.desde),
        mensaje: tr('{nombre} no es una variable declarada', { nombre }),
        ayuda: otro
          ? tr('La más parecida es {otro}.', { otro })
          : tr('Declárala antes de usarla: DECLARE {nombre} y su tipo.', { nombre }),
        ...(otro && {
          arreglo: {
            etiqueta: tr('Cambiar por {nombre}', { nombre: otro }),
            aplicar: enCodigo(o, p, nombreEscrito(motor, otro, false)),
          },
        }),
      });
    }
    return pistas;
  });
}

/** Una función que nunca dice qué devuelve. */
function sinReturn(motor: MotorSql, o: Objeto, piezas: readonly Pieza[]): Pista[] {
  if (o.clase !== 'funcion') return [];
  const firma = leerFirma(motor, o.sql, 'funcion');
  if (!firma?.devuelve?.texto || /^(void|trigger|event_trigger)$/i.test(firma.devuelve.texto))
    return [];
  if (
    /^(SETOF|TABLE|@)/i.test(firma.devuelve.texto) ||
    firma.parametros.some((p) => p.modo !== 'entra')
  )
    return [];
  const { hasta } = firma.devuelve;
  const cuerpo = piezas.filter((p) => p.desde >= hasta);
  const inicio = cuerpo.find((p) => palabra(p) === 'BEGIN');
  if (!inicio || cuerpo.some((p) => /^(RETURN|SIGNAL|EXTERNAL)$/.test(palabra(p)))) return [];
  return [
    {
      desde: inicio.desde,
      hasta: inicio.hasta,
      linea: lineaEn(o.sql, inicio.desde),
      mensaje: tr('La función nunca devuelve nada'),
      ayuda: tr('Agrega un RETURN con su valor antes del END.'),
    },
  ];
}

/** Lo que hay que corregir en el código de un objeto, además de lo que ya dice la revisión. */
export function pistasDe(motor: Motor, c: ContenidoDiagrama, o: Objeto): Pista[] {
  if (motor === 'mongodb' || o.armado || !o.sql.trim()) return [];
  const piezas = piezasDeCodigo(motor, o.sql);
  const sentencias = sentenciasDe(motor, o.sql, piezas);
  const pistas = [
    ...sinDeclarar(motor, c, o, piezas, sentencias),
    ...sinTabla(motor, c, o, piezas, sentencias),
    ...destinoSinDeclarar(motor, c, o, piezas, sentencias),
    ...sinDestino(motor, o, piezas, sentencias),
    ...sinReturn(motor, o, piezas),
  ];
  return pistas.sort((a, b) => a.desde - b.desde);
}
