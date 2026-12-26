import type { ContenidoDiagrama, Objeto } from '../diagrama.ts';
import { tr } from '../idioma.ts';
import { nombreMotor } from '../motor.ts';
import { enCodigo } from '../revision-objetos.ts';
import type { MotorSql } from '../tipos.ts';
import type { FalloExplicado } from './fallos.ts';
import { lineaEn, palabra, piezasDeCodigo, signo } from './piezas.ts';

/** Lo que se aprendió en un motor y en otro se escribe distinto. */

interface Equivalente {
  nombres: RegExp;
  /** Cómo se dice en cada motor. */
  en: Partial<Record<MotorSql, string>>;
  /** Recibe lo mismo y en el mismo orden: basta con cambiar el nombre. */
  igual?: boolean;
  /** En todos es una palabra sin paréntesis. */
  suelta?: boolean;
}

const MYSQL = (x: string) => ({ mysql: x, mariadb: x });

const EQUIVALENTES: readonly Equivalente[] = [
  {
    nombres: /^(nvl|ifnull|isnull)$/i,
    en: {
      ...MYSQL('COALESCE'),
      postgresql: 'COALESCE',
      sqlite: 'COALESCE',
      sqlserver: 'COALESCE',
      oracle: 'COALESCE',
    },
    igual: true,
  },
  {
    nombres: /^(now|getdate|sysdate|sysdatetime|curdate|systimestamp)$/i,
    en: {
      ...MYSQL('CURRENT_TIMESTAMP'),
      postgresql: 'CURRENT_TIMESTAMP',
      sqlite: 'CURRENT_TIMESTAMP',
      sqlserver: 'CURRENT_TIMESTAMP',
      oracle: 'CURRENT_TIMESTAMP',
    },
    suelta: true,
  },
  {
    nombres: /^(len|length|char_length)$/i,
    en: {
      ...MYSQL('CHAR_LENGTH'),
      postgresql: 'LENGTH',
      sqlite: 'LENGTH',
      sqlserver: 'LEN',
      oracle: 'LENGTH',
    },
    igual: true,
  },
  {
    nombres: /^(substr|substring)$/i,
    en: { sqlserver: 'SUBSTRING', oracle: 'SUBSTR' },
    igual: true,
  },
  {
    nombres: /^(ceil|ceiling)$/i,
    en: { sqlserver: 'CEILING', oracle: 'CEIL', sqlite: 'CEIL' },
    igual: true,
  },
  {
    nombres: /^(uuid|newid|gen_random_uuid|sys_guid)$/i,
    en: {
      ...MYSQL('UUID'),
      postgresql: 'gen_random_uuid',
      sqlserver: 'NEWID',
      oracle: 'SYS_GUID',
    },
    igual: true,
  },
  {
    nombres: /^(put_line)$/i,
    en: { oracle: 'DBMS_OUTPUT.PUT_LINE' },
    igual: true,
  },
  {
    nombres: /^(if|iif|decode)$/i,
    en: {
      ...MYSQL('CASE WHEN … THEN … ELSE … END'),
      postgresql: 'CASE WHEN … THEN … ELSE … END',
      sqlite: 'CASE WHEN … THEN … ELSE … END',
      sqlserver: 'CASE WHEN … THEN … ELSE … END',
      oracle: 'CASE WHEN … THEN … ELSE … END',
    },
  },
  {
    nombres: /^(date_format|to_char|strftime|format)$/i,
    en: {
      ...MYSQL("DATE_FORMAT(fecha, '%Y-%m-%d')"),
      postgresql: "TO_CHAR(fecha, 'YYYY-MM-DD')",
      sqlite: "STRFTIME('%Y-%m-%d', fecha)",
      sqlserver: "FORMAT(fecha, 'yyyy-MM-dd')",
      oracle: "TO_CHAR(fecha, 'YYYY-MM-DD')",
    },
  },
  {
    nombres: /^(group_concat|string_agg|listagg)$/i,
    en: {
      ...MYSQL("GROUP_CONCAT(campo SEPARATOR ', ')"),
      postgresql: "STRING_AGG(campo, ', ')",
      sqlite: "GROUP_CONCAT(campo, ', ')",
      sqlserver: "STRING_AGG(campo, ', ')",
      oracle: "LISTAGG(campo, ', ')",
    },
  },
  {
    nombres: /^(charindex|instr|strpos|locate)$/i,
    en: {
      ...MYSQL('INSTR(texto, parte)'),
      postgresql: 'STRPOS(texto, parte)',
      sqlite: 'INSTR(texto, parte)',
      sqlserver: 'CHARINDEX(parte, texto)',
      oracle: 'INSTR(texto, parte)',
    },
  },
  {
    nombres: /^(rand|random)$/i,
    en: {
      ...MYSQL('RAND()'),
      postgresql: 'RANDOM()',
      sqlite: 'RANDOM()',
      sqlserver: 'RAND()',
      oracle: 'DBMS_RANDOM.VALUE',
    },
  },
];

