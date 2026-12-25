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
  'No se encontró el servidor {servidor}. Revisa el nombre.':
    'The server {servidor} was not found. Check the name.',
  '«{servidor}» no es un servidor, como db.ejemplo.com o 10.0.0.0/24.':
    '“{servidor}” is not a server, such as db.example.com or 10.0.0.0/24.',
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
  'La última lectura de la base trae algo que no debe ir en un script, y se dejó fuera. Vuelve a leerla antes de usarlo.':
    'The last reading of the database has something that must not go in a script, and it was left out. Read it again before using it.',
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
  'Abre el archivo de tu base. Se lee aquí, en tu navegador: no se sube.':
    'Open your database file. It is read here, in your browser: it is not uploaded.',
  'Acepto que la contraseña y lo que se lea viajen sin cifrar por la red.':
    'I accept that the password and whatever is read travel unencrypted over the network.',
  'Alguien en medio de la red podría hacerse pasar por tu servidor sin que se note.':
    'Someone in the middle of the network could pose as your server without you noticing.',
  'Archivo de la base': 'Database file',
  'Así, lo que cambies después en el diagrama sale en un script de cambios.':
    'That way, whatever you change in the diagram later comes out as a change script.',
  'Base de la cuenta': 'Account’s database',
  'Base real': 'Real database',
  Base: 'Database',
  'Cambiar {nombre}': 'Change {nombre}',
  Cambiar: 'Change',
  'Cambió en la base': 'Changed in the database',
  'Cambió en los dos lados': 'Changed on both sides',
  Cifrado: 'Encryption',
  'Cifrar sin comprobar el certificado': 'Encrypt without checking the certificate',
  'Cifrar y comprobar el certificado': 'Encrypt and check the certificate',
  'Compara {origen} con el diagrama. La base no cambia, elijas lo que elijas.':
    'Compares {origen} with the diagram. The database does not change, whatever you choose.',
  'Comparar con esa lectura': 'Compare with that reading',
  'Con ella, Esquemia no puede leer ni cambiar tus datos. Quien administra {motor} ejecuta esto, con otra contraseña:':
    'With it, Esquemia cannot read or change your data. Your {motor} administrator runs this, with another password:',
  'Conectar y leer': 'Connect and read',
  'Crear todo': 'Create everything',
  'Crear una cuenta que solo vea la estructura': 'Create an account that only sees the structure',
  'Dejar de guardarla': 'Stop saving it',
  'Dejar el diagrama como está': 'Leave the diagram as it is',
  Dibujarla: 'Draw it',
  'El certificado lo firmó mi organización': 'My organization signed the certificate',
  'Es la base que ya tengo': 'This is the database I already have',
  'Es otra cosa': 'Something else',
  'Es {nombre} con otro nombre': 'It is {nombre} under another name',
  Esquema: 'Schema',
  'Esquemia solo mira cómo es la base: nunca la cambia ni lee lo que guarda. Después te da un script con los cambios, para que lo ejecutes tú.':
    'Esquemia only looks at the structure of the database: it never changes it or reads what it stores. Then it gives you a script with the changes, for you to run.',
  'Esta base guarda lo último en otro archivo, que termina en -wal. Si está ahí al lado, cierra los programas que la usan y vuelve a abrirla: puede faltar algo.':
    'This database keeps its latest changes in another file, ending in -wal. If it is there next to it, close the programs that use it and open it again: something may be missing.',
  'Guardar la contraseña': 'Save the password',
  'Guardar y leer': 'Save and read',
  'Importar un script': 'Import a script',
  'La base y el diagrama': 'The database and the diagram',
  'La base ya es igual al diagrama: no hay nada que cambiar.':
    'The database already matches the diagram: there is nothing to change.',
  'La base {origen} es igual al diagrama.': 'The database {origen} matches the diagram.',
  'La base {origen} no tiene {varias}.': 'The database {origen} has no {varias}.',
  'La base {origen} tiene {cuantas}.': 'The database {origen} has {cuantas}.',
  'La demo no tiene servidor, así que no puede conectarse a {motor}. En tu propia instalación sí.':
    'The demo has no server, so it cannot connect to {motor}. Your own installation can.',
  'La demo no tiene servidor, así que no puede conectarse a {motor}. Importa el script de tu base y marca «Es la base que ya tengo»: también sirve para sacar los cambios.':
    'The demo has no server, so it cannot connect to {motor}. Import your database’s script and check “This is the database I already have”: it also works for getting the changes.',
  'La que está guardada': 'The saved one',
  'Leer la base': 'Read the database',
  'Leer una base que ya existe y compararla': 'Read an existing database and compare it',
  'Leer una base que ya existe': 'Read an existing database',
  'Leyendo la base…': 'Reading the database…',
  'Listo. En Script, «Solo los cambios» lleva la base a como dejes el diagrama.':
    'Done. Under Script, “Only the changes” takes the database to however you leave the diagram.',
  'Lleva {origen}, leída el {fecha}, a como está el diagrama. Esquemia no lo ejecuta: revísalo y ejecútalo tú.':
    'Takes {origen}, read on {fecha}, to how the diagram is. Esquemia does not run it: review it and run it yourself.',
  'Nombre para reconocerla': 'Name to recognize it',
  'Nueva conexión': 'New connection',
  Olvidarla: 'Forget it',
  Opcional: 'Optional',
  'Para conectarte sin cifrar, marca que lo aceptas.':
    'To connect without encryption, check that you accept it.',
  'Pega aquí, en formato PEM, el certificado de quien firmó el del servidor.':
    'Paste here, in PEM format, the certificate of whoever signed the server’s.',
  Puerto: 'Port',
  'Qué es {nombre}': 'What {nombre} is',
  'Qué hace el script': 'What the script does',
  'Se leyó por última vez {origen}, el {fecha}.': '{origen} was last read on {fecha}.',
  'Se usa la contraseña guardada.': 'The saved password is used.',
  Servicio: 'Service',
  Servidor: 'Server',
  'Sin cifrar': 'Not encrypted',
  'Solo los cambios': 'Only the changes',
  'Traer lo marcado ({n})': 'Bring what is checked ({n})',
  'Un aviso sobre lo que se leyó': 'One notice about what was read',
  'Una cosa que revisar antes de ejecutarlo': 'One thing to check before running it',
  Usuario: 'User',
  cambios: 'changes',
  'el de la cuenta': 'the account’s own',
  'el script': 'the script',
  'en el diagrama': 'in the diagram',
  'en la base': 'in the database',
  '{n} avisos sobre lo que se leyó': '{n} notices about what was read',
  '{n} cosas que revisar antes de ejecutarlo': '{n} things to check before running it',
  'Está en la base y no en el diagrama': 'In the database and not in the diagram',
  'Lo que marques se dibuja.': 'What you check is drawn.',
  'No es igual en los dos lados': 'Different on each side',
  'Lo que marques queda en el diagrama como está en la base.':
    'What you check ends up in the diagram as it is in the database.',
  'Está en el diagrama y no en la base': 'In the diagram and not in the database',
  'Lo que marques se quita del diagrama.': 'What you check is removed from the diagram.',
  campo: 'field',
  índice: 'index',
  'Este Esquemia no permite conectarse a {servidor}:{puerto}. Pregúntale a quien lo administra.':
    'This Esquemia does not allow connections to {servidor}:{puerto}. Ask its administrator.',
  'Tu cuenta no puede crear ni cambiar conexiones. Pídele a quien administra Esquemia que te deje conectar bases.':
    'Your account cannot create or change connections. Ask your Esquemia administrator to let you connect databases.',
  'Este proyecto ya tiene demasiadas conexiones. Borra alguna.':
    'This project already has too many connections. Delete one.',
  'Esa conexión ya está en un proyecto.': 'That connection is already in a project.',
  'Pasa primero esa conexión a un proyecto.': 'Move that connection to a project first.',
  'Este proyecto no tiene conexiones a {motor}.': 'This project has no {motor} connections.',
  'Este proyecto no tiene conexiones.': 'This project has no connections.',
  'Las agrega quien puede conectar bases.': 'People who can connect databases add them.',
  'Conexiones del proyecto': 'Project connections',
  'Guardar la contraseña para el proyecto': 'Save the password for the project',
  'Todos los que puedan editar el proyecto podrán leer la estructura de la base, sin ver la contraseña. Queda cifrada, pero quien se lleve el servidor entero podría leerla.':
    'Everyone who can edit the project will be able to read the structure of the database, without seeing the password. It is encrypted, but anyone who takes the whole server could read it.',
  'Si no, cada persona la escribe cada vez que lee la base.':
    'If not, each person types it every time they read the database.',
  'Conecta bases': 'Connects databases',
  'Crea proyectos y diagramas, y usa las bases de los proyectos que puede editar.':
    'Creates projects and diagrams, and uses the databases of the projects they can edit.',
  'Además, crea y cambia las conexiones a bases en esos proyectos.':
    'Also creates and changes the database connections in those projects.',
  'Además, maneja las cuentas y los ajustes. No entra a los proyectos de otras personas.':
    'Also manages accounts and settings. Does not get into other people’s projects.',
  Nivel: 'Level',
  'Nivel de {nombre}': 'Level of {nombre}',
  'Por su grupo': 'Through their group',
  'Qué puede hacer cada nivel': 'What each level can do',
  '¿Pasar a {nombre} a «{nivel}»?': 'Change {nombre} to “{nivel}”?',
  'Deja de poder crear conexiones y administrar. Sigue usando las bases de sus proyectos.':
    'They can no longer create connections or manage Esquemia. They keep using the databases of their projects.',
  'Podrá hacer que Esquemia se conecte a cualquier servidor que alcance en tu red. Dáselo solo a alguien de confianza.':
    'They will be able to make Esquemia connect to any server it reaches on your network. Give it only to someone you trust.',
  'También podrá manejar todas las cuentas.': 'They will also be able to manage all accounts.',
  'Cambiar nivel': 'Change level',
  'Borrar también las conexiones que creó ({n})': 'Also delete the connections they created ({n})',
  'Si no, se quedan en sus proyectos y siguen funcionando.':
    'If not, they stay in their projects and keep working.',
  Bases: 'Databases',
  'Conecta una base que ya existe para dibujarla y sacar los cambios. Quienes puedan editar el proyecto también podrán usarla.':
    'Connect an existing database to draw it and get the changes. People who can edit the project will also be able to use it.',
  'Crear un diagrama desde {nombre}': 'Create a diagram from {nombre}',
  'Tus conexiones sin proyecto. Las creaste antes de la versión 1.5.0 y nadie más las ve: para usarlas, pásalas a un proyecto.':
    'Your connections without a project. You created them before version 1.5.0 and nobody else sees them: to use them, move them to a project.',
  'Tus conexiones sin proyecto. Las creaste antes de la versión 1.5.0 y nadie más las ve. Para pasarlas a un proyecto, pídele a quien administra Esquemia que te deje conectar bases.':
    'Your connections without a project. You created them before version 1.5.0 and nobody else sees them. To move them to a project, ask your Esquemia administrator to let you connect databases.',
  'Pasar {nombre} a este proyecto': 'Move {nombre} to this project',
  'Pasar a este proyecto': 'Move to this project',
  'Nadie del proyecto podrá volver a leerla. Los diagramas y la base no cambian.':
    'Nobody in the project will be able to read it again. The diagrams and the database do not change.',
  'Los diagramas y la base no cambian.': 'The diagrams and the database do not change.',
  'Borrar conexión': 'Delete connection',
  'Quienes puedan editar {proyecto} podrán usarla para leer la estructura de la base.':
    'People who can edit {proyecto} will be able to use it to read the structure of the database.',
  Pasarla: 'Move it',
  'Pasar también su contraseña': 'Move its password too',
  'Podrán leer la base sin escribirla ni verla. Si no, cada persona la escribe.':
    'They will be able to read the database without typing or seeing it. If not, each person types it.',
  'Pide la contraseña': 'Asks for the password',
  'La conexión quedó guardada, pero no se pudo leer la base. {motivo}':
    'The connection was saved, but the database could not be read. {motivo}',
  'Cambiar la conexión': 'Change the connection',
  'Guardar y probar': 'Save and test',
  'El de la conexión': 'The connection’s',
  'Cómo empezar': 'How to start',
  'En blanco o con un ejemplo': 'Blank or with an example',
  'Desde una base que ya existe': 'From an existing database',
} as const;
