import { tr } from '../idioma.ts';
import { nombreMotor } from '../motor.ts';
import { tiposDe } from '../tipos.ts';
import type { FalloExplicado } from './fallos.ts';
import { cabeceraEn, leerFirma } from './firma.ts';
import {
  antesDe,
  cambiar,
  deMysql,
  dicho,
  enVezDe,
  es,
  type Lugar,
  poner,
  quitar,
  type Regla,
  trasDe,
  w,
} from './lugar.ts';
import { parecido } from './palabras.ts';
import { DOLARES, esNombre, palabra, signo } from './piezas.ts';

/** Lo que falta o sobra entre el nombre y el cuerpo. */
export const cabecera: Regla = (x) => {
  const { motor, o, piezas } = x;
  const { sql, clase } = o;
  // La función de un trigger de PostgreSQL y su CREATE TRIGGER, sin nada que los separe.
  const junto = piezas.findIndex((p, i) => palabra(p) === 'CREATE' && es(x, i - 1, DOLARES));
  if (junto > 0) {
    return dicho(
      x,
      junto - 1,
      tr('Falta un punto y coma al final'),
      tr('La función termina con ; antes del CREATE TRIGGER.'),
      poner(trasDe(x, junto - 1, ';')),
    );
  }
  const lugar = clase === 'vista' ? null : cabeceraEn(motor, sql, clase);
  if (!lugar) return undefined;
  const { sigue } = lugar;
  const nombre = sigue - 1;
  const firma = leerFirma(motor, sql, clase);
  const cuerpo = piezas.findIndex((p, i) => i >= sigue && palabra(p) === 'BEGIN');
  const conDolares = piezas.some((p, i) => i >= sigue && signo(p, DOLARES));
  const hasta = cuerpo < 0 ? piezas.length : cuerpo;
  const enCabecera = (patron: RegExp) =>
    piezas.findIndex((p, i) => i >= sigue && i < hasta && patron.test(palabra(p)));

  if (firma) {
    if (firma.abre === null && (deMysql(motor) || motor === 'postgresql')) {
      return dicho(
        x,
        nombre,
        tr('Faltan los paréntesis después del nombre'),
        tr('Ahí van los parámetros. Si no recibe ninguno, quedan vacíos.'),
        poner(trasDe(x, nombre, '()')),
      );
    }
    if (motor === 'oracle' && es(x, sigue, '(') && es(x, sigue + 1, ')')) {
      return dicho(
        x,
        sigue,
        tr('Oracle no admite los paréntesis vacíos'),
        tr('Si no recibe parámetros, el nombre va solo.'),
        quitar(enVezDe(x, sigue, '', sigue + 1)),
      );
    }
    const deParametros = parametros(x, sigue);
    if (deParametros) return deParametros;
    const { devuelve } = firma;
    if (clase === 'funcion' && !devuelve) {
      const [va, puso] = motor === 'oracle' ? ['RETURN', 'RETURNS'] : ['RETURNS', 'RETURN'];
      const i = enCabecera(new RegExp(`^${puso}$`));
      const cambiado = i >= 0;
      return dicho(
        x,
        cambiado ? i : nombre,
        cambiado
          ? tr('Aquí va {palabra}, no {otra}', { palabra: va, otra: puso })
          : tr('Falta decir qué devuelve la función'),
        tr('Después de los parámetros va {palabra} y el tipo.', { palabra: va }),
        cambiado ? cambiar(va, enVezDe(x, i, va)) : undefined,
      );
    }
  }
  if (clase === 'trigger') {
    const deTrigger = trigger(x, enCabecera, cuerpo);
    if (deTrigger) return deTrigger;
  }
  if (motor === 'postgresql') {
    if (!conDolares && cuerpo >= 0 && clase !== 'trigger') {
      const conAs = w(x, cuerpo - 1) === 'AS';
      return dicho(
        x,
        cuerpo,
        tr('El cuerpo va entre $$'),
        tr('Escribe AS $$ antes del BEGIN, y $$ después del último END.'),
        poner(antesDe(x, cuerpo, conAs ? '$$\n' : 'AS $$\n'), [
          sql.trimEnd().length,
          sql.length,
          '\n$$',
        ]),
      );
    }
    const abre = piezas.findIndex((p) => signo(p, DOLARES));
    if (abre > 0 && !/^(AS|DO)$/.test(w(x, abre - 1))) {
      return dicho(
        x,
        abre,
        tr('Falta AS antes del cuerpo'),
        tr('El cuerpo empieza con AS $$.'),
        poner(antesDe(x, abre, 'AS ')),
      );
    }
    const lenguaje = piezas.findIndex((p) => palabra(p) === 'LANGUAGE') + 1;
    if (lenguaje && w(x, lenguaje) === 'SQL' && w(x, abre + 1) === 'BEGIN') {
      return dicho(
        x,
        lenguaje,
        tr('Un cuerpo con BEGIN necesita LANGUAGE plpgsql'),
        tr('En LANGUAGE sql van solo las consultas, sin BEGIN, variables ni IF.'),
        cambiar('plpgsql', enVezDe(x, lenguaje, 'plpgsql')),
      );
    }
    return undefined;
  }
  if (motor === 'oracle' || motor === 'sqlserver') {
    const as = enCabecera(/^(AS|IS)$/);
    const deTrigger = motor === 'oracle' && clase === 'trigger';
    if (cuerpo >= 0 && as < 0 && !deTrigger) {
      const falta = motor === 'oracle' ? 'IS' : 'AS';
      return dicho(
        x,
        cuerpo,
        tr('Falta {palabra} antes del BEGIN', { palabra: falta }),
        tr('Separa los parámetros del cuerpo.'),
        poner(antesDe(x, cuerpo, `${falta}\n`)),
      );
    }
    if (motor === 'oracle' && as >= 0 && w(x, as + 1) === 'DECLARE' && !deTrigger) {
      return dicho(
        x,
        as + 1,
        tr('DECLARE no hace falta aquí'),
        tr('Las variables van entre IS y BEGIN, sin DECLARE.'),
        quitar(enVezDe(x, as + 1, '')),
      );
    }
    if (deTrigger && as >= 0) {
      return dicho(
        x,
        as,
        tr('Aquí no va {palabra}', { palabra: w(x, as) }),
        tr('Un trigger de Oracle pasa directo a DECLARE o a BEGIN.'),
        quitar(enVezDe(x, as, '')),
      );
    }
    return undefined;
  }
  if (deMysql(motor)) {
    if (cuerpo > 0 && /^(AS|IS)$/.test(w(x, cuerpo - 1))) {
      return dicho(
        x,
        cuerpo - 1,
        tr('Aquí no va {palabra}', { palabra: w(x, cuerpo - 1) }),
        tr('El cuerpo empieza directo con BEGIN.'),
        quitar(enVezDe(x, cuerpo - 1, '')),
      );
    }
  }
  return undefined;
};

