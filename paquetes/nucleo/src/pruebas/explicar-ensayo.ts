import { type Frase, tr } from '../idioma.ts';

/**
 * Por qué falla un cambio cuando la tabla ya tiene filas, dicho en palabras. Los mensajes son los de
 * cada motor; lo que no está aquí se enseña tal como llegó.
 */
const CASOS: [patron: RegExp, frase: Frase][] = [
  // «El valor no es de ese tipo.»
  [
    /invalid input syntax for type (?<tipo>[\w ]+): "(?<valor>[^"]*)"/,
    '«{valor}» no se puede convertir a {tipo}',
  ],
  [/invalid input value for enum (?<tipo>[^:]+): "(?<valor>[^"]*)"/, '«{valor}» ya no se admite'],
  [
    /Incorrect (?<tipo>[\w ]+) value: '(?<valor>[^']*)' for column/,
    '«{valor}» no se puede convertir a {tipo}',
  ],
  [
    /Conversion failed when converting the \w+ value '(?<valor>[^']*)' to data type (?<tipo>\w+)/,
    '«{valor}» no se puede convertir a {tipo}',
  ],
  [
    /ORA-01722|ORA-01858|ORA-01861|Error converting data type|cannot be cast automatically|Conversion failed/,
    'Hay valores que no se pueden convertir al tipo nuevo',
  ],
  [
    /value too long for type|Data too long for column|would be truncated|ORA-01441|ORA-12899|Out of range value|out of range|numeric field overflow|Arithmetic overflow|ORA-01440|ORA-01438/,
    'Hay valores que no caben en el tipo nuevo',
  ],
  [/Data truncated for column/, 'Hay valores que no caben en el tipo nuevo'],
  [
    /contains null values|NOT NULL constraint failed|Invalid use of NULL|Cannot insert the value NULL|ORA-02296|ORA-01400|ORA-01758|only allows columns to be added that can contain nulls|violates not-null/,
    'Un campo pasa a ser obligatorio, y hay filas sin valor',
  ],
  [
    /could not create unique index|duplicate key value|UNIQUE constraint failed|Duplicate entry|duplicate key was found|ORA-02299|ORA-01452|ORA-02437|ORA-00001|E11000/i,
    'Hay valores repetidos en algo que ya no se puede repetir',
  ],
  [
    /check constraint .* is violated|violates check constraint|CHECK constraint failed|conflicted with the CHECK constraint|ORA-02293|ORA-02290|CONSTRAINT .* failed for/i,
    'Hay filas que no cumplen una condición nueva',
  ],
  [
    /violates foreign key constraint|a foreign key constraint fails|FOREIGN KEY constraint failed|conflicted with the FOREIGN KEY|ORA-02298|ORA-02291/i,
    'Hay filas que apuntan a otras que no existen',
  ],
  [/already exists|There is already an object|ORA-00955/i, 'Ya hay algo con ese nombre'],
];

/** Nulo si no se reconoce el mensaje. */
export function explicarEnsayo(mensaje: string): string | null {
  for (const [patron, frase] of CASOS) {
    const m = patron.exec(mensaje);
    if (m) return tr(frase, { valor: '', tipo: '', ...m.groups });
  }
  return null;
}

/** Si lo que falla depende de las filas: con las inventadas se ve, y con las de verdad también pasará. */
export const esPorDatos = (mensaje: string) =>
  CASOS.slice(0, -1).some(([patron]) => patron.test(mensaje));
