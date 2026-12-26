import { tr } from '../idioma.ts';
import { tiposDe } from '../tipos.ts';
import type { Sentencia } from './consulta.ts';
import type { FalloExplicado } from './fallos.ts';
import { leerFirma } from './firma.ts';
import {
  antesDe,
  cambiar,
  conThen,
  deMysql,
  deRutina,
  dicho,
  enVezDe,
  es,
  type Lugar,
  poner,
  quitar,
  type Regla,
  sentenciaDe,
  trasDe,
  vistas,
  w,
} from './lugar.ts';
import { RESERVADAS } from './palabras.ts';
import { DOLARES, esNombre, palabra, signo } from './piezas.ts';

/** Lo que tiene que ir después de algo. */
const ESPERA =
  /^(WHERE|AND|OR|ON|HAVING|BY|FROM|JOIN|BETWEEN|LIKE|IN|NOT|SET|VALUES|INTO|WHEN|SELECT|UPDATE|THEN|ELSE)$/;
/** Con lo que empieza una sentencia: después de un AS, es el cuerpo. */
const VERBO = /^(INSERT|UPDATE|DELETE|MERGE|SET|IF|WHILE|EXEC|EXECUTE|RETURN|TRUNCATE)$/;
/** Las partes de una consulta, en su orden. */
const PARTES = ['SELECT', 'FROM', 'WHERE', 'GROUP', 'HAVING', 'ORDER', 'LIMIT'];

/** Una palabra que falta dentro de la sentencia. */
export const falta: Regla = (x) => {
  const { motor, piezas, o } = x;
  const suyas = vistas(x);
  const [n0, n1] = [suyas[0] ?? 0, suyas.at(-1) ?? -1];
  const sentencias = x.sentencias.filter((s) => s.desde <= n1 && s.hasta >= n0);
  for (const s of sentencias) {
    const i = s.desde;
    if (s.primera === 'DELETE' && es(x, i + 1, '*')) {
      return dicho(
        x,
        i,
        tr('DELETE no lleva *'),
        tr('Siempre borra filas completas: DELETE FROM tabla WHERE …'),
        quitar(enVezDe(x, i + 1, '')),
      );
    }
    const primer = s.grupos[0]?.piezas ?? [];
    if (s.primera === 'UPDATE' && !primer.some((n) => w(x, n) === 'SET')) {
      const igual = primer.find((n) => es(x, n, '='));
      return dicho(
        x,
        i,
        tr('Falta SET'),
        tr('Va entre la tabla y los campos: UPDATE tabla SET campo = valor.'),
        igual ? poner(antesDe(x, igual - 1, 'SET ')) : undefined,
      );
    }
    if (s.primera === 'INSERT') {
      const into = primer.findIndex((n) => w(x, n) === 'INTO');
      if (into < 0 && motor !== 'sqlserver' && !deMysql(motor)) {
        return dicho(
          x,
          i,
          tr('Falta INTO'),
          tr('Se escribe INSERT INTO y la tabla.'),
          poner(trasDe(x, i, ' INTO')),
        );
      }
      const valor = primer.find((n) => w(x, n) === 'VALUE' && !/^(SYSTEM|USER)$/.test(w(x, n - 1)));
      if (valor && !deMysql(motor)) {
        return dicho(
          x,
          valor,
          tr('{palabra} no es una palabra del motor', { palabra: 'VALUE' }),
          tr('¿Era {otro}?', { otro: 'VALUES' }),
          cambiar('VALUES', enVezDe(x, valor, 'VALUES')),
        );
      }
      const abren = primer.filter((n) => es(x, n, '('));
      if (
        !primer.some((n) => /^(VALUES?|SELECT|DEFAULT|EXEC|EXECUTE|SET|WITH|TABLE)$/.test(w(x, n)))
      ) {
        const lista = abren[1] ?? (abren.length ? undefined : undefined);
        return dicho(
          x,
          i,
          tr('Falta VALUES'),
          tr('Va antes de los valores: INSERT INTO tabla (campos) VALUES (valores).'),
          lista === undefined ? undefined : poner(antesDe(x, lista, 'VALUES ')),
        );
      }
    }
    const deGrupo = s.grupos.map((g) => enGrupo(x, s, g.piezas)).find(Boolean);
    if (deGrupo) return deGrupo;
  }
  // Una palabra reservada como nombre: `AS order`.
  for (const n of suyas) {
    const v = w(x, n);
    const nombra = w(x, n - 1) === 'AS' && !/^(SELECT|WITH|BEGIN|DECLARE)$/.test(v);
    if (!nombra || !v || VERBO.test(v) || !RESERVADAS.has(v.toLowerCase())) continue;
    // `CAST(x AS decimal)`
    if (tiposDe(motor).some((t) => t.nombre.toUpperCase().startsWith(v))) continue;
    const s = sentenciaDe(x, n);
    if (s?.primera === 'CREATE' && deRutina(x)) continue;
    const suyo = o.sql.slice(piezas[n]?.desde, piezas[n]?.hasta);
    const entre = deMysql(motor)
      ? `\`${suyo}\``
      : motor === 'sqlserver'
        ? `[${suyo}]`
        : `"${suyo}"`;
    return dicho(
      x,
      n,
      tr('{palabra} es una palabra reservada', { palabra: suyo }),
      tr('Usa otro nombre, o escríbela entre comillas: {ejemplo}.', { ejemplo: entre }),
      cambiar(entre, enVezDe(x, n, entre)),
    );
  }
  return coma(x, suyas) ?? varias(x);
};