/** Lo que está mal en la lista de parámetros. */
function parametros(x: Lugar, sigue: number): FalloExplicado | undefined {
  const { motor, piezas } = x;
  const abre = es(x, sigue, '(');
  if (!abre && motor !== 'sqlserver') return undefined;
  let nivel = 0;
  let suyas: number[] = [];
  const partes: number[][] = [suyas];
  for (let i = abre ? sigue + 1 : sigue; i < piezas.length; i++) {
    if (es(x, i, '(')) nivel++;
    if (es(x, i, ')') && --nivel < 0) break;
    if (!abre && /^(AS|WITH|FOR|BEGIN)$/.test(w(x, i))) break;
    if (!nivel && es(x, i, ',')) {
      suyas = [];
      partes.push(suyas);
    } else suyas.push(i);
  }
  for (const parte of partes) {
    const sinModo = parte.filter((i) => !/^(IN|OUT|INOUT|NOCOPY|OUTPUT)$/.test(w(x, i)));
    const [i] = sinModo;
    const ultima = sinModo.at(-1);
    if (i === undefined || ultima === undefined) continue;
    const nombre = x.o.sql.slice(piezas[i]?.desde, piezas[i]?.hasta);
    if (motor === 'sqlserver' && !nombre.startsWith('@')) {
      return dicho(
        x,
        i,
        tr('A {nombre} le falta la @', { nombre }),
        tr('En SQL Server, los parámetros y las variables empiezan con @.'),
        poner(antesDe(x, i, '@')),
      );
    }
    if (sinModo.length === 1 && motor !== 'postgresql') {
      return dicho(
        x,
        i,
        tr('El parámetro {nombre} no tiene tipo', { nombre }),
        tr('Escribe su tipo después del nombre.'),
      );
    }
    if (deMysql(motor) && /^(VARCHAR|VARBINARY)$/.test(w(x, ultima))) {
      return dicho(
        x,
        i,
        tr('{tipo} necesita su tamaño', { tipo: w(x, ultima) }),
        tr('Escribe entre paréntesis cuántas letras caben, como VARCHAR(255).'),
        poner(trasDe(x, ultima, '(255)')),
      );
    }
    const conTamano = sinModo.find((n) => n > i && es(x, n, '('));
    if (motor === 'oracle' && conTamano !== undefined) {
      const cierra = sinModo.find((n) => n > conTamano && es(x, n, ')')) ?? conTamano;
      return dicho(
        x,
        i,
        tr('El tipo de un parámetro va sin tamaño'),
        tr('En Oracle, el tamaño lo pone quien lo llama.'),
        quitar(enVezDe(x, conTamano, '', cierra)),
      );
    }
    const deTipo = tipoMalo(x, sinModo[1]);
    if (deTipo) return deTipo;
  }
  return undefined;
}

