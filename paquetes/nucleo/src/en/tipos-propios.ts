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
  'Usar SET NULL': 'Use SET NULL',
};