/** Lo que falta a un mismo nivel de paréntesis. */
function enGrupo(x: Lugar, s: Sentencia, suyas: readonly number[]): FalloExplicado | undefined {
  const { motor, piezas } = x;
  let parte = -1;
  let casos: number[] = [];
  for (const [k, i] of suyas.entries()) {
    const v = w(x, i);
    const sigue = suyas[k + 1];
    // `CASE x WHEN 1 THEN …; END CASE;` es una sentencia, y el END queda en otra.
    const deSentencia = es(x, i - 1, ';') || w(x, i - 1) === 'END' || w(x, i - 1) === 'BEGIN';
    if (v === 'CASE' && i !== s.desde && !deSentencia) casos.push(i);
    if (v === 'END' && i !== s.desde) casos = casos.slice(0, -1);
    if (/^(UNION|EXCEPT|INTERSECT|MINUS)$/.test(v)) parte = -1;
    const cual = PARTES.indexOf(v);
    // `EXTRACT(year FROM x)`, `OVER (ORDER BY x)` y `GROUP` de otros lados no son partes.
    if (cual >= 0 && suyas.some((n) => w(x, n) === 'SELECT')) {
      const deCaso = casos.length > 0;
      const deDml = !/^(SELECT|CREATE|WITH|RETURN|PERFORM)$/.test(s.primera);
      const con = w(x, i - 1);
      if (con === 'AS' && cual > 0) continue;
      if (!deCaso && !deDml && !/^(WITHIN|DISTINCT)$/.test(con)) {
        if (cual < parte && cual > 0) {
          return dicho(
            x,
            i,
            tr('{palabra} va antes de {otra}', { palabra: v, otra: PARTES[parte] ?? '' }),
            tr('El orden es SELECT, FROM, WHERE, GROUP BY, HAVING y ORDER BY.'),
          );
        }
        parte = Math.max(parte, cual);
      }
    }
    const siguiente = piezas[i + 1];
    // `SET NOCOUNT ON;`, `FOR UPDATE;` y `BEFORE UPDATE OR INSERT` ya están completas.
    const completa =
      (v === 'ON' && s.primera === 'SET') ||
      (v === 'UPDATE' && (w(x, i - 1) === 'FOR' || s.primera === 'CREATE'));
    if (completa) continue;
    const acaba =
      !siguiente ||
      signo(siguiente, ';') ||
      signo(siguiente, ')') ||
      signo(siguiente, DOLARES) ||
      /^(WHERE|GROUP|ORDER|HAVING|FROM|LIMIT|END|UNION|AND|OR|THEN)$/.test(palabra(siguiente));
    const comparaba = piezas[i]?.clase === 'signo' && /^[=<>+/-]$/.test(piezas[i]?.valor ?? '');
    const espera = ESPERA.test(v) && !(v === 'THEN' || v === 'ELSE' ? !casos.length : false);
    const vacio = v === 'IN' || v === 'VALUES' ? false : acaba;
    if ((espera || comparaba) && vacio && !(v === 'SELECT' && !acaba)) {
      return dicho(
        x,
        i,
        tr('Falta algo después de {palabra}', { palabra: v || (piezas[i]?.valor ?? '') }),
        tr('Escribe la condición o el valor que va ahí, o quita {palabra}.', {
          palabra: v || (piezas[i]?.valor ?? ''),
        }),
      );
    }
    if (v === 'IN' && es(x, i + 1, '(') && es(x, i + 2, ')')) {
      return dicho(
        x,
        i,
        tr('La lista del IN está vacía'),
        tr('Escribe al menos un valor entre los paréntesis, o una consulta.'),
      );
    }
    if (v === 'BETWEEN') {
      const fin = suyas.findIndex(
        (n, m) =>
          m > k && (/^(AND|WHERE|GROUP|ORDER|HAVING|OR|THEN)$/.test(w(x, n)) || es(x, n, ';')),
      );
      if (fin < 0 || w(x, suyas[fin] ?? -1) !== 'AND') {
        return dicho(
          x,
          i,
          tr('A BETWEEN le falta su AND'),
          tr('Lleva dos valores: campo BETWEEN 1 AND 10.'),
        );
      }
    }
    if (v === 'IS' && sigue !== undefined && s.primera !== 'CURSOR') {
      const que = w(x, sigue) === 'NOT' ? (suyas[k + 2] ?? sigue) : sigue;
      const p = piezas[que];
      if (p?.clase === 'numero' || p?.clase === 'texto') {
        return dicho(
          x,
          i,
          tr('IS solo compara con NULL'),
          tr('Para comparar con un valor se usa =.'),
          cambiar(que === sigue ? '=' : '<>', enVezDe(x, i, que === sigue ? '=' : '<>', que - 1)),
        );
      }
    }
    const conOn = motor === 'sqlserver' || motor === 'postgresql' || motor === 'oracle';
    if (v === 'JOIN' && conOn && !/^(CROSS|NATURAL)$/.test(w(x, i - 1)) && !anteDe(x, suyas, k)) {
      const resto = suyas.slice(k + 1);
      const fin = resto.findIndex((n) => /^(WHERE|GROUP|ORDER|HAVING|UNION|SET)$/.test(w(x, n)));
      const suyo = fin < 0 ? resto : resto.slice(0, fin);
      const uniones = suyo.filter((n) => w(x, n) === 'JOIN').length + 1;
      const condiciones = suyo.filter((n) => /^(ON|USING)$/.test(w(x, n))).length;
      if (condiciones < uniones) {
        return dicho(
          x,
          i,
          tr('A este JOIN le falta su ON'),
          tr('Di cómo se unen las tablas: JOIN pedido p ON p.cliente_id = c.id.'),
        );
      }
    }
  }
  const [caso] = casos;
  if (caso !== undefined) {
    const cierra = suyas.find((n) => n > caso && /^(AS|FROM)$/.test(w(x, n)));
    return dicho(
      x,
      caso,
      tr('A este CASE le falta su END'),
      tr('Se escribe CASE WHEN … THEN … ELSE … END.'),
      cierra === undefined ? undefined : poner(antesDe(x, cierra, 'END ')),
    );
  }
  return undefined;
}

