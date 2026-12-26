import { tr } from '../idioma.ts';
import { nombreMotor } from '../motor.ts';
import type { FalloExplicado } from './fallos.ts';
import {
  cambiar,
  conThen,
  deMysql,
  deRutina,
  dicho,
  enVezDe,
  es,
  type Lugar,
  lineaDe,
  poner,
  quitar,
  type Regla,
  sentenciaDe,
  trasDe,
  vistas,
  w,
} from './lugar.ts';
import { DOLARES, esNombre, palabra } from './piezas.ts';

/** Un DECLARE después del BEGIN, donde solo puede abrir otro bloque. */
export const declaraDentro: Regla = (x) => {
  if (x.motor !== 'oracle' && x.motor !== 'postgresql') return undefined;
  const dentro = x.sentencias.find((s, n) => {
    if (s.primera !== 'DECLARE') return false;
    const antes = x.sentencias.slice(0, n).some((y) => y.primera === 'BEGIN');
    const sigue = x.sentencias.slice(n + 1).find((y) => /^(BEGIN|END)$/.test(y.primera));
    return antes && sigue?.primera !== 'BEGIN';
  });
  return (
    dentro &&
    dicho(
      x,
      dentro.desde,
      tr('DECLARE va antes del BEGIN'),
      tr('Pasa esa variable a la parte de arriba, antes del BEGIN.'),
    )
  );
};

/** `IF … THEN`, `WHILE … DO` y `WHILE … LOOP`, sin su segunda palabra. */
export const sinSegunda: Regla = (x) => {
  const { motor } = x;
  const hasta = x.linea ?? Number.POSITIVE_INFINITY;
  if (motor === 'sqlserver') {
    const [i] = vistas(x).filter((n) => w(x, n) === 'THEN');
    const s = sentenciaDe(x, i ?? -1);
    if (i === undefined || s?.primera !== 'IF') return undefined;
    return dicho(
      x,
      i,
      tr('SQL Server no usa THEN ni END IF'),
      tr('Lo que hace el IF va entre BEGIN y END, y si es una sola sentencia, sin nada.'),
    );
  }
  if (!conThen(motor)) return undefined;
  for (const s of x.sentencias) {
    const espera = /^(IF|ELSEIF|ELSIF)$/.test(s.primera)
      ? 'THEN'
      : s.primera === 'WHILE'
        ? deMysql(motor)
          ? 'DO'
          : 'LOOP'
        : s.primera === 'FOR' && motor !== 'mysql'
          ? motor === 'mariadb'
            ? 'DO'
            : 'LOOP'
          : null;
    if (!espera || lineaDe(x, s.desde) > hasta) continue;
    if (s.desde + 1 >= x.piezas.length || w(x, s.hasta) === espera) continue;
    return dicho(
      x,
      s.desde,
      tr('Falta {palabra}', { palabra: espera }),
      tr('Después de la condición del {inicio} va {palabra}.', {
        inicio: s.primera,
        palabra: espera,
      }),
      s.cerrada ? undefined : poner(trasDe(x, s.hasta, ` ${espera}`)),
    );
  }
  return undefined;
};