/** Un tipo que casi es uno del motor. */
export function tipoMalo(x: Lugar, i: number | undefined): FalloExplicado | undefined {
  const p = x.piezas[i ?? -1];
  if (i === undefined || p?.clase !== 'palabra') return undefined;
  const nombres = [
    'INT',
    'INTEGER',
    ...new Set(tiposDe(x.motor).flatMap((t) => t.nombre.toUpperCase().split(' ')[0] ?? [])),
  ];
  const escrito = x.o.sql.slice(p.desde, p.hasta);
  if (nombres.includes(escrito.toUpperCase())) return undefined;
  const otro = parecido(escrito, nombres);
  if (!otro) return undefined;
  return dicho(
    x,
    i,
    tr('{nombre} no es un tipo del motor', { nombre: escrito }),
    tr('¿Era {otro}?', { otro }),
    cambiar(otro, enVezDe(x, i, otro)),
  );
}

/** El tipo `nombre`, que el motor dijo que no existe. */
export function explicarTipo(x: Lugar, nombre: string): FalloExplicado | undefined {
  const i = x.piezas.findIndex(
    (p, n) =>
      p.clase === 'palabra' &&
      p.valor.toLowerCase() === nombre.toLowerCase() &&
      (esNombre(x.piezas[n - 1]) || palabra(x.piezas[n - 1]) === 'RETURNS'),
  );
  if (i < 0) return undefined;
  return (
    tipoMalo(x, i) ??
    dicho(
      x,
      i,
      tr('{nombre} no es un tipo del motor', { nombre }),
      tr('Revisa cómo está escrito, o usa uno de los que ofrece el editor de tablas.'),
    )
  );
}

