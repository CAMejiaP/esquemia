/** El editor de vistas, funciones, procedimientos y triggers: sugerencias y errores explicados. */
export const codigo = {
  'Agrega el ) donde termina la lista o la función.':
    'Add the ) where the list or the function ends.',
  'Agrega un RETURN con su valor antes del END, también en los caminos de cada IF.':
    'Add a RETURN with its value before the END, also in every IF branch.',
  'Agrega un RETURN con su valor antes del END.': 'Add a RETURN with its value before the END.',
  'Agrega una condición al WHERE para que quede una sola, o usa un límite.':
    'Add a condition to the WHERE so only one is left, or use a limit.',
  'Agrega una condición que lo detenga.': 'Add a condition that stops it.',
  'Agregarlo como parámetro': 'Add it as a parameter',
  'Al agregar solo hay NEW, y al borrar solo hay OLD. Revisa cuándo se ejecuta el trigger.':
    'On insert there is only NEW, and on delete there is only OLD. Check when the trigger runs.',
  'Apunta a una fila que no existe, o que otra tabla todavía usa':
    'It points to a row that does not exist, or that another table still uses',
  'Aquí ya no se puede cambiar la fila': 'The row can no longer be changed here',
  'Cada BEGIN termina con su END, cada IF con END IF y cada LOOP con END LOOP.':
    'Each BEGIN ends with its END, each IF with END IF and each LOOP with END LOOP.',
  'Cambia la fila con NEW antes de guardar (BEFORE), sin volver a usar su tabla.':
    'Change the row through NEW before saving (BEFORE), without using its table again.',
  'Cambiar por {nombre}': 'Change to {nombre}',
  'Compara cuántos valores recibe y de qué tipo son con los de su {clase}.':
    'Compare how many values it takes and their types with those of its {clase}.',
  'Compara lo que se ejecuta con los parámetros de la izquierda.':
    'Compare what runs with the parameters on the left.',
  'Compara valores del mismo tipo, o conviértelo con CAST.':
    'Compare values of the same type, or convert it with CAST.',
  'Dale un valor a ese campo, o déjalo opcional en su tabla.':
    'Give that field a value, or make it optional in its table.',
  'Declárala antes de usarla: DECLARE {nombre} y su tipo.':
    'Declare it before using it: DECLARE {nombre} and its type.',
  'El motor no entendió lo que hay en «{palabra}»':
    'The engine did not understand what is at “{palabra}”',
  'El motor señala {palabra}, pero lo que falta es el ; de antes.':
    'The engine points at {palabra}, but what is missing is the ; before it.',
  'El texto termina antes de lo que esperaba el motor':
    'The text ends before the engine expected it to',
  'El trigger usa la misma tabla que lo hizo ejecutarse':
    'The trigger uses the same table that made it run',
  'El valor no cabe donde se quiere guardar': 'The value does not fit where it is being saved',
  'En el diagrama no hay una tabla ni una vista con ese nombre.':
    'There is no table or view with that name in the diagram.',
  'Es un campo de {tabla}, y esta consulta no la usa.':
    'It is a field of {tabla}, and this query does not use it.',
  'Esa fila no existe en este evento': 'That row does not exist in this event',
  'Escribe antes de qué tabla es, como tabla.campo. Si es un parámetro, ponle otro nombre.':
    'Write which table it belongs to first, as in table.field. If it is a parameter, give it another name.',
  'Este SELECT no guarda lo que da': 'This SELECT does not store its result',
  'Falta el valor de un campo obligatorio': 'A required field has no value',
  'Falta un END': 'An END is missing',
  'Falta un punto y coma al final': 'A semicolon is missing at the end',
  'Guarda lo que da en una variable con INTO, devuélvelo con RETURN QUERY, o cámbialo por PERFORM si no lo necesitas.':
    'Store its result in a variable with INTO, return it with RETURN QUERY, or change it to PERFORM if you do not need it.',
  'Guarda lo que da en una variable con INTO, o quítalo si no lo necesitas.':
    'Store its result in a variable with INTO, or remove it if you do not need it.',
  'Guarda lo que da en una variable: SELECT campo INTO variable FROM tabla.':
    'Store its result in a variable: SELECT field INTO variable FROM table.',
  'Hay más de una cosa con ese nombre, y el motor no sabe cuál es':
    'More than one thing has that name, and the engine cannot tell which one it is',
  'Hay un paréntesis sin cerrar': 'There is an unclosed parenthesis',
  'La consulta dio más de una fila, y solo se esperaba una':
    'The query returned more than one row, and only one was expected',
  'La consulta no encontró ninguna fila': 'The query found no rows',
  'La función nunca devuelve nada': 'The function never returns anything',
  'La función terminó sin devolver nada': 'The function ended without returning anything',
  'La más parecida del diagrama es {otro}.': 'The closest one in the diagram is {otro}.',
  'La más parecida es {otro}.': 'The closest one is {otro}.',
  'La tabla {nombre} no existe': 'Table {nombre} does not exist',
  'Mira esa palabra y la anterior: suele faltar o sobrar una coma, un punto y coma o un paréntesis.':
    'Look at that word and the one before it: usually a comma, a semicolon or a parenthesis is missing or extra.',
  'Mira la condición de ese campo en su tabla, o usa otro valor.':
    "Look at that field's condition in its table, or use another value.",
  'No es un campo de esta consulta, ni un parámetro, ni una variable.':
    'It is not a field of this query, a parameter or a variable.',
  'No es un campo de esta consulta, ni un parámetro, ni una variable. Si es un dato que se recibe, agrégalo como parámetro.':
    'It is not a field of this query, a parameter or a variable. If it is a value to be received, add it as a parameter.',
  'No es un campo de esta consulta, ni un parámetro, ni una variable. ¿Era {otro}?':
    'It is not a field of this query, a parameter or a variable. Did you mean {otro}?',
  'No es un campo de las tablas de esa consulta, ni un parámetro, ni una variable. Revisa cómo está escrito.':
    'It is not a field of the tables in that query, a parameter or a variable. Check how it is spelled.',
  'No hay la misma cantidad de campos que de valores':
    'The number of fields and the number of values do not match',
  'No hay una función o un procedimiento que se llame {nombre}':
    'There is no function or procedure called {nombre}',
  'Para cambiar la fila, el trigger se ejecuta antes de guardar (BEFORE).':
    'To change the row, the trigger has to run before saving (BEFORE).',
  Ponerlo: 'Add it',
  'Quita ese paréntesis, o abre el que le falta.':
    'Remove that parenthesis, or open the one it is missing.',
  'Quita la coma que está antes de {palabra}.': 'Remove the comma before {palabra}.',
  Quitarla: 'Remove it',
  Quitarlo: 'Remove it',
  'Revisa cómo está escrito. Al escribir $ aparecen los que hay.':
    'Check how it is spelled. Typing $ shows the available ones.',
  'Revisa cómo está escrito. Si está en tu base, agrégalo al diagrama para probar con él.':
    'Check how it is spelled. If it is in your database, add it to the diagram to test with it.',
  'Revisa la última sentencia: suele faltar un valor, un END o un paréntesis.':
    'Check the last statement: usually a value, an END or a parenthesis is missing.',
  'Revisa que cada campo de la lista tenga su valor, en el mismo orden.':
    'Check that every field in the list has its value, in the same order.',
  'Revisa que los ciclos tengan cómo terminar.': 'Check that every loop has a way to end.',
  'Se dividió entre cero': 'There was a division by zero',
  'Se llama a sí mismo sin parar': 'It keeps calling itself',
  'Se llamó con otra cantidad de parámetros, o de otro tipo':
    'It was called with a different number of parameters, or of another type',
  'Se quiso guardar un valor que ya existe y no se puede repetir':
    'It tried to save a value that already exists and cannot be repeated',
  'Sobra un paréntesis de cierre': 'There is an extra closing parenthesis',
  'Sobra una coma': 'There is an extra comma',
  'Tardó demasiado y se detuvo': 'It took too long and was stopped',
  'Tiene estos: {campos}.': 'It has these: {campos}.',
  'Un valor no cumple una condición de la tabla': 'A value does not meet a condition of the table',
  'Un valor no es del tipo que se esperaba': 'A value is not of the expected type',
  'Una tabla no existe': 'A table does not exist',
  'Usa NULLIF(valor, 0) en el divisor, o revisa antes que no sea cero.':
    'Use NULLIF(value, 0) in the divisor, or check first that it is not zero.',
  'Usa otro valor en lo que se ejecuta, o cambia los datos de ejemplo de abajo.':
    'Use another value in what runs, or change the sample data below.',
  'Usa un tipo más grande, o un valor más corto.': 'Use a larger type, or a shorter value.',
  'Usa un valor que esté en los datos de ejemplo de la otra tabla, o agrégalo ahí abajo.':
    "Use a value that is in the other table's sample data, or add it below.",
  'Usa un valor que esté en los datos de ejemplo, o decide qué hacer cuando no hay filas.':
    'Use a value that is in the sample data, or decide what to do when there are no rows.',
  '{nombre} no es una variable declarada': '{nombre} is not a declared variable',
  '{nombre} no está declarado': '{nombre} is not declared',
  '{nombre} no existe': '{nombre} does not exist',
  '{nombre} no se pudo llamar con esos valores': '{nombre} could not be called with those values',
  '{palabra} no es un paso ni un operador de MongoDB':
    '{palabra} is not a MongoDB stage or operator',
  '{palabra} no es una palabra del motor': '{palabra} is not a word the engine knows',
  '{tabla} no tiene el campo {campo}': '{tabla} does not have the field {campo}',
  '¿Era {otro}?': 'Did you mean {otro}?',
  'El número de ese campo lo pone el motor': 'The database sets that field’s number itself',
  'Quita ese campo y su valor del INSERT o del UPDATE.':
    'Remove that field and its value from the INSERT or UPDATE.',
  'Esta consulta no usa ninguna tabla que se llame {nombre}':
    'This query uses no table called {nombre}',
  'Las que usa son: {tablas}.': 'It uses these: {tablas}.',
  'En $group, cada campo nuevo necesita una operación':
    'In $group, each new field needs an operation',
  'Escríbelo como total: { $sum: "$precio" }. Solo _id va sin operación.':
    'Write it like total: { $sum: "$price" }. Only _id goes without one.',
  'A $group le falta el _id': '$group is missing its _id',
  'Di por qué campo se agrupa, o pon _id: null para juntar todo.':
    'Say which field to group by, or use _id: null to put everything together.',
  'Revisa antes el divisor con $cond.': 'Check the divisor first with $cond.',
  'En la línea {linea} arma una consulta al ejecutarse: no se puede saber qué tablas usa ahí.':
    'On line {linea} it builds a query when it runs: there is no way to know which tables it uses there.',
} as const;