/** Una sentencia que terminó sin su punto y coma. El motor lo nota en la siguiente, o al final. */
export const puntoYComa: Regla = (x) => {
  if (x.motor === 'sqlserver') return undefined;
  // En una vista no hay más que una consulta.
  if (!deRutina(x)) return undefined;
  const abiertas = x.sentencias.filter((s, n) => {
    const sigue = x.sentencias[n + 1];
    if (s.cerrada || !sigue || /^(CREATE|FORALL|)$/.test(s.primera)) return false;
    // `WITH x AS (…)` y su consulta se leen en dos.
    if (
      s.primera === 'WITH' &&
      !s.grupos[0]?.piezas.some((i) => /^(SELECT|INSERT|UPDATE|DELETE|MERGE)$/.test(w(x, i)))
    )
      return false;
    // El último END del cuerpo no lo necesita en PostgreSQL.
    return !(s.primera === 'END' && es(x, sigue.desde, DOLARES));
  });
  // `x INT BEGIN` y `UPDATE … ELSE`: la palabra que sigue quedó en la misma sentencia.
  for (const s of x.sentencias) {
    const ultima = w(x, s.hasta);
    const pegada =
      s.hasta > s.desde + 1 &&
      (ultima === 'ELSE'
        ? !/^(CASE|WHEN|MERGE|IF|ELSE)$/.test(s.primera)
        : ultima === 'BEGIN' &&
          !deMysql(x.motor) &&
          x.motor !== 'sqlite' &&
          !/^(CREATE|IF|DECLARE|FUNCTION|PROCEDURE)$/.test(s.primera) &&
          esNombre(x.piezas[s.desde]));
    if (!pegada || Math.abs(lineaDe(x, s.hasta) - (x.linea ?? 0)) > 1) continue;
    return sinPunto(x, s.hasta - 1, s.hasta);
  }
  const tope =
    x.donde >= 0
      ? x.donde
      : x.sinFin || x.linea === undefined
        ? Number.POSITIVE_INFINITY
        : x.piezas.findLastIndex((_, i) => lineaDe(x, i) <= (x.linea ?? 0) + 1);
  const s = x.sinFin && x.donde < 0 ? abiertas[0] : abiertas.findLast((y) => y.hasta < tope);
  if (!s) return undefined;
  const señala = x.donde >= 0 ? x.donde : s.hasta + 1;
  // Si el motor ya iba por otra sentencia más adelante, esta no era. `END LOOP;` se lee en dos.
  const conNombre = x.sentencias.filter((y) => y.primera);
  const suya = sentenciaDe(x, señala);
  const pasos =
    conNombre.findLastIndex((y) => y.desde <= (suya?.desde ?? 0)) - conNombre.indexOf(s);
  if (x.donde >= 0 && pasos > 1) return undefined;
  return sinPunto(x, s.hasta, x.sinFin ? -1 : señala);
};

function sinPunto(x: Lugar, ultima: number, señala: number): FalloExplicado {
  const p = x.piezas[señala]?.clase === 'signo' ? undefined : x.piezas[señala];
  return dicho(
    x,
    ultima,
    tr('Falta un punto y coma al final'),
    p
      ? tr('El motor señala {palabra}, pero lo que falta es el ; de antes.', {
          palabra: x.o.sql.slice(p.desde, p.hasta),
        })
      : tr('El motor lo nota más adelante, pero lo que falta es el ; de esta línea.'),
    poner(trasDe(x, ultima, ';')),
  );
}

const CIERRE_JUNTO = /^END(IF|LOOP|WHILE|CASE|REPEAT)$/;