function trigger(
  x: Lugar,
  enCabecera: (patron: RegExp) => number,
  cuerpo: number,
): FalloExplicado | undefined {
  const { motor, piezas } = x;
  const fila = piezas.findIndex(
    (p, i) => palabra(p) === 'FOR' && w(x, i + 1) === 'EACH' && w(x, i + 2) === 'ROW',
  );
  if (deMysql(motor)) {
    const o = enCabecera(/^OR$/);
    if (o >= 0 && /^(INSERT|UPDATE|DELETE)$/.test(w(x, o + 1))) {
      return dicho(
        x,
        o,
        tr('En {motor}, un trigger tiene un solo evento', { motor: nombreMotor(motor) }),
        tr('Crea otro trigger para el otro evento.'),
      );
    }
    if (fila < 0) {
      const n = piezas.findIndex((p) => palabra(p) === 'ON') + 1;
      return dicho(
        x,
        n,
        tr('Falta FOR EACH ROW'),
        tr('Va después de la tabla, antes de lo que hace el trigger.'),
        n ? poner(trasDe(x, n, '\nFOR EACH ROW')) : undefined,
      );
    }
  }
  const momento = enCabecera(/^(BEFORE|INSTEAD)$/);
  if (
    momento >= 0 &&
    ((deMysql(motor) && w(x, momento) === 'INSTEAD') ||
      (motor === 'sqlserver' && w(x, momento) === 'BEFORE'))
  ) {
    return dicho(
      x,
      momento,
      tr('{motor} no tiene triggers {momento}', {
        motor: nombreMotor(motor),
        momento: w(x, momento) === 'INSTEAD' ? 'INSTEAD OF' : 'BEFORE',
      }),
      motor === 'sqlserver'
        ? tr('Usa AFTER, o INSTEAD OF para reemplazar lo que se iba a hacer.')
        : tr('Usa BEFORE o AFTER.'),
    );
  }
  if (motor === 'sqlserver' && fila >= 0) {
    return dicho(
      x,
      fila,
      tr('SQL Server no tiene FOR EACH ROW'),
      tr('El trigger corre una vez por sentencia, y las filas están en inserted y deleted.'),
      quitar(enVezDe(x, fila, '', fila + 2)),
    );
  }
  if (motor === 'sqlite' && cuerpo < 0) {
    return dicho(
      x,
      0,
      tr('Falta el BEGIN'),
      tr('En SQLite, lo que hace el trigger va entre BEGIN y END.'),
    );
  }
  if (motor !== 'postgresql') return undefined;
  const crea = piezas.findIndex((p, i) => palabra(p) === 'TRIGGER' && w(x, i - 1) === 'CREATE');
  if (crea > 1 && signo(piezas[crea - 2], DOLARES)) {
    return dicho(
      x,
      crea - 2,
      tr('Falta un punto y coma al final'),
      tr('La función termina con ; antes del CREATE TRIGGER.'),
      poner(trasDe(x, crea - 2, ';')),
    );
  }
  const ejecuta = piezas.findIndex((p, i) => i > crea && palabra(p) === 'EXECUTE');
  if (ejecuta < 0) {
    const ultima = piezas.findLastIndex((p) => esNombre(p));
    const directo = piezas.some((p, i) => i > crea && palabra(p) === 'BEGIN');
    return dicho(
      x,
      directo ? piezas.findIndex((p, i) => i > crea && palabra(p) === 'BEGIN') : ultima,
      tr('El trigger no dice qué función ejecuta'),
      tr(
        'En PostgreSQL, el código va en una función que devuelve trigger, y el trigger termina con EXECUTE FUNCTION y su nombre.',
      ),
      !directo && fila >= 0 && ultima > fila + 2
        ? poner(antesDe(x, ultima, 'EXECUTE FUNCTION '))
        : undefined,
    );
  }
  if (!piezas.some((p, i) => i > ejecuta && signo(p, '('))) {
    const nombre = piezas.findLastIndex((p) => esNombre(p));
    return dicho(
      x,
      nombre,
      tr('Faltan los paréntesis después del nombre'),
      tr('La función se ejecuta con sus paréntesis, aunque no reciba nada.'),
      poner(trasDe(x, nombre, '()')),
    );
  }
  return undefined;
}
