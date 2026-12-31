import { piezasDeCodigo } from '../codigo/piezas.ts';
import type { Objeto } from '../diagrama.ts';
import { tr } from '../idioma.ts';
import { type Motor, nombreMotor } from '../motor.ts';
import type { DeFuera } from './reglas.ts';

/** El código sin sus comentarios ni sus textos, con un espacio entre pieza y pieza. */
const limpio = (motor: Motor, sql: string) =>
  piezasDeCodigo(motor === 'mongodb' ? 'mysql' : motor, sql)
    .map((p) => (p.clase === 'texto' ? "''" : sql.slice(p.desde, p.hasta).toUpperCase()))
    .join(' ');

const DE_SQL: readonly [RegExp, () => string][] = [
  [/\/|\bMOD\b|%/, () => tr('Si algún divisor llega a ser cero.')],
  [
    /\b(CAST|CONVERT|PARSE|TO_NUMBER|TO_DATE|TO_TIMESTAMP)\b/,
    () => tr('Si algún dato no se puede convertir al tipo que se le pide.'),
  ],
  [
    /= \( SELECT\b|\bSELECT\b[^;]* INTO\b|\bRETURN \( SELECT\b/,
    () => tr('Si una consulta que debe dar una sola fila no da ninguna, o da varias.'),
  ],
  [
    /\b(INSERT|UPDATE|MERGE)\b/,
    () => tr('Si una fila repite una clave, deja vacío un campo obligatorio o no cabe en su tipo.'),
  ],
  [/\bDELETE\b/, () => tr('Si otra tabla todavía usa una fila que se borra.')],
  [
    /\b(SP_EXECUTESQL|EXECUTE IMMEDIATE|DBMS_SQL)\b|\bEXEC(UTE)? \(/,
    () => tr('La consulta que se arma al ejecutarse: aquí solo se ve como un texto.'),
  ],
  [
    /\b(THROW|RAISERROR|RAISE|RAISE_APPLICATION_ERROR)\b/,
    () => tr('En qué casos se dispara el error que lanza tu código.'),
  ],
];

const DE_PASOS: readonly [RegExp, () => string][] = [
  [/\$DIVIDE\b|\$MOD\b/, () => tr('Si algún divisor llega a ser cero.')],
  [
    /\$TO(INT|LONG|DOUBLE|DECIMAL|DATE|OBJECTID|BOOL)\b|\$CONVERT\b|\$DATEFROMSTRING\b/,
    () => tr('Si algún dato no se puede convertir al tipo que se le pide.'),
  ],
  [
    /\$(SUM|AVG)\b/,
    () => tr('Si un número está guardado como texto: $sum y $avg no lo cuentan, y no avisan.'),
  ],
];

/** Lo que no se sabe de un objeto hasta que se ejecuta. */
export function soloAlEjecutar(motor: Motor, o: Objeto, fuera: readonly DeFuera[] = []): string[] {
  const codigo = limpio(motor, o.sql);
  const deMongo = motor === 'mongodb';
  const nombres = fuera.map((x) => x.valor);
  return [
    o.clase === 'vista'
      ? tr('Qué devuelve con tus datos, y si es lo que esperas.')
      : tr('Qué filas devuelve o cambia con tus datos, y si es lo que esperas.'),
    ...(nombres.length
      ? [
          tr('Si tu base tiene {nombres}: no está en el diagrama.', {
            nombres: nombres.slice(0, 5).join(', ') + (nombres.length > 5 ? '…' : ''),
          }),
        ]
      : []),
    ...(deMongo ? DE_PASOS : DE_SQL).filter(([patron]) => patron.test(codigo)).map(([, x]) => x()),
    ...(deMongo ? [tr('Si un campo no existe: MongoDB no avisa, y lo deja vacío.')] : []),
    tr('Permisos, bloqueos, cuánto tarda y lo que cambia entre versiones de {motor}.', {
      motor: nombreMotor(motor),
    }),
  ];
}
