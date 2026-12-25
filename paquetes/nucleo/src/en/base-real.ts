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
} as const;
