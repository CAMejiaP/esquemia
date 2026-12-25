/** Probar una vista, una función, un procedimiento o un trigger. */
export const pruebas = {
  'La fila {n} de {tabla} no se puso: {campo} {mensaje}.':
    'Row {n} of {tabla} was not added: {campo} {mensaje}.',
  'La fila {n} de {tabla} no se puso: {mensaje}': 'Row {n} of {tabla} was not added: {mensaje}',
  '{nombre} no se pudo crear: {mensaje}': '{nombre} could not be created: {mensaje}',
  'El motor tardó demasiado en cargar. Inténtalo otra vez.':
    'The engine took too long to load. Try again.',
  'No se pudo cargar el motor. {mensaje}': 'The engine could not be loaded. {mensaje}',
  'Se cortó a los {n} segundos: puede tener un ciclo que nunca termina.':
    'It was stopped after {n} seconds: it may have a loop that never ends.',
  'No se pusieron los documentos de {tabla}: {mensaje}':
    'The documents of {tabla} were not added: {mensaje}',
  'El documento {n} de {tabla} no se puso: {mensaje}':
    'Document {n} of {tabla} was not added: {mensaje}',
  'Van en una lista, entre corchetes': 'They go in a list, between brackets',
  'Hay varias pruebas corriendo. Vuelve a intentarlo en un momento.':
    'Several tests are running. Try again in a moment.',
  'Esta instalación no tiene {motor} para probar.': 'This installation has no {motor} to test on.',
  'El {motor} de pruebas tiene una base que Esquemia no creó, «{base}». Para no tocar nada ajeno, no se prueba ahí.':
    'The test {motor} has a database Esquemia did not create, “{base}”. To avoid touching anything else, nothing is tested there.',
  'Devolvió demasiados datos y se detuvo. Prueba con algo que dé menos filas, o revisa si tiene un ciclo que nunca termina.':
    'It returned too much data and was stopped. Try something that gives fewer rows, or check for a loop that never ends.',
  'El {motor} de pruebas no contesta. Si acaba de encenderse, espera un momento y vuelve a intentarlo.':
    'The test {motor} does not answer. If it has just started, wait a moment and try again.',
  'Ya estás probando algo. Espera a que termine o detenlo.':
    'You are already trying something. Wait for it to finish, or stop it.',
  'Falló un motor de pruebas': 'A test engine failed',
  'Para probar en otros motores hace falta CLAVE_DE_PRUEBAS, con 12 letras o números o más. Una buena sale de: openssl rand -hex 24':
    'Testing on other engines needs CLAVE_DE_PRUEBAS, with 12 or more letters or numbers. A good one comes from: openssl rand -hex 24',
  'La prueba se detuvo.': 'The test was stopped.',
  Probar: 'Try it',
  'Ejecutarlo en una base de prueba, con filas de ejemplo':
    'Run it on a test database, with sample rows',
  'Qué se ejecuta': 'What runs',
  Ejecutar: 'Run',
  Detener: 'Stop',
  'Ctrl+Enter': 'Ctrl+Enter',
  'Primero corrige los errores de arriba': 'Fix the errors above first',
  'Volver a la sugerida': 'Back to the suggested one',
  'Probando…': 'Trying it…',
  'Datos de ejemplo': 'Sample data',
  'Se prueba en una base vacía de {motor} que se crea en tu navegador y se borra al terminar, con filas inventadas. Nunca toca tu base real.':
    'It runs on an empty {motor} database created in your browser and deleted when it finishes, with made-up rows. It never touches your real database.',
  'Se prueba en una base vacía de {motor} que se crea en el servidor de Esquemia y se borra al terminar, con datos inventados. Nunca toca tu base real.':
    'It runs on an empty {motor} database created on the Esquemia server and deleted when it finishes, with made-up data. It never touches your real database.',
  'Aquí se prueban PostgreSQL y SQLite, que corren en tu navegador. Con {motor} se prueba en tu propia instalación de Esquemia.':
    'Here you can try PostgreSQL and SQLite, which run in your browser. With {motor}, you can try things on your own Esquemia installation.',
  'Para probar aquí hace falta un {motor} aparte, que solo sirve para eso. Quien administra Esquemia puede encenderlo.':
    'Trying things here needs a separate {motor} that is only for that. Whoever manages Esquemia can turn it on.',
  'Cómo encenderlo': 'How to turn it on',
  'Documentos de {tabla}': 'Documents of {tabla}',
  'Volver a los inventados': 'Back to the made-up ones',
  '1 documento': '1 document',
  '{n} documentos': '{n} documents',
  '1 fila': '1 row',
  '{n} filas': '{n} rows',
  '{campo} de la fila {n}': '{campo} of row {n}',
  automático: 'automatic',
  'Quitar la fila {n}': 'Remove row {n}',
  'Agregar fila': 'Add row',
  'Volver a las inventadas': 'Back to the made-up ones',
  'No se pudieron crear las tablas': 'The tables could not be created',
  'No se pudo crear': 'It could not be created',
  'Falló al ejecutarlo': 'It failed when run',
  'línea {n}': 'line {n}',
  'Ir a la línea': 'Go to the line',
  'Funcionó, en {n} ms.': 'It worked, in {n} ms.',
  Mensajes: 'Messages',
  'Lo que devolvió': 'What it returned',
  'Las primeras {n} de {total} filas.': 'The first {n} of {total} rows.',
  'Lo que cambió en': 'What changed in',
  'No devolvió filas ni cambió ninguna.': 'It returned no rows and changed none.',
  Quitar: 'Remove',
  nueva: 'new',
  cambiada: 'changed',
  borrada: 'deleted',
} as const;
