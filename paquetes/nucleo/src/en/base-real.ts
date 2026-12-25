/** Las frases de leer una base real y de su script de cambios, y su inglés. */
export const baseReal = {
  '{lugar} tiene {detalles}, que Esquemia no guarda.':
    '{lugar} has {detalles}, which Esquemia does not keep.',
  '{nombre} no tiene validador: solo se dibujan los campos de sus índices.':
    '{nombre} has no validator: only the fields in its indexes are drawn.',
  'Hay caracteres que no se admiten.': 'Some characters are not allowed.',
  'Escribe un nombre para la conexión.': 'Enter a name for the connection.',
  'Escribe solo el nombre o la dirección del servidor.':
    'Enter only the name or address of the server.',
  'El puerto va de 1 a 65535.': 'The port goes from 1 to 65535.',
  'Escribe el nombre de la base.': 'Enter the name of the database.',
  'El certificado debe estar en formato PEM.': 'The certificate must be in PEM format.',
  'Cada línea debe ser un servidor, como db.ejemplo.com o 10.0.0.0/24.':
    'Each line must be a server, such as db.example.com or 10.0.0.0/24.',
  'Esa base no tiene el esquema {esquema}.': 'That database does not have the schema {esquema}.',
  'La base es demasiado grande: se leen hasta {maximo} tablas.':
    'The database is too large: up to {maximo} tables are read.',
  'Ese servidor no acepta conexiones cifradas. Actívalas en él, o elige «Sin cifrar».':
    'That server does not accept encrypted connections. Turn them on there, or choose “Not encrypted”.',
  'Ese servidor solo acepta conexiones cifradas. Elige una opción con cifrado.':
    'That server only accepts encrypted connections. Choose an option with encryption.',
  'El certificado del servidor no es de confianza. Agrega el de quien lo firmó, o elige cifrar sin comprobarlo.':
    'The server’s certificate is not trusted. Add the one from whoever signed it, or choose to encrypt without checking it.',
  'El usuario o la contraseña no son correctos.': 'The user or the password is not correct.',
  'El usuario, la contraseña o el nombre de la base no son correctos.':
    'The user, the password or the database name is not correct.',
  'Ese servidor no tiene la base {base}.': 'That server does not have the database {base}.',
  'La cuenta no tiene permiso para ver la estructura de esa base.':
    'The account is not allowed to see the structure of that database.',
  '{servidor}:{puerto} no responde. Revisa que sea ese y que acepte conexiones desde el servidor de Esquemia.':
    '{servidor}:{puerto} does not respond. Check that it is the right one and that it accepts connections from the Esquemia server.',
  'La base contestó con un error: {mensaje}': 'The database replied with an error: {mensaje}',
  'Quien administra Esquemia no ha permitido conectarse a {servidor}:{puerto}. Pídele que lo agregue a la lista de servidores.':
    'Your Esquemia administrator has not allowed connections to {servidor}:{puerto}. Ask them to add it to the list of servers.',
  'No se encontró el servidor {servidor}. Revisa el nombre.':
    'The server {servidor} was not found. Check the name.',
  '«{servidor}» no es un servidor, como db.ejemplo.com o 10.0.0.0/24.':
    '“{servidor}” is not a server, such as db.example.com or 10.0.0.0/24.',
  'Quien administra Esquemia no ha activado las conexiones.':
    'Your Esquemia administrator has not turned on connections.',
  'Ya tienes demasiadas conexiones. Borra alguna.':
    'You already have too many connections. Delete one.',
  'Esa conexión es de otro motor que el diagrama.':
    'That connection is for a different engine than the diagram.',
  'Escribe la contraseña de la base.': 'Enter the database password.',
  'Ya se está leyendo una base. Espera a que termine.':
    'A database is already being read. Wait for it to finish.',
  'Hay varias bases leyéndose. Vuelve a intentarlo en un momento.':
    'Several databases are being read. Try again in a moment.',
  'La base tardó demasiado en contestar. Vuelve a intentarlo.':
    'The database took too long to reply. Try again.',
  sí: 'yes',
  nombre: 'name',
  tipo: 'type',
  valores: 'values',
  obligatorio: 'required',
  'no se repite': 'unique',
  'acepta null': 'accepts null',
  patrón: 'pattern',
  elementos: 'items',
  'sin repetir elementos': 'unique items',
  'valor por defecto': 'default value',
  'se numera solo': 'auto-increment',
  'se actualiza solo': 'updates itself',
  comentario: 'comment',
  campos: 'fields',
  'solo donde': 'only where',
  clase: 'kind',
  texto: 'text',
  'de mayor a menor': 'descending',
  caduca: 'expires after',
  idioma: 'language',
  'al borrar': 'on delete',
  'al cambiar': 'on update',
  'otros campos': 'other fields',
  'lo que no cumple': 'invalid documents',
  'se guarda': 'are saved',
  'se rechaza': 'are rejected',
  'clave primaria': 'primary key',
  condición: 'condition',
  'No se sabe cómo se llama en la base {que} de {tabla}. Lee la base real para que el script lo pueda cambiar.':
    'The database name of {que} in {tabla} is unknown. Read the real database so the script can change it.',
  'Se quita la relación de {tabla} hacia {destino}, porque estorba para hacer otro cambio. {tabla} ya no está en el diagrama, y no se vuelve a poner.':
    'The relationship from {tabla} to {destino} is removed, because it gets in the way of another change. {tabla} is no longer in the diagram, so it is not added back.',
  '{campo} es obligatorio y no tiene valor por defecto: las filas que ya existen quedarán con 0, un texto vacío o algo parecido.':
    '{campo} is required and has no default value: existing rows will get 0, an empty text or something similar.',
  '{campo} es obligatorio y no tiene valor por defecto: el script falla si {tabla} ya tiene filas. Ponle un valor por defecto, o déjalo opcional y llénalo antes.':
    '{campo} is required and has no default value: the script fails if {tabla} already has rows. Give it a default value, or leave it optional and fill it in first.',
  '{campo} pasa a ser obligatorio: falla si hay filas sin valor.':
    '{campo} becomes required: it fails if there are rows without a value.',
  '{tabla} ({campos}) deja de poder repetirse: falla si ya hay valores repetidos.':
    '{tabla} ({campos}) can no longer repeat: it fails if there are already repeated values.',
  '{tabla} tiene una condición nueva: falla si alguna fila no la cumple ({expresion}).':
    '{tabla} has a new condition: it fails if any row does not meet it ({expresion}).',
  'La relación de {tabla} hacia {destino} es nueva: falla si alguna fila apunta a algo que no existe.':
    'The relationship from {tabla} to {destino} is new: it fails if any row points to something that does not exist.',
  '{campo} deja de admitir {valores}: falla si alguna fila los usa.':
    '{campo} no longer allows {valores}: it fails if any row uses them.',
  '{campo} cambia de tipo: revisa que sus valores quepan en el nuevo.':
    '{campo} changes type: check that its values fit in the new one.',
  '{campo} lo calcula la base. El script no lo cambia: hazlo a mano.':
    '{campo} is computed by the database. The script does not change it: do it by hand.',
  '{campo} lo calcula la base a partir de otros campos. Si usa alguno de los que cambian, el script puede fallar.':
    '{campo} is computed by the database from other fields. If it uses one of those that change, the script may fail.',
  '{campo} cambia de una forma que la base no admite en un campo que ya existe: el script copia sus valores a uno nuevo, y deja el anterior como {nombre} hasta que lo borres.':
    '{campo} changes in a way the database does not allow on an existing field: the script copies its values to a new one, and keeps the old one as {nombre} until you delete it.',
  '{campo} empieza a numerarse solo, y {motor} no lo permite en un campo que ya existe: el script no lo cambia.':
    '{campo} becomes auto-increment, and {motor} does not allow that on an existing field: the script does not change it.',
  'El índice {indice} vuelve sin {detalle}, que Esquemia no guarda.':
    'The index {indice} comes back without {detalle}, which Esquemia does not keep.',
  'La base tiene vistas, funciones o triggers que Esquemia no dibuja ({nombres}). Revisa si usan algo de lo que cambia.':
    'The database has views, functions or triggers that Esquemia does not draw ({nombres}). Check whether they use anything that changes.',
  '{campo} ya no está en el diagrama, pero en la base sigue siendo obligatorio: hasta que lo borres, no se podrán agregar filas sin él.':
    '{campo} is no longer in the diagram, but it is still required in the database: until you delete it, no rows can be added without it.',
  'Esta versión de MySQL acepta las condiciones (CHECK), pero no las guarda: no se comparan.':
    'This MySQL version accepts conditions (CHECK) but does not store them: they are not compared.',
  'Al copiar los valores se ejecutan los triggers que {tabla} tenga y Esquemia no dibuje.':
    'Copying the values fires any triggers on {tabla} that Esquemia does not draw.',
  'SQLite no puede cambiar {tabla} en su sitio: el script crea una nueva, copia las filas y deja la anterior como {nombre} hasta que la borres. Lo que Esquemia no dibuja de sus campos no pasa a la nueva.':
    'SQLite cannot change {tabla} in place: the script creates a new one, copies the rows and keeps the old one as {nombre} until you delete it. Whatever Esquemia does not draw about its fields is not carried over.',
  '{tabla} tiene índices o triggers que Esquemia no dibuja, y el script les cambia los nombres nuevos: revísalos.':
    '{tabla} has indexes or triggers that Esquemia does not draw, and the script updates the new names in them: check them.',
  'Con el programa sqlite3, úsalo con -bail para que pare si algo falla.':
    'With the sqlite3 program, use -bail so it stops if something fails.',
  'Para borrar un campo hace falta SQLite 3.35 o posterior.':
    'Deleting a field needs SQLite 3.35 or later.',
  'Si esto muestra algo, hay filas que apuntan a otras que no existen:':
    'If this shows anything, some rows point to others that do not exist:',
  'Paso {n} de {total}': 'Step {n} of {total}',
  'Cada paso queda guardado apenas termina: si uno falla, corrige lo que diga y sigue desde ahí.':
    'Each step is saved as soon as it ends: if one fails, fix what it says and continue from there.',
  '{campo} solo va a admitir lo que permite su tipo: falla si alguna fila tiene otra cosa.':
    '{campo} will only allow what its type permits: it fails if any row has something else.',
  'Cambios para {base}': 'Changes for {base}',
  'Revisa este script y prueba primero en una copia de la base.':
    'Review this script and try it first on a copy of the database.',
  'Lo que borra datos va al final, comentado: actívalo solo si estás seguro.':
    'What deletes data is at the end, commented out: enable it only if you are sure.',
  'Esto borra datos y no se puede deshacer:': 'This deletes data and cannot be undone:',
  'una condición': 'a condition',
  'un trigger': 'a trigger',
  'un índice': 'an index',
  'La base tiene vistas o índices que Esquemia no dibuja ({nombres}). Revisa si usan algo de lo que cambia.':
    'The database has views or indexes that Esquemia does not draw ({nombres}). Check whether they use anything that changes.',
  'Es para mongosh, conectado al servidor donde está la base.':
    'Run it with mongosh, connected to the server that holds the database.',
  'Con el índice {indice}, MongoDB borra por su cuenta los documentos de {coleccion} que ya caducaron. Por eso está al final, comentado.':
    'With the index {indice}, MongoDB deletes the expired documents in {coleccion} on its own. That is why it is at the end, commented out.',
  '{campo} cambia de objeto. El script no mueve sus valores: hazlo a mano.':
    '{campo} moves to another object. The script does not move its values: do it by hand.',
  '{campo} pasa a llamarse {nombre}: el script modifica todos los documentos que lo tienen, menos los que ya tengan los dos.':
    '{campo} is now called {nombre}: the script changes every document that has it, except those that already have both.',
  '{coleccion} no tenía validador, y el script le pone uno.':
    '{coleccion} had no validator, and the script adds one.',
  'El validador de {coleccion} queda sin {detalle}, que Esquemia no guarda.':
    'The validator of {coleccion} loses {detalle}, which Esquemia does not store.',
  '{coleccion} cambia sus reglas. Los documentos guardados no se revisan, pero los que no las cumplan ya no se podrán modificar. Después de ejecutar el script, esto los cuenta:':
    '{coleccion} changes its rules. Stored documents are not checked, but the ones that break them can no longer be modified. After running the script, this counts them:',
  '{coleccion} cambia sus reglas. Los documentos guardados no se revisan, pero los que no las cumplan ya no se podrán modificar. Esto los cuenta:':
    '{coleccion} changes its rules. Stored documents are not checked, but the ones that break them can no longer be modified. This counts them:',
  'Si tu base es anterior a MySQL 8.0.16, quita del script los DROP CHECK: esas versiones no guardan las condiciones.':
    'If your database is older than MySQL 8.0.16, remove the DROP CHECK lines from the script: those versions do not store the conditions.',
  'Ese archivo está dañado, o no es una base de SQLite.':
    'That file is damaged, or it is not a SQLite database.',
  'Ese archivo no es una base de SQLite, o está cifrado.':
    'That file is not a SQLite database, or it is encrypted.',
  'una-contraseña-larga': 'a-long-password',
} as const;