/** Las que sí tiene cada motor, aunque se puedan escribir de otra forma. */
const PROPIAS: Record<MotorSql, RegExp> = {
  mysql:
    /^(ifnull|isnull|now|sysdate|curdate|length|char_length|substr|substring|ceil|ceiling|uuid|if|date_format|format|group_concat|instr|locate|rand)$/i,
  mariadb:
    /^(nvl|ifnull|isnull|now|sysdate|curdate|length|char_length|substr|substring|ceil|ceiling|uuid|if|date_format|to_char|format|group_concat|instr|locate|rand)$/i,
  postgresql:
    /^(now|length|char_length|substr|substring|ceil|ceiling|gen_random_uuid|to_char|format|string_agg|strpos|random)$/i,
  sqlite:
    /^(ifnull|length|substr|substring|ceil|ceiling|if|iif|strftime|format|group_concat|string_agg|instr|random)$/i,
  sqlserver:
    /^(isnull|getdate|sysdatetime|len|substring|ceiling|newid|iif|format|string_agg|charindex|rand)$/i,
  oracle: /^(nvl|sysdate|systimestamp|length|substr|ceil|sys_guid|decode|to_char|listagg|instr)$/i,
};

/** Una función de otro motor, y cómo se llama en este. Nulo si no se conoce. */
export function deOtroMotor(
  motor: MotorSql,
  c: ContenidoDiagrama,
  o: Objeto,
  nombre: string,
  dicha?: number,
): FalloExplicado | null {
  const x = EQUIVALENTES.find((e) => e.nombres.test(nombre));
  const suya = x?.en[motor];
  if (!x || !suya || suya.toLowerCase() === nombre.toLowerCase()) return null;
  // Una función o un campo del diagrama con ese nombre: el problema es otro.
  const propios = [...(c.objetos ?? []), ...c.tablas.flatMap((t) => t.campos)];
  if (propios.some((y) => y.nombre.toLowerCase() === nombre.toLowerCase())) return null;
  const piezas = o.armado ? [] : piezasDeCodigo(motor, o.sql);
  const i = piezas.findIndex(
    (p, n) =>
      p.clase === 'palabra' &&
      p.valor.toLowerCase() === nombre.toLowerCase() &&
      !signo(piezas[n - 1], '.') &&
      (x.suelta || signo(piezas[n + 1], '(')),
  );
  const p = piezas[i];
  // El motor no dijo que le falte: solo señaló cerca.
  if (dicha === undefined && (!p || PROPIAS[motor].test(nombre))) return null;
  const conParentesis = signo(piezas[i + 1], '(');
  const cierra = conParentesis && signo(piezas[i + 2], ')') ? piezas[i + 2] : undefined;
  const seCambia = x.igual || (x.suelta && (!conParentesis || cierra));
  const linea = p ? lineaEn(o.sql, p.desde) : dicha;
  return {
    que: tr('{nombre} se escribe distinto en {motor}', {
      motor: nombreMotor(motor),
      nombre: palabra(p) || nombre.toUpperCase(),
    }),
    como: tr('Aquí se escribe así: {otro}', { otro: suya }),
    ...(linea !== undefined && { linea }),
    ...(p &&
      seCambia && {
        arreglo: {
          etiqueta: tr('Cambiar por {nombre}', { nombre: suya }),
          aplicar: enCodigo(
            o,
            { desde: p.desde, hasta: x.suelta && cierra ? cierra.hasta : p.hasta },
            suya,
          ),
        },
      }),
  };
}

/** Cómo se detiene con un error propio. */
const LANZAR: Partial<Record<MotorSql, string>> = {
  ...MYSQL("SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'texto';"),
  postgresql: "RAISE EXCEPTION 'texto';",
  sqlite: "SELECT RAISE(ABORT, 'texto');",
  sqlserver: "THROW 50001, 'texto', 1;",
  oracle: "RAISE_APPLICATION_ERROR(-20001, 'texto');",
};
const DECIR: Partial<Record<MotorSql, string>> = {
  ...MYSQL("SELECT 'texto';"),
  postgresql: "RAISE NOTICE 'texto';",
  oracle: "DBMS_OUTPUT.PUT_LINE('texto');",
};

/** Una orden que este motor no tiene, y con qué se hace aquí. */
export function ordenAjena(motor: MotorSql, orden: string): string | undefined {
  const deMysql = motor === 'mysql' || motor === 'mariadb';
  switch (orden) {
    case 'PRINT':
      return motor === 'sqlserver' ? undefined : DECIR[motor];
    case 'SIGNAL':
      return deMysql ? undefined : LANZAR[motor];
    case 'RAISE':
      return motor === 'postgresql' || motor === 'oracle' ? undefined : LANZAR[motor];
    case 'THROW':
    case 'RAISERROR':
      return motor === 'sqlserver' ? undefined : LANZAR[motor];
    case 'START':
      return motor === 'sqlserver' ? 'BEGIN TRANSACTION;' : undefined;
    default:
      return undefined;
  }
}
