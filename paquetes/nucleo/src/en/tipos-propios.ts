/** Los tipos propios y la herencia de PostgreSQL. */
export const tiposPropios = {
  'debe ser una hora como 08:30:00-06:00': 'must be a time like 08:30:00-06:00',
  'Quedan con su valor por defecto': 'They get their default value',
  'El tipo {nombre}': 'The type {nombre}',
  'Un tipo {problema}.': 'A type {problema}.',
  'Hay más de un tipo llamado {nombre}.': 'There is more than one type named {nombre}.',
  '{lugar} se llama como una tabla, y PostgreSQL no lo admite.':
    '{lugar} has the same name as a table, and PostgreSQL does not allow it.',
  '{lugar} se llama como uno que PostgreSQL ya tiene.':
    '{lugar} has the same name as one PostgreSQL already has.',
  '{lugar} tiene repetido el valor {valor}.': '{lugar} has the value {valor} more than once.',
  'tiene que partir de un tipo de PostgreSQL': 'must start from a PostgreSQL type',
  'tiene más de un campo llamado {nombre}': 'has more than one field named {nombre}',
  'tiene un campo que {enNombre}': 'has a field that {enNombre}',
  'usa {valor}, y solo puede mirar su propio valor':
    'uses {valor}, and it can only look at its own value',
  'usa {otro}: en su regla, el valor se llama VALUE':
    'uses {otro}: in its rule, the value is called VALUE',
  'Los tipos vector, halfvec y sparsevec son de pgvector, que tiene que estar instalado en tu servidor.':
    'The types vector, halfvec and sparsevec belong to pgvector, which must be installed on your server.',
  '{tabla} hereda dos campos llamados {nombre} con tipos distintos, y PostgreSQL no lo admite.':
    '{tabla} inherits two fields named {nombre} with different types, and PostgreSQL does not allow it.',
  '{tabla} tiene una condición llamada {nombre}, igual que otra distinta que hereda de {madre}, y PostgreSQL no lo admite.':
    '{tabla} has a condition named {nombre}, the same as a different one it inherits from {madre}, and PostgreSQL does not allow it.',
  '{tabla} hereda los campos de {madre}, pero no su relación con {destino}: PostgreSQL no hereda las claves foráneas.':
    '{tabla} inherits the fields of {madre}, but not its relationship with {destino}: PostgreSQL does not inherit foreign keys.',
  'Repetir la relación aquí': 'Repeat the relationship here',
  '{origen} apunta a {destino}, pero PostgreSQL solo acepta las filas de {destino}, y no las de las tablas que heredan de ella.':
    '{origen} points to {destino}, but PostgreSQL only accepts the rows of {destino}, not those of the tables that inherit from it.',
  '{tabla}.{campo} no tiene valor por defecto: SET DEFAULT lo dejará vacío.':
    '{tabla}.{campo} has no default value: SET DEFAULT will leave it empty.',
  '{tabla}.{campo} es obligatorio y no tiene valor por defecto: SET DEFAULT dará un error.':
    '{tabla}.{campo} is required and has no default value: SET DEFAULT will fail.',
  'no tiene campos': 'has no fields',
  'el tipo {escrito} no lo crea el script. Queda como uno que ya está en tu base':
    'the script does not create the type {escrito}. It stays as one that is already in your database',
  'su valor por defecto y su NOT NULL no se importan: van en cada campo':
    'its default value and its NOT NULL are not imported: they go in each field',
  'El tipo {nombre} tiene una regla nueva: falla si algún valor guardado no la cumple.':
    'The type {nombre} has a new rule: it fails if any stored value does not meet it.',
  'La base de prueba no tiene {tipos}: en su lugar se usó un texto.':
    'The test database does not have {tipos}: text was used instead.',
  'hereda de': 'inherits from',
  regla: 'rule',
  'parte de': 'starts from',
  Tipos: 'Types',
  'Nuevo tipo': 'New type',
  'Tus tipos': 'Your types',
  tipos: 'types',
  Formas: 'Shapes',
  Extensiones: 'Extensions',
  'Lista de valores': 'List of values',
  'Pendiente, pagado, enviado…': 'Pending, paid, shipped…',
  'Grupo de campos': 'Group of fields',
  'Calle, ciudad y código, juntos en uno': 'Street, city and code, together in one',
  'Tipo con regla': 'Type with a rule',
  'Un texto que siempre debe ser un correo': 'A text that must always be an email',
  'Otro tipo': 'Another type',
  'Uno que ya existe en tu base': 'One that already exists in your database',
  otro: 'other',
  'Nombre del tipo': 'Type name',
  'Borrar tipo': 'Delete type',
  'Cambia antes los campos que lo usan': 'Change the fields that use it first',
  'Tipo del que parte': 'Starting type',
  'Regla que debe cumplir': 'Rule it must meet',
  'Escribe VALUE donde va el valor.': 'Write VALUE where the value goes.',
  'Lo que lleva entre paréntesis (opcional)': 'What goes in parentheses (optional)',
  'Escribe el nombre como está en tu base. Esquemia lo usa y no lo crea.':
    'Write the name as it is in your database. Esquemia uses it and does not create it.',
  'Lo usan ({n})': 'Used by ({n})',
  'Elígelo como tipo de cualquier campo.': 'Choose it as the type of any field.',
  'Campos que lleva dentro': 'Fields inside it',
  'Guarda varios valores': 'Holds several values',
  'Las tablas heredan demasiados campos en total. Quita alguna herencia.':
    'The tables inherit too many fields in total. Remove some inheritance.',
  'Hereda de': 'Inherits from',
  'Otra tabla…': 'Another table…',
  'Dejar de heredar de {nombre}': 'Stop inheriting from {nombre}',
  '{campo} tiene otro tipo en {madre}. Para heredar de ella, tiene que ser el mismo.':
    '{campo} has a different type in {madre}. To inherit from it, it must be the same.',
  'Campos que recibe de {tablas}': 'Fields it gets from {tablas}',
  'Campos propios': 'Its own fields',
  'Se cambian en la tabla de la que vienen. PostgreSQL no hereda las claves: Esquemia repite aquí la clave primaria.':
    'They are changed in the table they come from. PostgreSQL does not inherit keys: Esquemia repeats the primary key here.',
  'Herencia entre tablas': 'Inheritance between tables',
  'Poner su valor por defecto': 'Set its default value',
  'Usar SET NULL': 'Use SET NULL',
  'tipo propio': 'custom type',
  'tipos propios': 'custom types',
  'Tipos propios': 'Custom types',
  'Heredado de {tabla}': 'Inherited from {tabla}',
  'Hereda de {tablas}: sus filas también aparecen al consultar ahí':
    'Inherits from {tablas}: its rows also show up when you query there',
  'Se guarda como {tipo}': 'Stored as {tipo}',
  'Ya está en la base: Esquemia no lo crea':
    'It is already in the database: Esquemia does not create it',
};
