/** Ensayar un script de cambios y deshacerlo. */
export const ensayo = {
  'No se pudo copiar un nombre de tu base: {mensaje}':
    'A name from your database could not be copied: {mensaje}',
  'Algunas filas inventadas no cumplen las reglas de {tablas}, y no se pusieron.':
    'Some made-up rows do not follow the rules of {tablas}, and were left out.',
  'Se ensayó sin lo que tu base tiene y Esquemia no dibuja: {nombres}.':
    'It was rehearsed without what your database has and Esquemia does not draw: {nombres}.',
  'Se cortó a los {n} segundos: es demasiado para ensayarlo de una vez.':
    'It was stopped after {n} seconds: that is too much to rehearse in one go.',
  'No puedes ensayar en este proyecto.': 'You cannot rehearse in this project.',
  'No se encontró la condición {condicion} de {tabla}.':
    'The condition {condicion} of {tabla} was not found.',
  '«{valor}» no se puede convertir a {tipo}': '“{valor}” cannot be converted to {tipo}',
  '«{valor}» ya no se admite': '“{valor}” is no longer allowed',
  'Hay valores que no se pueden convertir al tipo nuevo':
    'Some values cannot be converted to the new type',
  'Hay valores que no caben en el tipo nuevo': 'Some values do not fit the new type',
  'Un campo pasa a ser obligatorio, y hay filas sin valor':
    'A column becomes required, and some rows have no value',
  'Hay valores repetidos en algo que ya no se puede repetir':
    'There are repeated values in something that must now be unique',
  'Hay filas que no cumplen una condición nueva': 'Some rows do not meet a new condition',
  'Hay filas que apuntan a otras que no existen': 'Some rows point to others that do not exist',
  'Ya hay algo con ese nombre': 'Something with that name already exists',
  'Lo ejecuta en una base que se borra al terminar, y lo deshace':
    'Runs it in a database that is deleted afterwards, and undoes it',
  Ensayar: 'Rehearse',
  'Ensayar otra vez': 'Rehearse again',
  Ensayo: 'Rehearsal',
  'Ensayando…': 'Rehearsing…',
  'Copiar tu estructura': 'Copy your structure',
  'Ejecutar los cambios': 'Run the changes',
  'Comparar con el diagrama': 'Compare with the diagram',
  'Deshacer los cambios': 'Undo the changes',
  'Tablas: {tablas}. Filas inventadas: {filas}': 'Tables: {tablas}. Made-up rows: {filas}',
  '1 sentencia': '1 statement',
  '{n} sentencias': '{n} statements',
  'No quedó igual: {nombres}': 'Not the same: {nombres}',
  'Quedó igual': 'It matches',
  'No volvió a quedar igual: {nombres}': 'Did not go back to how it was: {nombres}',
  'Quedó como estaba antes': 'Back to how it was',
  'Se detuvo en la línea {n}': 'Stopped at line {n}',
  'No se pudo': 'It could not be done',
  'No llegó a hacerse': 'Not reached',
  'El script cambió desde que se ensayó. Ensáyalo otra vez.':
    'The script has changed since it was rehearsed. Rehearse it again.',
  'No se pudo ensayar': 'It could not be rehearsed',
  'El script falla': 'The script fails',
  'Funciona, pero no deja todo como en el diagrama':
    'It works, but not everything ends up as in the diagram',
  'Funciona, pero no se puede deshacer del todo': 'It works, but it cannot be fully undone',
  'Funciona, y se puede deshacer': 'It works, and it can be undone',
  'Pasó con una fila inventada. Si en tu base hay filas así, fallará igual: revísalas antes, o cambia el diagrama.':
    'It happened with a made-up row. If your database has rows like it, it will fail too: check them first, or change the diagram.',
  'Al fallar, {motor} deja todo como estaba.':
    'When it fails, {motor} leaves everything as it was.',
  '{motor} no deshace solo lo que ya se hizo: si falla a la mitad, los pasos de antes quedan hechos.':
    '{motor} does not undo what was already done: if it fails halfway, the earlier steps stay done.',
  'Sigue pendiente lo que va comentado al final, que borra datos: {nombres}. Esa parte no se ensayó.':
    'What is commented out at the end, which deletes data, is still pending: {nombres}. That part was not rehearsed.',
  'Se probó en una base de {motor} que ya se borró, nunca en la tuya. Con filas inventadas no se ve cuánto tardará, ni si algún dato tuyo no cabe.':
    'It was tried in a {motor} database that has already been deleted, never in yours. Made-up rows do not show how long it will take, or whether some of your data does not fit.',
  Deshacerlos: 'Undo them',
  'Primero tiene que funcionar': 'It has to work first',
  'deshacer cambios': 'undo changes',
  'Deja {origen} como estaba antes de los cambios. Quitar lo nuevo borra lo que ya se haya guardado ahí: por eso esa parte va comentada, al final. No sirve si ya ejecutaste la parte comentada de los cambios.':
    'Leaves {origen} as it was before the changes. Removing what is new deletes whatever has already been saved there, so that part is commented out at the end. It does not work if you already ran the commented part of the changes.',
  'Al terminar el ensayo, aquí sale el script para deshacerlos.':
    'When the rehearsal ends, the script to undo them appears here.',
  'No hay nada que deshacer.': 'There is nothing to undo.',
  'El script para deshacer los cambios sale del ensayo, ya probado. Toca «Ensayar».':
    'The script to undo the changes comes from the rehearsal, already tested. Press “Rehearse”.',
  'Pruébalo en una base que se borra al terminar, antes de aprobarlo.':
    'Try it in a database that is deleted afterwards, before approving it.',
  'Descargar el que los deshace': 'Download the one that undoes them',
  'Nadie ha ensayado este script': 'Nobody has rehearsed this script',
  'Lo ensayó {nombre}, {cuando}, pero algo cambió desde entonces':
    'Rehearsed by {nombre}, {cuando}, but something has changed since',
  'Ensayado por {nombre}, {cuando}': 'Rehearsed by {nombre}, {cuando}',
  'Falló al ensayarlo {nombre}, {cuando}': 'It failed when {nombre} rehearsed it, {cuando}',
};
