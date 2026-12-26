/** Las frases de `paquetes/servidor`, y su inglés. */
export const servidor = {
  'Esta dirección no es segura. Entra desde {urlPublica}':
    'This address is not secure. Go to {urlPublica}',
  'La petición viene de otra dirección. Si usas un proxy, configura URL_PUBLICA.':
    'The request comes from another address. If you use a proxy, set URL_PUBLICA.',
  'Petición no válida.': 'Invalid request.',
  'Algo falló en el servidor. Vuelve a intentarlo.':
    'Something went wrong on the server. Try again.',
  'No encontrado.': 'Not found.',
  'Uso: esquemia <comando>': 'Usage: esquemia <command>',
  'copiar > copia.db       Guarda una copia de todos los datos. No hace falta detener Esquemia.':
    'backup > backup.db      Saves a copy of all the data. Esquemia can keep running.',
  'restaurar < copia.db    Cambia todos los datos por los de la copia. Requiere detener Esquemia.':
    'restore < backup.db     Replaces all the data with the copy. Esquemia must be stopped.',
  'enlace <correo>         Crea un enlace para que esa cuenta elija otra contraseña.':
    'link <email>            Creates a link for that account to choose another password.',
  'directorio <usuario>    Prueba la conexión con el directorio buscando a esa persona.':
    'directory <user>        Tests the directory connection by looking up that person.',
  'Falta indicar dónde guardarla: esquemia copiar > copia.db':
    'Say where to save it: esquemia backup > backup.db',
  'Falta indicar la copia: esquemia restaurar < copia.db':
    'Say which copy to use: esquemia restore < backup.db',
  'Copia restaurada.': 'Copy restored.',
  'Los datos que había quedaron en {archivo}.': 'The previous data was kept in {archivo}.',
  'Falta el correo: esquemia enlace ana@ejemplo.com':
    'The email is missing: esquemia link ana@example.com',
  'No hay ninguna cuenta con ese correo.': 'There is no account with that email.',
  'Abre este enlace. Sirve una vez y vence en 24 horas:':
    'Open this link. It works once and expires in 24 hours:',
  'Agrega esto a la dirección de tu Esquemia y ábrela. Sirve una vez y vence en 24 horas:':
    'Add this to the address of your Esquemia and open it. It works once and expires in 24 hours:',
  'Revisa LDAP_USUARIO y LDAP_CLAVE.': 'Check LDAP_USUARIO and LDAP_CLAVE.',
  'LDAP_BASE no existe.': 'LDAP_BASE does not exist.',
  'LDAP_URL debe usar el nombre del certificado: {mensaje}':
    'LDAP_URL must use the name in the certificate: {mensaje}',
  'Su certificado no es de confianza: agrega el de tu autoridad en LDAP_CA ({mensaje}).':
    'Its certificate is not trusted: add the one from your authority in LDAP_CA ({mensaje}).',
  'Falta configurar el directorio, en Administración o con LDAP_URL.':
    'The directory is not set up, in Administration or with LDAP_URL.',
  'Falta la persona: esquemia directorio ana': 'The person is missing: esquemia directory ana',
  'No se pudo consultar el directorio. {motivo}': 'The directory could not be reached. {motivo}',
  'El directorio responde, pero no hay una sola persona activa con ese nombre. Revisa LDAP_BASE y LDAP_FILTRO.':
    'The directory responds, but there is not exactly one active person with that name. Check LDAP_BASE and LDAP_FILTRO.',
  'Nombre:     {nombre}': 'Name:       {nombre}',
  'Correo:     {resto}': 'Email:      {resto}',
  'no tiene, y sin él no puede entrar': 'none, and cannot sign in without it',
  'Administra: {resto}': 'Admin:      {resto}',
  'sí, por su grupo': 'yes, through their group',
  no: 'no',
  'LDAP_URL debe ser una dirección como ldaps://dc.ejemplo.com.':
    'LDAP_URL must be an address such as ldaps://dc.example.com.',
  'Con LDAP_URL también hacen falta LDAP_BASE, LDAP_USUARIO y LDAP_CLAVE.':
    'LDAP_URL also needs LDAP_BASE, LDAP_USUARIO and LDAP_CLAVE.',
  'LDAP_TIPO debe ser ad u openldap.': 'LDAP_TIPO must be ad or openldap.',
  'LDAP_FILTRO no es un filtro válido, como (memberOf=CN=Equipo,DC=ejemplo,DC=com).':
    'LDAP_FILTRO is not a valid filter, such as (memberOf=CN=Team,DC=example,DC=com).',
  'LDAP_CA debe ser el contenido del certificado en formato PEM.':
    'LDAP_CA must be the content of the certificate in PEM format.',
  'URL_PUBLICA debe ser una dirección como https://esquemia.ejemplo.com.':
    'URL_PUBLICA must be an address such as https://esquemia.example.com.',
  'Con SMTP_URL también hacen falta URL_PUBLICA y CORREO_REMITENTE.':
    'SMTP_URL also needs URL_PUBLICA and CORREO_REMITENTE.',
  'El archivo no es una copia de Esquemia.': 'The file is not an Esquemia copy.',
  'No hay datos de Esquemia en {carpeta}.': 'There is no Esquemia data in {carpeta}.',
  'La copia está dañada.': 'The copy is damaged.',
  'El archivo está dañado o no es una copia.': 'The file is damaged or is not a copy.',
  'Esquemia está en marcha. Detenla antes de restaurar.':
    'Esquemia is running. Stop it before restoring.',
  'Esta instalación está vacía. Crea primero la cuenta administradora, con su propia contraseña.':
    'This installation is empty. First create the admin account, with its own password.',
  'Tu usuario no tiene un correo en el directorio de tu organización. Pide que se lo agreguen.':
    "Your user has no email in your organization's directory. Ask for it to be added.",
  'Otro usuario del directorio ya usa tu correo en Esquemia. Avisa a quien administra Esquemia.':
    'Another directory user already uses your email in Esquemia. Tell your Esquemia admin.',
  'Ya hay una cuenta de Esquemia con tu correo. Entra con la contraseña de esa cuenta y únela a tu usuario en Tu cuenta.':
    "There is already an Esquemia account with your email. Sign in with that account's password and link it to your user in Your account.",
  'Ese usuario ya entra en otra cuenta de Esquemia.':
    'That user already signs in to another Esquemia account.',
  'El directorio no devolvió {id}.': 'The directory did not return {id}.',
  'Datos no válidos.': 'Invalid data.',
  'No se pudo limpiar la base': 'The database could not be cleaned up',
  'No se pudo consultar el directorio': 'The directory could not be reached',
  'La base está en la versión {actual} y esta versión de Esquemia solo conoce hasta la {ultima}. Actualiza Esquemia o restaura una copia anterior.':
    'The database is at version {actual} and this version of Esquemia only knows up to {ultima}. Update Esquemia or restore an earlier copy.',
  'Administra por su grupo del directorio. Cámbialo allá.':
    'They are an admin through their directory group. Change it there.',
  'Debe quedar al menos una cuenta administradora que no dependa del directorio.':
    'At least one admin account must not depend on the directory.',
  'Esta cuenta entra con la contraseña de su organización.':
    "This account signs in with its organization's password.",
  'No se pudo enviar un correo': 'An email could not be sent',
  'Confirma tu correo en Esquemia': 'Confirm your email in Esquemia',
  'Para terminar de crear tu cuenta, abre este enlace. Vence en 24 horas:':
    'To finish creating your account, open this link. It expires in 24 hours:',
  'Si no creaste una cuenta, ignora este mensaje.':
    'If you did not create an account, ignore this message.',
  'Ya tienes una cuenta en Esquemia': 'You already have an Esquemia account',
  'Alguien intentó usar este correo para una cuenta nueva, pero ya tienes una.':
    'Someone tried to use this email for a new account, but you already have one.',
  'Si fuiste tú y no recuerdas la contraseña, recupérala aquí: {urlPublica}/recuperar':
    'If it was you and you do not remember the password, recover it here: {urlPublica}/recuperar',
  'Si no fuiste tú, no tienes que hacer nada.':
    'If it was not you, there is nothing you need to do.',
  'No se pudo consultar el directorio de tu organización. Mientras tanto solo entran las cuentas con contraseña de Esquemia.':
    "Your organization's directory could not be reached. For now, only accounts with an Esquemia password can sign in.",
  'El registro está cerrado. Pide acceso a quien administra Esquemia.':
    'Sign-up is closed. Ask your Esquemia admin for access.',
  'El usuario o la contraseña no son correctos.': 'The user or the password is not correct.',
  'El correo o la contraseña no son correctos.': 'The email or the password is not correct.',
  'Falta confirmar tu correo. Te enviamos un enlace nuevo; revisa también el correo no deseado.':
    'Your email is not confirmed yet. We sent you a new link; check your spam folder too.',
  'Esta instalación no envía correos. Pide un enlace a quien administra Esquemia.':
    'This installation does not send emails. Ask your Esquemia admin for a link.',
  'Tu contraseña de Esquemia es la de tu organización':
    "Your Esquemia password is your organization's password",
  'Alguien pidió recuperar la contraseña de tu cuenta de Esquemia.':
    'Someone asked to recover the password of your Esquemia account.',
  'Recupera tu contraseña de Esquemia': 'Recover your Esquemia password',
  'Para elegir una contraseña nueva, abre este enlace. Vence en una hora:':
    'To choose a new password, open this link. It expires in one hour:',
  'Si no lo pediste, ignora este mensaje: tu contraseña sigue igual.':
    'If you did not ask for this, ignore this message: your password has not changed.',
  'Esta instalación no usa un directorio.': 'This installation does not use a directory.',
  'El usuario o la contraseña de tu organización no son correctos.':
    "Your organization's user or password is not correct.",
  'Cambió el correo de tu cuenta de Esquemia': 'The email of your Esquemia account has changed',
  'Tu cuenta ahora usa {correo}.': 'Your account now uses {correo}.',
  'Si no fuiste tú, avisa a quien administra Esquemia.':
    'If it was not you, tell your Esquemia admin.',
  'Ese ya es tu correo.': 'That is already your email.',
  'Confirma tu nuevo correo en Esquemia': 'Confirm your new email in Esquemia',
  'Para usar este correo en tu cuenta, abre este enlace. Vence en 24 horas:':
    'To use this email in your account, open this link. It expires in 24 hours:',
  'Si no lo pediste, ignora este mensaje.': 'If you did not ask for this, ignore this message.',
  'Eres la única cuenta administradora fija. Nombra a otra antes de borrarla.':
    'You are the only permanent admin account. Make someone else an admin before deleting it.',
  'Vuelve a elegir qué pasa con «{nombre}»: cambió con quién se comparte.':
    'Choose again what happens to “{nombre}”: the people it is shared with have changed.',
  'Ese cambio no se puede aplicar.': 'That change cannot be applied.',
  'El motor de un diagrama no se puede cambiar.': 'The engine of a diagram cannot be changed.',
  'Tienes demasiados diagramas abiertos.': 'You have too many diagrams open.',
  'No se pudo revisar quién está dentro': 'Could not check who is connected',
  'Ese es tu correo: el proyecto ya es tuyo.': 'That is your email: the project is already yours.',
  'Demasiadas invitaciones. Espera un rato y vuelve a probar.':
    'Too many invitations. Wait a while and try again.',
  'Nadie tiene cuenta aquí con ese correo. Pídele que cree una y vuelve a intentarlo.':
    'Nobody has an account here with that email. Ask them to create one and try again.',
  'Ya está en este proyecto.': 'They are already in this project.',
  'Compartieron un proyecto contigo en Esquemia': 'A project was shared with you in Esquemia',
  '{nombre} ({correo}) te dio acceso al proyecto «{proyectoNombre}», {resto}.':
    '{nombre} ({correo}) gave you access to the project “{proyectoNombre}”, {resto}.',
  'y puedes editar sus diagramas': 'and you can edit its diagrams',
  'para que veas sus diagramas': 'so you can view its diagrams',
  'Ábrelo aquí: {urlPublica}/proyectos/{id}': 'Open it here: {urlPublica}/proyectos/{id}',
  'Si no te interesa, puedes salir del proyecto desde esa misma página.':
    'If you are not interested, you can leave the project from that same page.',
  'Entra a tu cuenta para continuar.': 'Sign in to continue.',
  'Solo una cuenta administradora puede hacer esto.': 'Only an admin account can do this.',
  'El enlace ya se usó o venció. Pide uno nuevo.':
    'The link was already used or has expired. Ask for a new one.',
  'Solo puedes ver este proyecto.': 'You can only view this project.',
  'Solo puede hacerlo quien es dueño del proyecto.': 'Only the project owner can do this.',
  'Demasiados intentos. Espera unos minutos y vuelve a probar.':
    'Too many attempts. Wait a few minutes and try again.',
  'Ya hay una cuenta con ese correo.': 'There is already an account with that email.',
  'Entras con el usuario de tu organización. El correo y la contraseña se cambian allá.':
    "You sign in with your organization's user. The email and the password are changed there.",
  'Conecta:    {resto}': 'Connects:   {resto}',
  'SERVIDORES_PERMITIDOS: «{servidor}» no es un servidor, como db.ejemplo.com o 10.0.0.0/24.':
    'SERVIDORES_PERMITIDOS: “{servidor}” is not a server, such as db.example.com or 10.0.0.0/24.',
  'La lista de servidores de Administración ya no se usa: ahora elige quien puede crear conexiones. Para seguir limitándolos, pon SERVIDORES_PERMITIDOS={lista}':
    'The server list in Administration is no longer used: whoever can create connections now chooses. To keep limiting them, set SERVIDORES_PERMITIDOS={lista}',
  'Conecta bases por su grupo del directorio. Cámbialo allá.':
    'They can connect databases through their directory group. Change it there.',
};