/** Cada BEGIN, IF, LOOP y CASE con su cierre. */
export const bloques: Regla = (x) => {
  const { motor, piezas } = x;
  if (!deRutina(x)) return undefined;
  const pila: { tipo: string; en: number }[] = [];
  const finales: number[] = [];
  for (const s of x.sentencias) {
    const i = s.desde;
    if (CIERRE_JUNTO.test(s.primera)) {
      const separado = s.primera.replace('END', 'END ');
      return dicho(
        x,
        i,
        tr('{palabra} se escribe separado', { palabra: s.primera }),
        tr('Aquí es {otro}.', { otro: separado }),
        cambiar(separado, enVezDe(x, i, separado)),
      );
    }
    if (s.primera === 'END') {
      const que = w(x, i + 1);
      const tipo =
        conThen(motor) && /^(IF|LOOP|WHILE|CASE|REPEAT|FOR)$/.test(que)
          ? que
          : motor === 'sqlserver' && /^(TRY|CATCH)$/.test(que)
            ? que
            : 'BEGIN';
      const abierto = pila.at(-1);
      if (abierto?.tipo === tipo) {
        pila.pop();
        if (tipo === 'TRY' && !(w(x, i + 2 + Number(es(x, i + 2, ';'))) === 'BEGIN')) {
          return dicho(
            x,
            i,
            tr('A este TRY le falta su CATCH'),
            tr('Después de END TRY va BEGIN CATCH … END CATCH, con algo adentro.'),
          );
        }
        if (!pila.length) finales.push(i);
        // `END TRY` y `BEGIN CATCH` pueden quedar juntos.
        const otro = x.piezas.findIndex(
          (_, n) => n > i && n <= s.hasta && w(x, n) === 'BEGIN' && w(x, n + 1) === 'CATCH',
        );
        if (otro > 0) pila.push({ tipo: 'CATCH', en: otro });
        continue;
      }
      if (!abierto) {
        const cierra = es(x, i + 1, ';') ? i + 1 : i;
        return dicho(
          x,
          i,
          tr('Sobra un END'),
          tr('Hay más END que BEGIN.'),
          quitar(enVezDe(x, i, '', cierra)),
        );
      }
      if (abierto.tipo !== 'BEGIN') return sinCierre(x, abierto.en, abierto.tipo, i);
      return dicho(
        x,
        i,
        tr('Este {palabra} no cierra nada', { palabra: `END ${tipo}` }),
        tr('Revisa que su {inicio} esté antes, y que lo de adentro ya esté cerrado.', {
          inicio: tipo,
        }),
      );
    }
    for (let n = i; n <= s.hasta; n++) {
      const v = w(x, n);
      const empieza = n === i || es(x, n - 1, ':');
      if (v === 'BEGIN' && !/^(TRAN|TRANSACTION|WORK)$/.test(w(x, n + 1))) {
        const tipo = motor === 'sqlserver' && /^(TRY|CATCH)$/.test(w(x, n + 1)) ? w(x, n + 1) : v;
        pila.push({ tipo, en: n });
        const fin = piezas[n + 1 + Number(tipo !== v)];
        if (
          /^(oracle|sqlserver|sqlite)$/.test(motor) &&
          palabra(fin) === 'END' &&
          tipo !== 'CATCH'
        ) {
          return dicho(
            x,
            n,
            tr('Entre BEGIN y END no hay nada'),
            motor === 'oracle'
              ? tr('Oracle necesita al menos una sentencia. NULL; no hace nada y sirve.')
              : tr('{motor} necesita al menos una sentencia.', { motor: nombreMotor(motor) }),
            motor === 'oracle' ? poner(trasDe(x, n, '\n  NULL;')) : undefined,
          );
        }
      } else if (conThen(motor)) {
        if (empieza && /^(IF|CASE)$/.test(v)) pila.push({ tipo: v, en: n });
        else if (v === 'LOOP') pila.push({ tipo: v, en: n });
        else if (deMysql(motor) && empieza && /^(WHILE|REPEAT|FOR)$/.test(v)) {
          pila.push({ tipo: v, en: n });
        }
      }
    }
  }
  const falta = pila.at(-1);
  if (!falta) return undefined;
  if (falta.tipo !== 'BEGIN') return sinCierre(x, falta.en, falta.tipo, piezas.length - 1);
  return dicho(
    x,
    falta.en,
    tr('Falta un END'),
    tr('El BEGIN de la línea {n} no tiene su END.', { n: lineaDe(x, falta.en) }),
  );
};

function sinCierre(x: Lugar, abre: number, tipo: string, fin: number): FalloExplicado {
  const { motor } = x;
  const ends = x.sentencias.filter((s) => s.primera === 'END' && s.hasta <= s.desde + 1).length;
  const begins = x.piezas.filter((_, i) => w(x, i) === 'BEGIN').length;
  const cierre = `END ${tipo}`;
  const deElse = x.piezas.findIndex(
    (_, i) => i >= abre && w(x, i) === 'IF' && w(x, i - 1) === 'ELSE',
  );
  if (tipo === 'IF' && deElse > 0) {
    const junto = deMysql(motor) ? 'ELSEIF' : 'ELSIF';
    return dicho(
      x,
      deElse - 1,
      tr('ELSE IF abre otro IF, y le falta su END IF'),
      tr('Para seguir con el mismo IF, se escribe {palabra}.', { palabra: junto }),
      cambiar(junto, enVezDe(x, deElse - 1, junto, deElse)),
    );
  }
  if (ends > begins && w(x, fin) === 'END') {
    return dicho(
      x,
      fin,
      tr('Aquí va {palabra}, no {otra}', { palabra: cierre, otra: 'END' }),
      tr('Cierra el {inicio} de la línea {n}.', { inicio: tipo, n: lineaDe(x, abre) }),
      cambiar(cierre, enVezDe(x, fin, cierre)),
    );
  }
  return dicho(
    x,
    abre,
    tr('Falta {palabra}', { palabra: cierre }),
    tr('El {inicio} de la línea {n} no se cierra. Ponlo donde termina lo que hace.', {
      inicio: tipo,
      n: lineaDe(x, abre),
    }),
  );
}
