/** Las frases de revisar sin ejecutar, y su inglés. */
export const revisar = {
  'MongoDB no tiene el paso {palabra}': 'MongoDB does not have the stage {palabra}',
  'MongoDB no tiene el operador {palabra}': 'MongoDB does not have the operator {palabra}',
  'Revisa cómo está escrito. Al escribir $ aparecen los que hay.':
    'Check how it is spelled. Typing $ shows the ones there are.',
  '{palabra} lleva sus datos entre llaves': '{palabra} takes its data inside braces',
  'Recibe estos: {datos}.': 'It takes these: {datos}.',
  'Se escribe {palabra}: { … }.': 'It is written {palabra}: { … }.',
  '{palabra} lleva una lista': '{palabra} takes a list',
  'Va entre corchetes: {palabra}: [ … ].': 'It goes inside brackets: {palabra}: [ … ].',
  '{palabra} lleva un número': '{palabra} takes a number',
  'Se escribe sin comillas, como {palabra}: 10.':
    'It is written without quotes, like {palabra}: 10.',
  '{palabra} no puede recibir {valor}': '{palabra} cannot take {valor}',
  'Si es un campo, empieza con $, como "$precio". Si es un número, va sin comillas.':
    'If it is a field, it starts with $, like "$price". If it is a number, it goes without quotes.',
  'Mira qué recibe: aquí esperaba un valor de otro tipo.':
    'Check what it takes: a value of another type was expected here.',
  '{palabra} no recibe {dato}': '{palabra} does not take {dato}',
  'A {palabra} le falta {dato}': '{palabra} is missing {dato}',
  'Agrégalo entre sus llaves: ese dato es obligatorio.':
    'Add it inside its braces: that one is required.',
  '{palabra} no lleva esa cantidad de valores': '{palabra} does not take that many values',
  'Lleva {n}, y aquí hay {hay}.': 'It takes {n}, and there are {hay} here.',
  'Lleva {n} o más, y aquí hay {hay}.': 'It takes {n} or more, and there are {hay} here.',
  '{palabra} va solo en sus llaves': '{palabra} goes alone inside its braces',
  'Pon lo demás afuera, o en otro objeto.': 'Move the rest outside, or into another object.',
  'No hay una variable {palabra}': 'There is no variable {palabra}',
  'Un campo lleva un solo $. Con dos, es una variable de $let, $map, $filter o let.':
    'A field takes a single $. With two, it is a variable from $let, $map, $filter or let.',
  '{palabra} no puede quedar vacío': '{palabra} cannot be empty',
  'Agrega adentro al menos un campo.': 'Add at least one field inside.',
  '{palabra} necesita una operación que junte valores':
    '{palabra} needs an operation that combines values',
  'Escríbelo como total: { $sum: "$precio" }. Solo _id va sin operación.':
    'Write it like total: { $sum: "$price" }. Only _id goes without an operation.',
  'La ventana no está completa': 'The window is not complete',
  'Lleva dos límites: window: { documents: ["unbounded", "current"] }.':
    'It takes two bounds: window: { documents: ["unbounded", "current"] }.',
  'Separa los pasos: cada uno va en sus propias llaves.':
    'Split the stages: each one goes in its own braces.',
  '$unwind lleva el nombre de una lista, con $ al principio':
    '$unwind takes the name of a list, starting with $',
  'Se escribe $unwind: "$productos".': 'It is written $unwind: "$products".',
  'El orden de {campo} es 1 o -1': 'The order of {campo} is 1 or -1',
  '1 es de menor a mayor, y -1 de mayor a menor.': '1 is ascending, and -1 is descending.',
  '$project no puede dejar unos campos y quitar otros':
    '$project cannot keep some fields and drop others',
  'Deja solo los que quieres con 1, o quita los que sobran con 0. Solo _id se puede mezclar.':
    'Keep only the ones you want with 1, or drop the extra ones with 0. Only _id can be mixed.',
  'El analizador no entendió esta línea': 'The analyzer did not understand this line',
  'Mira esta línea y el final de la anterior.': 'Check this line and the end of the one before.',
  'El motor no aceptaría esta línea': 'The engine would not accept this line',
  'Es una regla del motor. Abajo está con sus palabras.':
    'It is a rule of the engine. Below it is in its own words.',
  'Eso no tiene ese campo': 'That does not have that field',
  'Revisa cómo está escrito el nombre que va después del punto.':
    'Check how the name after the dot is spelled.',
  'Aquí no hay una tabla con ese nombre': 'There is no table with that name here',
  'Usa el nombre o el alias que tiene la tabla en el FROM de esta consulta.':
    'Use the name or alias the table has in the FROM of this query.',
  'Esta consulta de adentro debe dar un solo campo': 'This inner query must return a single field',
  'Deja uno en su SELECT, o usa EXISTS si solo quieres saber si hay filas.':
    'Leave one in its SELECT, or use EXISTS if you only want to know whether there are rows.',
  'Esa función no recibe esa cantidad de valores': 'That function does not take that many values',
  'Cuenta los que lleva entre los paréntesis.': 'Count the ones inside its parentheses.',
  'Hay dos tablas con el mismo nombre en esta consulta':
    'There are two tables with the same name in this query',
  'Ponle un alias distinto a cada una.': 'Give each one a different alias.',
  'El ORDER BY dice un número de campo que no hay':
    'The ORDER BY gives a field number that does not exist',
  'Usa un número que esté en el SELECT, o el nombre del campo.':
    'Use a number that is in the SELECT, or the name of the field.',
  'La vista no lleva tantos nombres como campos': 'The view does not have as many names as fields',
  'Pon un nombre por cada campo del SELECT.': 'Put one name for each field of the SELECT.',
  'Este SELECT guarda en una variable y además muestra campos':
    'This SELECT stores into a variable and also shows fields',
  'Haz las dos cosas en consultas separadas.': 'Do the two things in separate queries.',
  'El FETCH no guarda la misma cantidad que da el cursor':
    'The FETCH does not store as many values as the cursor returns',
  'Pon una variable por cada campo del cursor, en el mismo orden.':
    'Put one variable for each field of the cursor, in the same order.',
  'Una función con OVER no puede ir aquí': 'A function with OVER cannot go here',
  'Solo va en el SELECT o en el ORDER BY. Para filtrar por ella, ponla en una consulta de adentro.':
    'It only goes in the SELECT or the ORDER BY. To filter by it, put it in an inner query.',
  'Los valores de :OLD no se pueden cambiar': 'The :OLD values cannot be changed',
  'Son los de antes. Cambia los de :NEW, en un trigger BEFORE.':
    'They are the previous ones. Change the :NEW ones, in a BEFORE trigger.',
  'Ahí no se puede guardar un valor': 'A value cannot be stored there',
  'Es una constante, un parámetro de entrada o el índice de un ciclo. Usa una variable.':
    'It is a constant, an input parameter or a loop index. Use a variable.',
  'Ese número de error está fuera de lo permitido': 'That error number is out of range',
  'En SQL Server va de 50000 en adelante, y en Oracle de -20000 a -20999.':
    'In SQL Server it starts at 50000, and in Oracle it goes from -20000 to -20999.',
  'Una función no puede usar tablas temporales': 'A function cannot use temporary tables',
  'Usa una variable de tabla, o hazlo en un procedimiento.':
    'Use a table variable, or do it in a procedure.',
  'No hay un cursor con ese nombre': 'There is no cursor with that name',
  'Decláralo antes, o revisa cómo está escrito.': 'Declare it first, or check how it is spelled.',
  'Aquí no puede ir una consulta': 'A query cannot go here',
  'Guarda antes su resultado en una variable.': 'Store its result in a variable first.',
  'Este RETURN no puede llevar un valor': 'This RETURN cannot have a value',
  'Quita el valor, o hazlo en una función.': 'Remove the value, or do it in a function.',
  'El INSERT no lleva tantos valores como campos':
    'The INSERT does not have as many values as fields',
  'Pon un valor por cada campo, en el mismo orden.':
    'Put one value for each field, in the same order.',
  'Si algún divisor llega a ser cero.': 'Whether a divisor ever becomes zero.',
  'Si algún dato no se puede convertir al tipo que se le pide.':
    'Whether some value cannot be converted to the type asked for.',
  'Si una consulta que debe dar una sola fila no da ninguna, o da varias.':
    'Whether a query that must return a single row returns none, or several.',
  'Si una fila repite una clave, deja vacío un campo obligatorio o no cabe en su tipo.':
    'Whether a row repeats a key, leaves a required field empty or does not fit its type.',
  'Si otra tabla todavía usa una fila que se borra.':
    'Whether another table still uses a row being deleted.',
  'La consulta que se arma al ejecutarse: aquí solo se ve como un texto.':
    'The query built at run time: here it is only seen as text.',
  'En qué casos se dispara el error que lanza tu código.':
    'When the error your code raises is triggered.',
  'Si un número está guardado como texto: $sum y $avg no lo cuentan, y no avisan.':
    'Whether a number is stored as text: $sum and $avg do not count it, and do not warn.',
  'Qué devuelve con tus datos, y si es lo que esperas.':
    'What it returns with your data, and whether it is what you expect.',
  'Qué filas devuelve o cambia con tus datos, y si es lo que esperas.':
    'Which rows it returns or changes with your data, and whether it is what you expect.',
  'Si tu base tiene {nombres}: no está en el diagrama.':
    'Whether your database has {nombres}: it is not in the diagram.',
  'Si un campo no existe: MongoDB no avisa, y lo deja vacío.':
    'Whether a field does not exist: MongoDB does not warn, and leaves it empty.',
  'Permisos, bloqueos, cuánto tarda y lo que cambia entre versiones de {motor}.':
    'Permissions, locks, how long it takes and what changes between versions of {motor}.',
  'Se leyó con el analizador que publica Microsoft.':
    'It was read with the parser Microsoft publishes.',
  'Se leyó con una gramática abierta de PL/SQL.': 'It was read with an open PL/SQL grammar.',
  'Se comparó con la lista de operadores que publica MongoDB.':
    'It was compared with the list of operators MongoDB publishes.',
  'Revisando el código…': 'Checking the code…',
  'No se pudo cargar el analizador.': 'The analyzer could not be loaded.',
  'Intentar otra vez': 'Try again',
  'Volver a mostrar los que quitaste ({n})': 'Show the ones you dismissed again ({n})',
  'Revisado sin ejecutar: qué falta comprobar': 'Checked without running: what is left to verify',
  'Revisado sin ejecutar': 'Checked without running',
  'Pasos y operadores': 'Stages and operators',
  'Nombres y tipos': 'Names and types',
  Sintaxis: 'Syntax',
  'por corregir': 'to fix',
  '{n} por corregir': '{n} to fix',
  'sin revisar': 'not checked',
  'al corregir la sintaxis': 'once the syntax is fixed',
  bien: 'OK',
  'Lo que solo se sabe al ejecutar': 'What is only known by running it',
  'Revisar no es ejecutar. Antes de usarlo, prueba esto en un {motor} tuyo:':
    'Checking is not running. Before using it, test this on a {motor} of your own:',
  'Para ejecutarlo de verdad': 'To really run it',
  'El analizador dijo:': 'The analyzer said:',
  'No es un error': 'Not an error',
  '{motor} corre en tu navegador, pero esta página todavía no está lista para eso. Vuelve a cargarla; si sigue igual, prueba en otro navegador.':
    '{motor} runs in your browser, but this page is not ready for that yet. Reload it; if it stays the same, try another browser.',
  '{motor} corre en tu navegador solo si Esquemia se abre con https, o en este mismo equipo con localhost. También sirve un {motor} de prueba, que puede encender quien administra Esquemia.':
    '{motor} runs in your browser only if Esquemia is opened with https, or on this same computer with localhost. A test {motor} also works, which whoever runs Esquemia can turn on.',
  '{motor} no corre en un navegador. En tu propia instalación de Esquemia se puede encender uno de prueba, y «Probar» lo usa con filas de ejemplo.':
    '{motor} does not run in a browser. In your own Esquemia installation a test one can be turned on, and “Try it” uses it with sample rows.',
  'Dos campos se llaman {nombre}, y aquí se ve el mismo valor en los dos. Ponles un alias.':
    'Two fields are named {nombre}, and the same value is shown for both here. Give them an alias.',
  'Lo ejecuta entero en una base vacía que se borra al terminar':
    'Runs all of it in an empty database that is deleted at the end',
  'Lee todo el código y busca errores, sin ejecutarlo':
    'Reads all the code and looks for errors, without running it',
  Revisar: 'Check',
  'Ejecutar el script': 'Run the script',
  'Usar cada objeto una vez': 'Use each object once',
  'No hay vistas, funciones, procedimientos ni triggers':
    'There are no views, functions, procedures or triggers',
  'Fallaron: {nombres}': 'These failed: {nombres}',
  '{n} bien, con {filas} filas inventadas': '{n} fine, with {filas} made-up rows',
  'El script cambió desde que se revisó. Revísalo otra vez.':
    'The script changed since it was checked. Check it again.',
  'El script se crea, pero algo falla al usarlo': 'The script runs, but something fails when used',
  'El script funciona': 'The script works',
  'Puede ser por las filas inventadas: pruébalo con las tuyas en «Probar».':
    'It may be because of the made-up rows: try it with your own under “Try it”.',
  'Se ejecutó entero en una base vacía de {motor} que ya se borró. Que funcione no dice que haga lo que esperas: mira el resultado de cada objeto en «Probar».':
    'All of it ran in an empty {motor} database that is already deleted. Working does not mean it does what you expect: look at the result of each object under “Try it”.',
  'Abrir {nombre}': 'Open {nombre}',
  'Hay un error por corregir': 'There is one error to fix',
  'Hay {n} errores por corregir': 'There are {n} errors to fix',
  'No se encontraron errores': 'No errors found',
  'Revisado, no ejecutado.': 'Checked, not run.',
  '{motor} no corre aquí: se leyó el código, pero no se creó ninguna base.':
    '{motor} does not run here: the code was read, but no database was created.',
  '{nombre}, línea {n}': '{nombre}, line {n}',
  'Hay algo que no se entiende en la línea {n} del script':
    'Something cannot be understood on line {n} of the script',
  'Tu código usa esto, que no está en el diagrama: {nombres}.':
    'Your code uses this, which is not in the diagram: {nombres}.',
  'Antes de usarlo, ejecútalo en un {motor} de prueba. Ahí se ve:':
    'Before using it, run it on a test {motor}. That is where you see:',
  'Si tu versión de {motor} acepta todo lo que lleva.':
    'Whether your version of {motor} accepts everything in it.',
  'Se cortó a los {n} segundos: algún código puede tener un ciclo que nunca termina. Prueba cada uno por separado con «Probar».':
    'Stopped after {n} seconds: some code may have a loop that never ends. Test each one separately with “Try it”.',
  'Se ejecuta': 'Runs here',
  'Solo se revisa': 'Checked only',
  'No se ejecuta aquí': 'Does not run here',
  'Tu código se ejecuta entero, en un {motor} de prueba de esta instalación.':
    'Your code runs in full, on a test {motor} of this installation.',
  'Tu código se ejecuta entero en tu navegador, en una base que se borra al terminar.':
    'Your code runs in full in your browser, in a database that is deleted at the end.',
  'Tu código se revisa para encontrar errores, pero no se ejecuta: antes de usarlo, pruébalo en un {motor} tuyo.':
    'Your code is checked for errors, but it does not run: before using it, test it on a {motor} of your own.',
  '{motor} se ejecuta en tu navegador solo si Esquemia se abre con https o con localhost.':
    '{motor} runs in your browser only if Esquemia is opened with https or localhost.',
};
