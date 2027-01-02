/** Las frases de `paquetes/nucleo`, y su inglés. */
export const nucleo = {
  'Usa como máximo {maximo} caracteres.': 'Use {maximo} characters at most.',
  'Escribe tu correo.': 'Enter your email.',
  'Ese correo es demasiado largo.': 'That email is too long.',
  'Escribe un correo válido, como ana@ejemplo.com.':
    'Enter a valid email, such as ana@example.com.',
  'Escribe una contraseña.': 'Enter a password.',
  'Usa al menos {minimo} caracteres.': 'Use at least {minimo} characters.',
  'Escribe tu contraseña.': 'Enter your password.',
  'La contraseña no es correcta.': 'The password is not correct.',
  'El enlace no es válido.': 'The link is not valid.',
  'El diagrama tiene referencias que no existen.': 'The diagram has references that do not exist.',
  'Otra restricción o una tabla ya se llama {nombre}, y en {motor} no se pueden repetir.':
    'Another constraint or a table is already called {nombre}, and {motor} does not allow repeats.',
  'SET DEFAULT queda como {accion}, porque Esquemia no lo tiene.':
    'SET DEFAULT becomes {accion}, because Esquemia does not have it.',
  '{tabla}: {nombre} puede llegar a {bytes} bytes, y SQL Server rechaza las filas que pasen de {maximo}.':
    '{tabla}: {nombre} can reach {bytes} bytes, and SQL Server rejects rows over {maximo}.',
  '{tabla} no cabe en una fila de {maximo} bytes: usa nvarchar o varchar en vez de nchar o char.':
    '{tabla} does not fit in a {maximo}-byte row: use nvarchar or varchar instead of nchar or char.',
  '{origen} → {destino}: SQL Server no admite que un mismo cambio llegue a una tabla por dos caminos, ni que vuelva a la tabla donde empezó.':
    '{origen} → {destino}: SQL Server does not allow a change to reach a table through two paths, or to come back to the table where it started.',
  'Usar NO ACTION en esta relación': 'Use NO ACTION in this relationship',
  '{tabla}: el filtro del índice {nombre} no puede usar {campo}, que es {tipo}.':
    '{tabla}: the filter of index {nombre} cannot use {campo}, which is {tipo}.',
  '{tabla} tiene más de un autoincremento, y {motor} admite uno: {campos}.':
    '{tabla} has more than one auto-increment, and {motor} allows one: {campos}.',
  '{nombre} tiene una relación de un campo con él mismo.':
    '{nombre} has a relationship from a field to itself.',
  'Antes de {motor} {version}, solo el primer TIMESTAMP obligatorio de una tabla puede ir sin valor por defecto: {campos}.':
    'Before {motor} {version}, only the first required TIMESTAMP of a table can go without a default value: {campos}.',
  '{tabla}.{campo} no puede actualizarse sola: en un disparador de SQL Server, {tabla} son las filas que cambiaron.':
    '{tabla}.{campo} cannot update itself: in a SQL Server trigger, {tabla} means the rows that changed.',
  '{tabla}.{campo} no puede actualizarse sola: Oracle no admite disparadores en una tabla que se llama como el tipo de uno de sus campos.':
    '{tabla}.{campo} cannot update itself: Oracle does not allow triggers on a table named after the type of one of its columns.',
  '{origen} → {destino}: ya hay otra relación con los mismos campos.':
    '{origen} → {destino}: there is already another relationship with the same fields.',
  '{tabla}: la restricción {nombre} no puede empezar con #.':
    '{tabla}: the constraint {nombre} cannot start with #.',
  '{tabla}: {nombre} ocupa siempre {bytes} bytes, y {motor} admite hasta {maximo}.':
    '{tabla}: {nombre} always takes {bytes} bytes, and {motor} allows up to {maximo}.',
  '{tabla} empieza con #, y sería una tabla temporal.':
    '{tabla} starts with #, so it would be a temporary table.',
  'Quitar el #': 'Remove the #',
  '{tabla}.{campo} se actualiza sola, y para eso la tabla necesita una clave primaria.':
    '{tabla}.{campo} updates itself, and for that the table needs a primary key.',
  '{tabla}.{campo}: como otra tabla apunta a él, SQL Server solo deja una fila sin valor.':
    '{tabla}.{campo}: because another table points to it, SQL Server only allows one row without a value.',
  'Hacerlo obligatorio': 'Make it required',
  'datetime empieza en 1753': 'datetime starts in 1753',
  'el tipo {escrito} no está en Esquemia, y queda como {queda}':
    'the type {escrito} is not in Esquemia, so it becomes {queda}',
  'su numeración empieza en 1, y no en IDENTITY({inicio})':
    'its numbering starts at 1, not at IDENTITY({inicio})',
  'sus campos quedan sin {nombre}': 'its fields lose {nombre}',
  'sus campos únicos pasan a aceptar varias filas sin valor':
    'its unique fields now accept several rows without a value',
  'usa {usado}, que ahí se escribe {escrito}':
    'uses {usado}, which must be written {escrito} there',
  '{tabla}: {nombre} puede llegar a {bytes} bytes, y Oracle admite hasta {maximo}.':
    '{tabla}: {nombre} can reach {bytes} bytes, and Oracle allows up to {maximo}.',
  '{tabla}.{campo}: para Oracle un texto vacío es lo mismo que NULL, y el campo es obligatorio.':
    '{tabla}.{campo}: for Oracle an empty text is the same as NULL, and the field is required.',
  '{tabla}.{campo}: para Oracle un texto vacío es lo mismo que NULL, y no puede ser uno de sus valores.':
    '{tabla}.{campo}: for Oracle an empty text is the same as NULL, and it cannot be one of its values.',
  'Quitarlo de la lista': 'Remove it from the list',
  'su numeración empieza en 1, y no en {inicio}': 'its numbering starts at 1, not at {inicio}',
  paquete: 'package',
  paquetes: 'packages',
  'Falta algo al final': 'Something is missing at the end',
  'Falta un nombre': 'A name is missing',
  'Falta un paréntesis': 'A parenthesis is missing',
  'Hay un paréntesis sin cerrar': 'There is an unclosed parenthesis',
  'Hay un comentario sin cerrar': 'There is an unclosed comment',
  'Hay una comilla sin cerrar': 'There is an unclosed quote',
  'Falta el {dolares} que cierra': 'The closing {dolares} is missing',
  'el tipo {escrito} no está en Esquemia, y queda como VARCHAR(255)':
    'the type {escrito} is not in Esquemia, so it becomes VARCHAR(255)',
  '{tipo}({parametros}) queda como {tipo2}, sin decir cuántas cifras muestra':
    '{tipo}({parametros}) becomes {tipo2}, without saying how many digits it shows',
  '{tipo} queda sin UNSIGNED, que Esquemia solo ofrece en enteros':
    '{tipo} loses UNSIGNED, which Esquemia only offers for integers',
  'no se importa que guarde su historial': 'keeping its history is not imported',
  ', sin sus condiciones': ', without its conditions',
  'Los campos del dominio {nombre} quedan como {tipo}{resto}.':
    'The fields of the domain {nombre} become {tipo}{resto}.',
  'sus campos quedan sin COLLATE {nombre}': 'their fields lose COLLATE {nombre}',
  '{mensaje}{resto}. Esa parte no se importa.': '{mensaje}{resto}. That part is not imported.',
  ' en {donde}': ' in {donde}',
  '{nombre} es una tabla temporal, y no se importa.':
    '{nombre} is a temporary table, so it is not imported.',
  'Falta la tabla del índice': 'The table of the index is missing',
  '{nombre} aparece más de una vez en el script. Queda la primera.':
    '{nombre} appears more than once in the script. The first one is kept.',
  '{nombre} ya está en el diagrama, y no se cambia.':
    '{nombre} is already in the diagram, so it is not changed.',
  '{nombre} copia a otra tabla o consulta, y no se importa.':
    '{nombre} copies another table or query, so it is not imported.',
  'sus particiones no se importan': 'their partitions are not imported',
  'no se importa lo que hereda de {valor}': 'what they inherit from {valor} is not imported',
  '{valor} pasa a InnoDB': '{valor} becomes InnoDB',
  'El script cambia {nombre}, pero no la crea.':
    'The script changes {nombre}, but does not create it.',
  'Se cambia un campo que no existe': 'A field that does not exist is changed',
  'es un campo calculado, y queda como uno normal':
    'it is a generated field, so it becomes a regular one',
  'no se importa «{valor}», que Esquemia no conoce':
    '“{valor}” is not imported, because Esquemia does not know it',
  'la clave primaria queda en el orden de los campos':
    'the primary key follows the order of the fields',
  'sus restricciones EXCLUDE no se importan': 'their EXCLUDE constraints are not imported',
  'no se importa lo que copia de {l} con LIKE': 'what they copy from {l} with LIKE is not imported',
  'Falta el campo {nombre}': 'The field {nombre} is missing',
  'sus índices con DESC quedan en el orden normal': 'their DESC indexes use the normal order',
  '{nombre}: el índice {nombre2}': '{nombre}: the index {nombre2}',
  '{lugar} es {especial}, y no se importa.': '{lugar} is {especial}, so it is not imported.',
  '{lugar} usa una expresión, y no se importa.':
    '{lugar} uses an expression, so it is not imported.',
  '{lugar} cubre solo el principio de un texto largo, y no se importa.':
    '{lugar} only covers the start of a long text, so it is not imported.',
  '{lugar} cubre solo el principio de un campo, y pasa a cubrirlo entero.':
    '{lugar} only covers the start of a field, and now covers all of it.',
  'sus índices no llevan los campos de INCLUDE': 'their indexes do not keep the INCLUDE fields',
  '{lugar} es de una clase que Esquemia no tiene, y no se importa.':
    '{lugar} is of a kind Esquemia does not have, so it is not imported.',
  '{nombre}: la condición {expresion} está desactivada, y no se importa.':
    '{nombre}: the condition {expresion} is disabled, so it is not imported.',
  'Falta REFERENCES': 'REFERENCES is missing',
  'sus claves foráneas dejan de ser DEFERRABLE': 'their foreign keys are no longer DEFERRABLE',
  '{nombre} apunta a {destino}': '{nombre} points to {destino}',
  '{lugar}, que no está en el script. Esa relación no se importa.':
    '{lugar}, which is not in the script. That relationship is not imported.',
  '{lugar}, pero no encontré sus campos. Esa relación no se importa.':
    '{lugar}, but its fields were not found. That relationship is not imported.',
  'Un nombre muy largo se recorta en {de}.': 'A very long name is shortened in {de}.',
  'una tabla': 'a table',
  '{lugar}: su valor por defecto es muy largo, y no se importa.':
    '{lugar}: its default value is too long, so it is not imported.',
  '{lugar}: no se importa ({parametros}…).': '{lugar}: ({parametros}…) is not imported.',
  '{lugar}: algunos de sus valores no caben, y no se importan.':
    '{lugar}: some of its values do not fit, so they are not imported.',
  '{nombre}: una condición es muy larga, y no se importa.':
    '{nombre}: a condition is too long, so it is not imported.',
  '{nombre}: solo se importan {restricciones} condiciones.':
    '{nombre}: only {restricciones} conditions are imported.',
  '{nombre}: solo se importan {indices} índices.': '{nombre}: only {indices} indexes are imported.',
  'El script usa {otras}. En el diagrama todo queda con {intercalacion}, que puedes cambiar en Script, Opciones de la base.':
    'The script uses {otras}. In the diagram everything uses {intercalacion}, which you can change in Script, Database options.',
  ' y {mas} más': ' and {mas} more',
  'La forma de comparar textos que elegiste necesita MySQL 8.0 o posterior.':
    'The way of comparing text that you chose needs MySQL 8.0 or later.',
  'Estos valores por defecto necesitan MySQL 8.0.13 o posterior: {campos}.':
    'These default values need MySQL 8.0.13 or later: {campos}.',
  'Antes de {motor} {version}, estos TIMESTAMP obligatorios toman la fecha actual si no se les da una: {campos}.':
    'Before {motor} {version}, these required TIMESTAMP fields take the current date when none is given: {campos}.',
  'El tipo UUID necesita MariaDB 10.7 o posterior: {campos}.':
    'The UUID type needs MariaDB 10.7 or later: {campos}.',
  'La forma de comparar textos que elegiste necesita MariaDB 10.10 o posterior.':
    'The way of comparing text that you chose needs MariaDB 10.10 or later.',
  'Las condiciones CHECK necesitan MySQL 8.0.16 o posterior. Las versiones anteriores las aceptan, pero no las comprueban.':
    'CHECK conditions need MySQL 8.0.16 or later. Earlier versions accept them but do not enforce them.',
  'Estos valores por defecto necesitan PostgreSQL 18 o posterior: {campos}.':
    'These default values need PostgreSQL 18 or later: {campos}.',
  'Las tablas de todos los esquemas quedan juntas: {valor}.':
    'The tables of all the schemas are put together: {valor}.',
  'Lo que el diagrama no guarda, no se importa: {cuantas}.':
    'What the diagram does not store is not imported: {cuantas}.',
  'Con esta cuenta no se sabe si la base tiene funciones, procedimientos o triggers. Si los tiene, importa un script de la base para traerlos.':
    'With this account there is no way to know whether the database has functions, procedures or triggers. If it does, import a script of the database to bring them in.',
  'La cuenta no puede ver cómo está hecho lo siguiente: {cuantas}. Para traerlo, importa un script de la base.':
    'The account cannot see how the following is made: {cuantas}. To bring it, import a script of the database.',
  '{que}: el script no trae DELIMITER y se corta antes de terminar, así que no se importa.':
    '{que}: the script has no DELIMITER and is cut before the end, so it is not imported.',
  '{que}: es demasiado largo, y no se importa.': '{que}: it is too long, and is not imported.',
  '{que} ya está en el diagrama, y no se cambia.':
    '{que} is already in the diagram, and is not changed.',
  'Un diagrama admite {maximo} vistas, funciones, procedimientos y triggers: no caben todos.':
    'A diagram allows {maximo} views, functions, procedures and triggers: they do not all fit.',
  '{nombre}.{cNombre} pasa de {tipoSql} a {tipoSql2}, como el campo al que apunta.':
    '{nombre}.{cNombre} changes from {tipoSql} to {tipoSql2}, like the field it points to.',
  'El script pasa de lo que admite un diagrama: 1000 tablas, 1000 campos por tabla y 5000 relaciones.':
    'The script is larger than a diagram allows: 1000 tables, 1000 fields per table and 5000 relationships.',
  'No se puede importar un script de {motor}': 'A {motor} script cannot be imported',
  '// Valores por defecto que debe poner tu aplicación al guardar:':
    '// Default values that your application must set when saving:',
  'lo que sea': 'anything',
  'el campo no acepta NULL': 'the field does not accept NULL',
  'la expresión no está bien cerrada': 'the expression is not properly closed',
  'debe ser un número entero': 'it must be an integer',
  'no cabe en {tipo}{resto}': 'it does not fit in {tipo}{resto}',
  'debe ser un número': 'it must be a number',
  'no cabe en {tipoSql}': 'it does not fit in {tipoSql}',
  'debe ser TRUE o FALSE': 'it must be TRUE or FALSE',
  'debe tener solo ceros y unos': 'it must contain only zeros and ones',
  'debe ser un año entre 1901 y 2155': 'it must be a year between 1901 and 2155',
  'debe ser una fecha como 2026-01-31, o CURRENT_DATE':
    'it must be a date such as 2026-01-31, or CURRENT_DATE',
  'debe ser una hora como 08:30:00, o CURRENT_TIME':
    'it must be a time such as 08:30:00, or CURRENT_TIME',
  'debe ser CURRENT_TIMESTAMP o una fecha como 2026-01-31 08:30:00':
    'it must be CURRENT_TIMESTAMP or a date such as 2026-01-31 08:30:00',
  'no es un JSON válido': 'it is not valid JSON',
  'debe ser uno de los valores permitidos': 'it must be one of the allowed values',
  'debe usar los valores permitidos, separados por comas':
    'it must use the allowed values, separated by commas',
  'este tipo solo admite una expresión entre paréntesis':
    'this type only accepts an expression in parentheses',
  Área: 'Area',
  'no cabe en {conParametros}': 'it does not fit in {conParametros}',
  'debe ser una hora como 08:30:00, o LOCALTIME':
    'it must be a time such as 08:30:00, or LOCALTIME',
  'debe ser now() o una fecha como 2026-01-31 08:30:00':
    'it must be now() or a date such as 2026-01-31 08:30:00',
  'debe ser una duración en inglés, como 30 minutes o 1 day':
    'it must be a duration such as 30 minutes or 1 day',
  'debe ser un UUID, o gen_random_uuid()': 'it must be a UUID, or gen_random_uuid()',
  'debe ser un texto sin \\, o bytes como \\x1f2e':
    'it must be a text without \\, or bytes such as \\x1f2e',
  'no tiene los bits de {tipo}({largo})': 'it does not have the bits of {tipo}({largo})',
  'debe ser una lista como {}, {uno,dos} o una expresión entre paréntesis':
    'it must be a list such as {}, {one,two} or an expression in parentheses',
  'tiene un elemento vacío': 'it has an empty element',
  'Elige un motor.': 'Choose an engine.',
  'Elige si puede editar o solo ver.': 'Choose whether they can edit or only view.',
  'no tiene nombre': 'has no name',
  'empieza o termina con un espacio': 'starts or ends with a space',
  'no puede llevar $ en su nombre': 'cannot have $ in its name',
  'no puede empezar con un punto': 'cannot start with a dot',
  'no puede empezar con system., que es de MongoDB':
    'cannot start with system., which belongs to MongoDB',
  'tiene un nombre demasiado largo': 'has a name that is too long',
  'no puede llevar puntos en su nombre': 'cannot have dots in its name',
  'no puede empezar con $': 'cannot start with $',
  'usa un nombre reservado': 'uses a reserved name',
  'no admite espacios ni los símbolos / \\ . " $ * < > : | ?':
    'does not accept spaces or the symbols / \\ . " $ * < > : | ?',
  'tiene un nombre de más de 63 letras': 'has a name longer than 63 characters',
  mínimo: 'minimum',
  máximo: 'maximum',
  'el {cual} {texto} no es un número que quepa en {tipo}':
    'the {cual} {texto} is not a number that fits in {tipo}',
  'el {cual} de letras debe ser un número entero':
    'the {cual} number of characters must be an integer',
  'la cantidad de elementos debe ser un número entero': 'the number of elements must be an integer',
  'la expresión regular no está bien escrita': 'the regular expression is not written correctly',
  'su valor por defecto es null, pero no lo acepta':
    'its default value is null, but it does not accept null',
  'su valor por defecto debe ser true o false': 'its default value must be true or false',
  'su valor por defecto, {valor}, no es un número que quepa en {tipo}':
    'its default value, {valor}, is not a number that fits in {tipo}',
  'su valor por defecto, {valor}, no está entre los permitidos':
    'its default value, {valor}, is not one of the allowed values',
  'La base de datos {enBase}.': 'The database {enBase}.',
  'No elegir la base en el script': 'Do not select the database in the script',
  'Hay más de una colección llamada {nombre}.': 'There is more than one collection named {nombre}.',
  'Llamarla {nombre}': 'Rename it to {nombre}',
  '{nombre}.{rutaCampo} apunta a campos de tipos distintos, y solo puede tener uno.':
    '{nombre}.{rutaCampo} points to fields of different types, and it can only have one.',
  'Borrar la referencia': 'Delete the reference',
  '{nombre} apunta a {destinoNombre}.{rutaCampo}, que se puede repetir.':
    '{nombre} points to {destinoNombre}.{rutaCampo}, which can repeat.',
  'Sin nombre': 'Untitled',
  'Una colección {problema}{resto}.': 'A collection {problema}{resto}.',
  '{coleccion} tiene más de un campo {rutaCampo}.':
    '{coleccion} has more than one field {rutaCampo}.',
  'Llamarlo {nombre}': 'Rename it to {nombre}',
  'sin nombre': 'unnamed',
  '{tipo} no es un tipo de MongoDB': '{tipo} is not a MongoDB type',
  'el campo {enNombre}': 'the field {enNombre}',
  'Quitar los límites': 'Remove the limits',
  'el mínimo es mayor que el máximo, así que ningún valor sirve':
    'the minimum is greater than the maximum, so no value is valid',
  'Quitar el valor por defecto': 'Remove the default value',
  'el valor {valor} está repetido': 'the value {valor} is repeated',
  'Quitar los repetidos': 'Remove the duplicates',
  'está dentro de más de {maximo} objetos': 'it is nested inside more than {maximo} objects',
  'es un objeto sin campos, así que se podrá guardar cualquier cosa dentro':
    'it is an object without fields, so anything can be stored in it',
  'es único y acepta null, pero solo un documento podrá tener null':
    'it is unique and accepts null, but only one document can have null',
  'No aceptar null': 'Do not accept null',
  'Borrar el índice': 'Delete the index',
  'hay más de un índice llamado {nombre}': 'there is more than one index named {nombre}',
  'el índice {resto}': 'the index {resto}',
  'un índice no tiene nombre': 'an index has no name',
  '{nombre} usa un nombre reservado': '{nombre} uses a reserved name',
  '{nombre} no tiene campos': '{nombre} has no fields',
  '{nombre} tiene más de {maximo} campos': '{nombre} has more than {maximo} fields',
  '{nombre} sobra, porque _id ya tiene el suyo':
    '{nombre} is not needed, because _id already has its own',
  '{nombre} no se puede crear: solo cabe un índice de texto por colección':
    '{nombre} cannot be created: a collection can only have one text index',
  '{nombre} no encontrará nada en {otroNombre}, que no es texto':
    '{nombre} will find nothing in {otroNombre}, which is not text',
  '{nombre} sobra, porque {otro} ya tiene los mismos campos':
    '{nombre} is not needed, because {otro} already has the same fields',
  '{motor} no admite {funcion} con {campo}, que es {tipo}':
    '{motor} does not support {funcion} on {campo}, which is {tipo}',
  '{motor} no puede agrupar por {campo}, que es {tipo}: quítalo o quita los resúmenes':
    '{motor} cannot group by {campo}, which is {tipo}: remove it or remove the summaries',
  '{nombre} no puede juntar dos listas: {valor}': '{nombre} cannot combine two arrays: {valor}',
  ' y ': ' and ',
  'Que no caduquen': 'Do not expire',
  '{nombre} necesita los segundos en un número de 0 a {maximo}':
    '{nombre} needs the seconds as a number from 0 to {maximo}',
  '{nombre} debe tener un solo campo para que los documentos caduquen':
    '{nombre} must have a single field for documents to expire',
  '{nombre} no borrará nada, porque {nombre2} no es una fecha':
    '{nombre} will not delete anything, because {nombre2} is not a date',
  'termina con un espacio': 'ends with a space',
  'tiene un nombre de más de {maximo} letras': 'has a name longer than {maximo} characters',
  'tiene símbolos que {motor} no admite': 'has symbols that {motor} does not accept',
  'no es un tipo de {motor}': 'is not a {motor} type',
  'necesita al menos un valor permitido': 'needs at least one allowed value',
  'admite 64 valores como máximo': 'accepts 64 values at most',
  'no admite comas dentro de sus valores': 'does not accept commas inside its values',
  'no admite una lista de valores': 'does not accept a list of values',
  'necesita una longitud': 'needs a length',
  'necesita una precisión de 1 a 65 y hasta 30 decimales, sin pasar de la precisión':
    'needs a precision from 1 to 65 and up to 30 decimals, no more than the precision',
  'no admite ({parametros})': 'does not accept ({parametros})',
  'admite de {minimo} a {maximo}': 'accepts from {minimo} to {maximo}',
  'La base de datos {problema}.': 'The database {problema}.',
  'No crear la base en el script': 'Do not create the database in the script',
  'Hay más de una tabla llamada {nombre}. {motor} en Windows no distingue mayúsculas.':
    'There is more than one table named {nombre}. {motor} on Windows is not case sensitive.',
  'Hay más de una restricción llamada {nombre}. En MySQL no se pueden repetir en toda la base.':
    'There is more than one constraint named {nombre}. In MySQL they cannot repeat anywhere in the database.',
  'Quitarle el nombre': 'Remove its name',
  'Una tabla {problema}{resto}.': 'A table {problema}{resto}.',
  'El comentario de {tabla} pasa de 2048 letras.':
    'The comment of {tabla} is longer than 2048 characters.',
  '{tabla} no tiene campos.': '{tabla} has no fields.',
  'Agregar id': 'Add id',
  '{tabla} no tiene clave primaria.': '{tabla} has no primary key.',
  'Agregar una': 'Add one',
  '{tabla} tiene más de un campo llamado {nombre}.':
    '{tabla} has more than one field named {nombre}.',
  '{lugar}: el campo {enNombre}.': '{lugar}: the field {enNombre}.',
  '{lugar}: el comentario pasa de 1024 letras.':
    '{lugar}: the comment is longer than 1024 characters.',
  'Usar {tipo}({inicial})': 'Use {tipo}({inicial})',
  '{lugar}: {motor} considera repetido el valor {valor}.':
    '{lugar}: {motor} treats the value {valor} as repeated.',
  '{lugar}: el valor por defecto {porDefecto} no sirve, {error}.':
    '{lugar}: the default value {porDefecto} does not work, {error}.',
  '{lugar}: un autoincremento debe ser clave primaria o único.':
    '{lugar}: an auto-increment field must be a primary key or unique.',
  'Marcarlo como único': 'Make it unique',
  '{tabla}: sus campos suman más de 65 535 bytes por fila. Usa TEXT en los textos más largos.':
    '{tabla}: its fields add up to more than 65,535 bytes per row. Use TEXT for the longest texts.',
  '{tabla}: la restricción {resto}': '{tabla}: the constraint {resto}',
  'Borrar la restricción': 'Delete the constraint',
  '{tabla}: una restricción no tiene condición.': '{tabla}: a constraint has no condition.',
  '{nombre} tiene paréntesis o comillas sin cerrar, o un comentario.':
    '{nombre} has unclosed parentheses or quotes, or a comment.',
  '{lugar}: el valor por defecto usa {falta}, que MariaDB no tiene.':
    '{lugar}: the default value uses {falta}, which MariaDB does not have.',
  '{nombre} usa {falta}, que MariaDB no tiene.':
    '{nombre} uses {falta}, which MariaDB does not have.',
  'Cambiarlo a UUID': 'Change it to UUID',
  'debe ser UUID(), o un UUID escrito completo': 'must be UUID(), or a full UUID',
  'debe ser una dirección como 2001:db8::1 o ::ffff:10.0.0.1':
    'must be an address like 2001:db8::1 or ::ffff:10.0.0.1',
  '{nombre} usa {usa}, y {motor} solo admite condiciones con un resultado fijo.':
    '{nombre} uses {usa}, and {motor} only accepts conditions with a fixed result.',
  '{nombre} usa {usado}, que no es un campo de la tabla.':
    '{nombre} uses {usado}, which is not a field of the table.',
  '{nombre} no puede usar {usado}, que es autoincremento.':
    '{nombre} cannot use {usado}, which is auto-increment.',
  '{nombre}.{campo} es obligatorio y apunta a {destino}.{clave}, que puede quedar vacío: MariaDB no admite CASCADE al cambiar la clave.':
    '{nombre}.{campo} is required and points to {destino}.{clave}, which can be empty: MariaDB does not allow CASCADE on key change.',
  'Poner RESTRICT al cambiar la clave': 'Set RESTRICT on key change',
  '{nombre} no puede usar {usado}: su relación lo cambia sola. Pon RESTRICT al borrar y al cambiar la clave.':
    '{nombre} cannot use {usado}: its relationship changes it automatically. Set RESTRICT on delete and on key change.',
  '{tabla} tiene más de un índice llamado {nombre}.':
    '{tabla} has more than one index named {nombre}.',
  'no puede llamarse PRIMARY': 'cannot be named PRIMARY',
  '{tabla}: un índice {enNombre}.': '{tabla}: an index {enNombre}.',
  '{tabla}: el índice {nombre} no tiene campos.': '{tabla}: the index {nombre} has no fields.',
  'la clave primaria': 'the primary key',
  'el campo único {nombre}': 'the unique field {nombre}',
  'el índice {nombre}': 'the index {nombre}',
  'una clave foránea': 'a foreign key',
  '{tabla}.{nombre}: un campo {tipo} no puede estar en {nombre2}.':
    '{tabla}.{nombre}: a {tipo} field cannot be in {nombre2}.',
  'Cambiarlo a VARCHAR(255)': 'Change it to VARCHAR(255)',
  '{tabla}: {nombre} es demasiado largo. {motor} admite 3072 bytes, y {largoNombre} usa {bytes}.':
    '{tabla}: {nombre} is too long. {motor} accepts 3072 bytes, and {largoNombre} uses {bytes}.',
  '{tabla}: {nombre} tiene más de 16 campos.': '{tabla}: {nombre} has more than 16 fields.',
  '{tabla}.{nombre}: MariaDB no deja cambiar después una tabla con filas y un campo {tipo} que no se repite. Si tienes que cambiarla, quita antes esa regla.':
    '{tabla}.{nombre}: MariaDB does not let you change a table later if it has rows and a unique {tipo} field. If you need to change it, remove that rule first.',
  '{tabla}: {nombre} sobra, porque {repetidoNombre} ya cubre los mismos campos.':
    '{tabla}: {nombre} is not needed, because {repetidoNombre} already covers the same fields.',
  '{nombre}.{campoNombre} apunta a campos de tipos distintos, y solo puede tener uno.':
    '{nombre}.{campoNombre} points to fields of different types, and it can only have one.',
  'Borrar la relación': 'Delete the relationship',
  '{nombre} apunta a {destinoNombre} ({nombres}), que no es toda su clave primaria ni es único.':
    '{nombre} points to {destinoNombre} ({nombres}), which is not its whole primary key and is not unique.',
  'tiene símbolos que PostgreSQL no admite': 'has symbols that PostgreSQL does not accept',
  'tiene un nombre de más de {maximo} letras, contando doble las que llevan acento':
    'has a name longer than {maximo} characters, counting accented ones twice',
  'no es un tipo de PostgreSQL': 'is not a PostgreSQL type',
  'admite valores de hasta {maximo} letras, y {largo} es más largo':
    'accepts values of up to {maximo} characters, and {largo} is longer',
  'necesita una precisión de 1 a 1000, y no más decimales que la precisión':
    'needs a precision from 1 to 1000, and no more decimals than the precision',
  'no puede empezar con pg_, que es de PostgreSQL':
    'cannot start with pg_, which belongs to PostgreSQL',
  'El esquema {problema}.': 'The schema {problema}.',
  'No crear un esquema en el script': 'Do not create a schema in the script',
  'Hay más de una tabla llamada {nombre}.': 'There is more than one table named {nombre}.',
  'La tabla {nombre} se llama como una clave o secuencia de otra tabla.':
    'The table {nombre} has the same name as a key or sequence of another table.',
  '{nombre}: el nombre del índice {iNombre} ya lo usa una tabla, una clave u otro índice. En PostgreSQL no se puede repetir en todo el esquema.':
    '{nombre}: the index name {iNombre} is already used by a table, a key or another index. In PostgreSQL it cannot repeat anywhere in the schema.',
  '{de} se llama como una palabra reservada de PostgreSQL. En cada consulta tendrás que escribir "{nombre}", con comillas.':
    '{de} has the name of a PostgreSQL reserved word. In every query you will have to write "{nombre}", with quotes.',
  '{de} lleva mayúsculas, espacios o guiones. En cada consulta tendrás que escribir "{nombre}", con comillas.':
    '{de} has uppercase letters, spaces or hyphens. In every query you will have to write "{nombre}", with quotes.',
  'Llamarlo {limpio}': 'Rename it to {limpio}',
  'La tabla {tabla}': 'The table {tabla}',
  'se llama como uno que PostgreSQL agrega a todas las tablas':
    'has the same name as one PostgreSQL adds to every table',
  'El campo {lugar}': 'The field {lugar}',
  '{lugar}: el valor {valor} está repetido.': '{lugar}: the value {valor} is repeated.',
  '{tabla} tiene más de una restricción llamada {nombre}.':
    '{tabla} has more than one constraint named {nombre}.',
  "tiene paréntesis o comillas sin cerrar, un comentario, o un texto como E'…' o $$…$$":
    "has unclosed parentheses or quotes, a comment, or a text such as E'…' or $$…$$",
  'usa {valor}, y solo puede mirar su propia fila':
    'uses {valor}, and it can only look at its own row',
  'usa {usado}, y el campo se llama {nombre}: escríbelo como "{parecidoNombre}", con comillas':
    'uses {usado}, and the field is named {nombre}: write it as "{parecidoNombre}", with quotes',
  'usa {usado}, que no es un campo de la tabla': 'uses {usado}, which is not a field of the table',
  'un campo único': 'a unique field',
  '{tabla}.{nombre}: un campo {comoTipo} no puede ser {nombre2}, porque PostgreSQL no sabe comparar sus valores.':
    '{tabla}.{nombre}: a {comoTipo} field cannot be {nombre2}, because PostgreSQL cannot compare its values.',
  '{tabla}: {nombre} tiene más de 32 campos.': '{tabla}: {nombre} has more than 32 fields.',
  '{tabla}: el índice {resto}': '{tabla}: the index {resto}',
  '{nombre} no tiene campos.': '{nombre} has no fields.',
  '{nombre} tiene más de 32 campos.': '{nombre} has more than 32 fields.',
  '{nombre} usa {variable} en su condición, que no siempre da el mismo resultado.':
    '{nombre} uses {variable} in its condition, which does not always give the same result.',
  'Cambiarlo a {valor}': 'Change it to {valor}',
  '{nombre} es {valor}, que no sirve para {maloNombre} porque es {comoTipo}.':
    '{nombre} is {valor}, which does not work for {maloNombre} because it is {comoTipo}.',
  '{nombre} es B-tree, que solo encuentra valores idénticos. Para buscar dentro de {nombre2} usa GIN.':
    '{nombre} is B-tree, which only finds identical values. To search inside {nombre2} use GIN.',
  '{nombre} sobra, porque una clave u otro índice ya cubre los mismos campos.':
    '{nombre} is not needed, because a key or another index already covers the same fields.',
  'Escribe tu nombre.': 'Enter your name.',
  'Escribe tu usuario o tu correo.': 'Enter your user or your email.',
  'Escribe tu usuario.': 'Enter your user.',
  'Escribe un nombre para el proyecto.': 'Enter a name for the project.',
  'Escribe un nombre para el diagrama.': 'Enter a name for the diagram.',
  vista: 'view',
  vistas: 'views',
  disparador: 'trigger',
  trigger: 'trigger',
  triggers: 'triggers',
  disparadores: 'triggers',
  procedimiento: 'procedure',
  procedimientos: 'procedures',
  función: 'function',
  funciones: 'functions',
  partición: 'partition',
  particiones: 'partitions',
  evento: 'event',
  secuencia: 'sequence',
  secuencias: 'sequences',
  eventos: 'events',
  'política de acceso': 'access policy',
  'políticas de acceso': 'access policies',
  regla: 'rule',
  reglas: 'rules',
  Texto: 'Text',
  'Entero de hasta 2 147 483 647': 'Integer up to 2,147,483,647',
  'Entero muy grande': 'Very large integer',
  'Número con decimales aproximados': 'Number with approximate decimals',
  'Número con decimales exactos, para dinero': 'Number with exact decimals, for money',
  'Cualquier número': 'Any number',
  'Verdadero o falso': 'True or false',
  'Fecha y hora': 'Date and time',
  'Identificador de MongoDB': 'MongoDB identifier',
  'Objeto con campos dentro': 'Object with fields inside',
  'Datos binarios': 'Binary data',
  'Cualquier tipo': 'Any type',
  Números: 'Numbers',
  Binarios: 'Binary',
  Otros: 'Other',
  // SQLite, SQL Server y Oracle
  'debe ser una fecha como 2026-01-31, o {funcion}': 'must be a date like 2026-01-31, or {funcion}',
  'debe ser una hora como 08:30:00, o {funcion}': 'must be a time like 08:30:00, or {funcion}',
  'debe ser {funcion} o una fecha como 2026-01-31 08:30:00':
    'must be {funcion} or a date like 2026-01-31 08:30:00',
  'debe ser un UUID, o {funcion}': 'must be a UUID, or {funcion}',
  'debe ser una lista de bytes como 0x1f2e': 'must be a list of bytes like 0x1f2e',
  'necesita una precisión de 1 a {maximo}, y no más decimales que la precisión':
    'needs a precision from 1 to {maximo}, and no more decimals than the precision',
  '{tabla}: el índice {nombre} se llama como una tabla.':
    '{tabla}: the index {nombre} is named like a table.',
  '{tabla}: ya hay otro índice llamado {nombre}.':
    '{tabla}: there is already another index named {nombre}.',
  '{lugar}: en {motor}, un autoincremento debe ser toda la clave primaria.':
    '{lugar}: in {motor}, an auto-increment must be the whole primary key.',
  'Quitar el autoincremento': 'Remove the auto-increment',
  'tiene paréntesis o comillas sin cerrar, o un comentario':
    'has unclosed parentheses or quotes, or a comment',
  'usa {usa}, y {motor} no lo admite ahí': 'uses {usa}, and {motor} does not allow it there',
  '{tabla}: {nombre} tiene más de {maximo} campos.':
    '{tabla}: {nombre} has more than {maximo} fields.',
  'el tipo {escrito} no está en Esquemia, y queda como TEXT':
    'the type {escrito} is not in Esquemia, and becomes TEXT',
  'no dice su tipo, y queda como TEXT': 'does not say its type, and becomes TEXT',
  '{lugar} solo mira algunas filas, y no se importa.':
    '{lugar} only covers some rows, and is not imported.',
  'tabla virtual': 'virtual table',
  'tablas virtuales': 'virtual tables',
  'no puede empezar con sqlite_, que es de SQLite':
    'cannot start with sqlite_, which belongs to SQLite',
  'UUID y red': 'UUID and network',
  'Booleano y UUID': 'Boolean and UUID',
  JSON: 'JSON',
  Rangos: 'Ranges',
  Red: 'Network',
  Catálogo: 'Catalog',
  Personas: 'People',
  Contenido: 'Content',
  'Oferta de cursos': 'Course offering',
  Estudiantes: 'Students',
  Agenda: 'Calendar',
  'Lo que se ofrece': 'What is offered',
  Publicación: 'Publishing',
  Lectores: 'Readers',
  Equipo: 'Team',
  Blog: 'Blog',
  'Control escolar': 'School',
  'Agenda de citas': 'Appointments',
  'Productos, clientes, pedidos y pagos': 'Products, customers, purchases and payments',
  'Artículos, etiquetas y comentarios': 'Posts, tags and comments',
  'Cursos, secciones, inscripciones y notas': 'Courses, sections, enrollments and grades',
  'Clientes, servicios y horarios reservados': 'Customers, services and booked times',
  'Pedidos con sus productos dentro, y catálogo aparte':
    'Purchases with their products inside, and a separate catalog',
  'Artículos con etiquetas, y comentarios': 'Posts with tags, and comments',
  'Citas, y profesionales con sus horarios dentro':
    'Appointments, and providers with their schedules inside',
  'Marcar {nombres} como único': 'Make {nombres} unique',
};