/** `CROSS JOIN` y `NATURAL LEFT JOIN`. */
const anteDe = (x: Lugar, suyas: readonly number[], k: number) =>
  suyas.slice(Math.max(0, k - 3), k).some((n) => /^(CROSS|NATURAL)$/.test(w(x, n)));

/** Dos valores seguidos donde van separados por una coma. */
function coma(x: Lugar, suyas: readonly number[]): FalloExplicado | undefined {
  const { piezas, donde } = x;
  const valor = (i: number) => {
    const p = piezas[i];
    if (!p) return false;
    if (p.clase !== 'palabra') return p.clase !== 'signo';
    return !RESERVADAS.has(p.valor.toLowerCase()) && !/^(bulk|collect)$/i.test(p.valor);
  };
  const cierra = (i: number) => (valor(i) && w(x, i - 1) !== 'TOP') || es(x, i, ')');
  const mira = donde >= 0 ? x.posibles.flatMap((i) => [i, i - 1]) : suyas;
  for (const i of mira) {
    if (!valor(i) || !cierra(i - 1)) continue;
    const s = sentenciaDe(x, i);
    const g = s?.grupos.find((y) => y.piezas.includes(i));
    if (!s || !g) continue;
    const previas = g.piezas.filter((n) => n < i);
    const deLista = previas.some((n) => w(x, n) === 'SELECT')
      ? // `a AS b c`, o `f(x) y z`: el primer nombre sí puede ser un alias.
        !previas.some((n) => /^(FROM|INTO)$/.test(w(x, n))) &&
        (w(x, i - 2) === 'AS' || (valor(i - 2) && !es(x, i - 1, ')')))
      : s.primera === 'INSERT' && g.padre !== null
        ? true
        : previas.some((n) => w(x, n) === 'SET') &&
          es(x, i + 1, '=') &&
          !previas.some((n) => w(x, n) === 'WHERE');
    if (!deLista) continue;
    return dicho(
      x,
      i,
      tr('Falta una coma'),
      tr('Va antes de {palabra}: separa cada campo o valor de la lista.', {
        palabra: x.o.sql.slice(piezas[i]?.desde, piezas[i]?.hasta),
      }),
      { etiqueta: tr('Ponerla'), cambios: [trasDe(x, i - 1, ',')] },
    );
  }
  return undefined;
}

