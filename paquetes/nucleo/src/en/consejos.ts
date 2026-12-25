export const consejos = {
  'Índices que perdieron un campo': 'Indexes that lost a field',
  'Se pensaron para buscar por todos sus campos. Con los que quedan, quizá ya no sirven.':
    'They were meant for searching by all their fields. With the ones left, they may no longer help.',
  'Relaciones sin índice en la base': 'Relationships without an index in the database',
  'Buscar por ese campo, o borrar en la otra tabla, obliga a recorrer la tabla entera.':
    'Searching by that field, or deleting from the other table, has to go through the whole table.',
  'Índices incluidos en otro': 'Indexes included in another one',
  'El otro índice empieza por los mismos campos, así que ya sirve para esas búsquedas. Dos ocupan más y hacen más lento guardar.':
    'The other index starts with the same fields, so it already works for those searches. Two take more space and make saving slower.',
  'Índices solo de un sí o no': 'Indexes on just a yes or no',
  'Casi nunca ayudan: cada valor suele estar en muchas filas, y la base prefiere recorrerlas todas.':
    'They almost never help: each value is usually in many rows, and the database prefers to go through all of them.',
  'Dinero en números aproximados': 'Money in approximate numbers',
  'Los números aproximados pierden centavos al sumar.':
    'Approximate numbers lose cents when added up.',
  'Fecha y hora sin zona': 'Date and time without a time zone',
  'No dicen a qué momento exacto se refieren. Al cambiarlas en una base con datos, PostgreSQL entiende las horas en la zona de la conexión: revísalo antes.':
    'They do not say which exact moment they refer to. When you change them in a database with data, PostgreSQL reads the times in the time zone of the connection: check it first.',
  'Tablas sin ninguna relación': 'Tables without any relationship',
  'Puede que falte una. Si es así a propósito, como un registro de eventos, cállalo.':
    'One may be missing. If it is on purpose, such as an event log, mute it.',
  'la clave primaria': 'the primary key',
  'Quitar el índice': 'Remove the index',
  'Agregar el índice': 'Add the index',
  'Cambiar a {tipo}': 'Change to {tipo}',
  '{lugar} también usaba {antes} y queda solo con {ahora}.':
    '{lugar} also used {antes} and is left with only {ahora}.',
  '{lugar} ({campos}) está al comienzo de {otro} ({suyos}).':
    '{lugar} ({campos}) is the beginning of {otro} ({suyos}).',
  '{lugar} solo tiene {campos}.': '{lugar} only has {campos}.',
  '{tabla} no tiene índice por {campos}.': '{tabla} has no index on {campos}.',
  '{lugar} es {tipo}.': '{lugar} is {tipo}.',
  '{tabla} no se relaciona con ninguna otra.': '{tabla} is not related to any other.',
  'Consejos de diseño': 'Design tips',
  'No hacen fallar el script. Cada quien decide si le sirven.':
    'They do not make the script fail. You decide whether they help.',
  'No avisar más': 'Mute',
  'No avisar más: {mensaje}': 'Mute: {mensaje}',
  'No avisar de ninguno': 'Mute all',
  'Un consejo callado.': 'One muted tip.',
  '{n} consejos callados.': '{n} muted tips.',
  'Volver a mostrar': 'Show again',
};
