/** Las frases de revisar sin ejecutar, y su inglés. */
export const revisar = {
  'MongoDB no tiene el paso {palabra}': 'MongoDB does not have the stage {palabra}',
  'MongoDB no tiene el operador {palabra}': 'MongoDB does not have the operator {palabra}',
  'Revisa cómo está escrito. Al escribir $ aparecen los que hay.':
    'Check how it is spelled. Typing $ shows the ones there are.',
  '{palabra} lleva sus datos entre llaves': '{palabra} takes its data inside braces',
  'Recibe estos: {datos}.': 'It takes these: {datos}.',
  'Se escribe {palabra}: { … }.': 'It is written {palabra}: { … }.',
  '{palabra} lleva una lista': '{palabra} takes a list',
  'Va entre corchetes: {palabra}: [ … ].': 'It goes inside brackets: {palabra}: [ … ].',
  '{palabra} lleva un número': '{palabra} takes a number',
  'Se escribe sin comillas, como {palabra}: 10.':
    'It is written without quotes, like {palabra}: 10.',
  '{palabra} no puede recibir {valor}': '{palabra} cannot take {valor}',
  'Si es un campo, empieza con $, como "$precio". Si es un número, va sin comillas.':
    'If it is a field, it starts with $, like "$price". If it is a number, it goes without quotes.',
  'Mira qué recibe: aquí esperaba un valor de otro tipo.':
    'Check what it takes: a value of another type was expected here.',
  '{palabra} no recibe {dato}': '{palabra} does not take {dato}',
  'A {palabra} le falta {dato}': '{palabra} is missing {dato}',
  'Agrégalo entre sus llaves: ese dato es obligatorio.':
    'Add it inside its braces: that one is required.',
  '{palabra} no lleva esa cantidad de valores': '{palabra} does not take that many values',
  'Lleva {n}, y aquí hay {hay}.': 'It takes {n}, and there are {hay} here.',
  'Lleva {n} o más, y aquí hay {hay}.': 'It takes {n} or more, and there are {hay} here.',
  '{palabra} va solo en sus llaves': '{palabra} goes alone inside its braces',
  'Pon lo demás afuera, o en otro objeto.': 'Move the rest outside, or into another object.',
  'No hay una variable {palabra}': 'There is no variable {palabra}',
  'Un campo lleva un solo $. Con dos, es una variable de $let, $map, $filter o let.':
    'A field takes a single $. With two, it is a variable from $let, $map, $filter or let.',
  '{palabra} no puede quedar vacío': '{palabra} cannot be empty',
  'Agrega adentro al menos un campo.': 'Add at least one field inside.',
  '{palabra} necesita una operación que junte valores':
    '{palabra} needs an operation that combines values',
  'Escríbelo como total: { $sum: "$precio" }. Solo _id va sin operación.':
    'Write it like total: { $sum: "$price" }. Only _id goes without an operation.',
  'La ventana no está completa': 'The window is not complete',
  'Lleva dos límites: window: { documents: ["unbounded", "current"] }.':
    'It takes two bounds: window: { documents: ["unbounded", "current"] }.',
  'Separa los pasos: cada uno va en sus propias llaves.':
    'Split the stages: each one goes in its own braces.',
  '$unwind lleva el nombre de una lista, con $ al principio':
    '$unwind takes the name of a list, starting with $',
  'Se escribe $unwind: "$productos".': 'It is written $unwind: "$products".',
  'El orden de {campo} es 1 o -1': 'The order of {campo} is 1 or -1',
  '1 es de menor a mayor, y -1 de mayor a menor.': '1 is ascending, and -1 is descending.',
  '$project no puede dejar unos campos y quitar otros':
    '$project cannot keep some fields and drop others',
  'Deja solo los que quieres con 1, o quita los que sobran con 0. Solo _id se puede mezclar.':
    'Keep only the ones you want with 1, or drop the extra ones with 0. Only _id can be mixed.',
};