/** Cosas de un solo motor. */
function varias(x: Lugar): FalloExplicado | undefined {
  const { motor, piezas, donde, o } = x;
  const s = sentenciaDe(x, donde >= 0 ? donde : (vistas(x)[0] ?? -1));
  if (!deRutina(x)) {
    const corte = piezas.findIndex((p) => signo(p, ';'));
    if (corte >= 0 && corte < piezas.length - 1) {
      return dicho(
        x,
        corte + 1,
        tr('Una vista es una sola consulta'),
        tr('Quita lo que está después del punto y coma, o júntalo con UNION ALL.'),
      );
    }
    return sinNombre(x);
  }
  if (!s) return undefined;
  const { sql } = o;
  const declarada = s.desde + 1;
  if (
    motor === 'sqlserver' &&
    s.primera === 'DECLARE' &&
    piezas[declarada]?.clase === 'palabra' &&
    w(x, declarada + 1) !== 'CURSOR' &&
    !piezas[declarada]?.valor.startsWith('@')
  ) {
    return dicho(
      x,
      declarada,
      tr('A {nombre} le falta la @', { nombre: piezas[declarada]?.valor }),
      tr('En SQL Server, los parámetros y las variables empiezan con @.'),
      poner(antesDe(x, declarada, '@')),
    );
  }
  if (deMysql(motor) && s.primera === 'DECLARE') {
    const [antes, previa] = [1, 2].map((n) => x.sentencias[x.sentencias.indexOf(s) - n]);
    // La consulta de un cursor y el bloque de un HANDLER también son parte de su DECLARE.
    const deCursor = antes?.primera === 'END' || (previa?.primera === 'DECLARE' && !previa.cerrada);
    if (
      antes &&
      !deCursor &&
      !/^(BEGIN|DECLARE)$/.test(w(x, antes.hasta)) &&
      antes.primera !== 'DECLARE'
    ) {
      return dicho(
        x,
        s.desde,
        tr('DECLARE va al principio'),
        tr('Todas las variables se declaran justo después del BEGIN, antes de lo demás.'),
      );
    }
  }
  if (deMysql(motor) && s.primera === 'SIGNAL' && piezas[s.desde + 2]?.clase === 'numero') {
    const n = s.desde + 2;
    const codigo = `'${sql.slice(piezas[n]?.desde, piezas[n]?.hasta)}'`;
    return dicho(
      x,
      n,
      tr('El código del SIGNAL va entre comillas'),
      tr('Aquí se escribe así: {otro}', { otro: `SQLSTATE ${codigo}` }),
      cambiar(codigo, enVezDe(x, n, codigo)),
    );
  }
  if (deMysql(motor) && s.primera === 'EXECUTE' && piezas[s.desde + 1]?.clase === 'texto') {
    return dicho(
      x,
      s.desde,
      tr('EXECUTE no recibe un texto'),
      tr("Primero se prepara: PREPARE x FROM '…'; EXECUTE x; DEALLOCATE PREPARE x;"),
    );
  }
  if (motor === 'oracle' && s.primera === 'EXECUTE' && piezas[s.desde + 1]?.clase === 'texto') {
    return dicho(
      x,
      s.desde,
      tr('Falta {palabra}', { palabra: 'IMMEDIATE' }),
      tr("Se escribe EXECUTE IMMEDIATE '…';"),
      poner(trasDe(x, s.desde, ' IMMEDIATE')),
    );
  }
  if (
    motor === 'sqlserver' &&
    s.primera.startsWith('EXEC') &&
    piezas[s.desde + 1]?.clase === 'texto'
  ) {
    return dicho(
      x,
      s.desde,
      tr('Falta {palabra}', { palabra: '( )' }),
      tr("Un texto se ejecuta entre paréntesis: EXEC ('…');"),
      poner(antesDe(x, s.desde + 1, '('), trasDe(x, s.desde + 1, ')')),
    );
  }
  if (
    motor === 'oracle' &&
    w(x, donde) === 'SELECT' &&
    es(x, donde - 1, '(') &&
    !/^(SELECT|INSERT|UPDATE|DELETE|MERGE|WITH|FOR|FORALL|OPEN|CURSOR)$/.test(s.primera)
  ) {
    return dicho(
      x,
      donde,
      tr('Aquí no puede ir una consulta'),
      tr('Guárdala antes en una variable con SELECT … INTO, y usa la variable.'),
    );
  }
  if (motor === 'oracle') {
    const as = donde >= 0 && w(x, donde) === 'AS' ? donde : -1;
    const suyo = s.grupos.find((g) => g.piezas.includes(as))?.piezas ?? [];
    const parte = suyo.findLast(
      (n) => n < as && /^(SELECT|FROM|JOIN|UPDATE|INTO|USING|WHERE|ON|BY)$/.test(w(x, n)),
    );
    const deTabla = /^(FROM|JOIN|UPDATE|INTO|USING)$/.test(w(x, parte ?? -1));
    if (as >= 0 && deTabla && esNombre(piezas[as - 1]) && esNombre(piezas[as + 1])) {
      return dicho(
        x,
        as,
        tr('Aquí no va {palabra}', { palabra: 'AS' }),
        tr('En Oracle, el alias de una tabla va sin AS.'),
        quitar(enVezDe(x, as, '')),
      );
    }
  }
  if (motor === 'sqlite') {
    const raise = piezas.findIndex(
      (p, i) => palabra(p) === 'RAISE' && es(x, i + 1, '(') && piezas[i + 2]?.clase === 'texto',
    );
    if (raise >= 0) {
      return dicho(
        x,
        raise,
        tr('RAISE necesita decir qué hacer'),
        tr("Se escribe RAISE(ABORT, 'texto')."),
        poner(trasDe(x, raise + 1, 'ABORT, ')),
      );
    }
  }
  if (motor === 'sqlserver') {
    if (s.primera === 'THROW' && !es(x, s.desde + 1, ';') && s.desde < s.hasta) {
      const comas = s.grupos[0]?.piezas.filter((n) => es(x, n, ',')).length ?? 0;
      const fin = es(x, s.hasta, ';') ? s.hasta - 1 : s.hasta;
      if (comas < 2) {
        return dicho(
          x,
          s.desde,
          tr('THROW lleva tres datos'),
          tr("El número, el texto y el estado: THROW 50001, 'texto', 1;"),
          comas === 1 ? poner(trasDe(x, fin, ', 1')) : undefined,
        );
      }
    }
    const raise = vistas(x).find((n) => w(x, n) === 'RAISERROR');
    if (raise !== undefined && piezas[raise + 2]?.clase === 'texto' && es(x, raise + 3, ')')) {
      return dicho(
        x,
        raise,
        tr('RAISERROR lleva tres datos'),
        tr("El texto, la gravedad y el estado: RAISERROR('texto', 16, 1);"),
        poner(trasDe(x, raise + 2, ', 16, 1')),
      );
    }
    const n = x.sentencias.indexOf(s);
    const conIf =
      x.sentencias[n - 1]?.primera === 'END' ||
      /^(IF|ELSE)$/.test(x.sentencias[n - 1]?.primera ?? '') ||
      /^(IF|ELSE)$/.test(x.sentencias[n - 2]?.primera ?? '');
    if (s.primera === 'ELSE' && !conIf) {
      return dicho(
        x,
        s.desde,
        tr('Este ELSE no tiene su IF'),
        tr('El IF solo abarca una sentencia. Si son varias, ponlas entre BEGIN y END.'),
      );
    }
    const suelto = s.primera !== 'ELSE' && x.donde >= 0 && w(x, x.donde) === 'ELSE';
    if (suelto) {
      return dicho(
        x,
        x.donde,
        tr('Este ELSE no tiene su IF'),
        tr('El IF solo abarca una sentencia. Si son varias, ponlas entre BEGIN y END.'),
      );
    }
  }
  const conValor = leerFirma(motor, sql, o.clase)?.devuelve?.texto;
  if (
    s.primera === 'RETURN' &&
    es(x, s.desde + 1, ';') &&
    conValor &&
    !/^(void|setof|table)\b/i.test(conValor)
  ) {
    return dicho(
      x,
      s.desde,
      tr('Falta algo después de {palabra}', { palabra: 'RETURN' }),
      tr('La función devuelve {tipo}: escribe el valor.', { tipo: conValor }),
    );
  }
  const n = x.piezas.findIndex((p) => palabra(p) === 'BEGIN');
  if (n < 0 && x.sentencias.some((y) => y.primera === 'END') && conThen(motor)) {
    return dicho(
      x,
      x.sentencias[1]?.desde ?? 0,
      tr('Falta el BEGIN'),
      tr('Lo que hace va entre BEGIN y END.'),
    );
  }
  return sinNombre(x);
}

/** `FROM (SELECT …)` sin un nombre, donde el motor lo pide. */
export function sinNombre(x: Lugar): FalloExplicado | undefined {
  if (x.motor === 'oracle' || x.motor === 'sqlite') return undefined;
  for (const s of x.sentencias) {
    for (const g of s.grupos) {
      for (const i of g.piezas) {
        if (!es(x, i, '(') || !/^(FROM|JOIN)$/.test(w(x, i - 1)) || w(x, i + 1) !== 'SELECT')
          continue;
        const cierra = g.piezas.find((n) => n > i && es(x, n, ')'));
        if (cierra === undefined) continue;
        const sigue = x.piezas[cierra + 1];
        const nombrada =
          sigue?.clase === 'nombre' ||
          (sigue?.clase === 'palabra' &&
            (palabra(sigue) === 'AS' || !RESERVADAS.has(sigue.valor.toLowerCase())));
        if (nombrada) continue;
        return dicho(
          x,
          i,
          tr('La consulta de adentro necesita un nombre'),
          tr('Escribe un alias después de su paréntesis, como FROM (SELECT …) AS t.'),
          poner(trasDe(x, cierra, ' AS t')),
        );
      }
    }
  }
  return undefined;
}
