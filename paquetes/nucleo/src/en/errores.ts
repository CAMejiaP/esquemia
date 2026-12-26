/** Lo que se dice cuando el motor rechaza un código. */
export const errores = {
  '{nombre} se escribe distinto en {motor}': '{nombre} is written differently in {motor}',
  'Aquí se escribe así: {otro}': 'Here it is written like this: {otro}',
  'Agrega la comilla donde termina el texto. Lo que sigue se está leyendo como parte de él.':
    'Add the quote where the text ends. Everything after it is being read as part of the text.',
  'El cuerpo empieza y termina con {dolares}: ponlo después del último END.':
    'The body starts and ends with {dolares}: put it after the last END.',
  'Cada /* termina con su */.': 'Every /* ends with its */.',
  'DELIMITER no hace falta aquí': 'DELIMITER is not needed here',
  'Es una orden del programa de consola. Esquemia la agrega sola en el script.':
    'It is a command of the console program. Esquemia adds it to the script by itself.',
  '{palabra} no va dentro del objeto': '{palabra} does not go inside the object',
  'Separa objetos en un script. Lo que sigue va en otro objeto.':
    'It separates objects in a script. What follows goes in another object.',
  'La función termina con ; antes del CREATE TRIGGER.':
    'The function ends with ; before CREATE TRIGGER.',
  'Faltan los paréntesis después del nombre': 'The parentheses after the name are missing',
  'Ahí van los parámetros. Si no recibe ninguno, quedan vacíos.':
    'The parameters go there. If it takes none, leave them empty.',
  'Oracle no admite los paréntesis vacíos': 'Oracle does not accept empty parentheses',
  'Si no recibe parámetros, el nombre va solo.': 'If it takes no parameters, the name goes alone.',
  'Aquí va {palabra}, no {otra}': 'This should be {palabra}, not {otra}',
  'Falta decir qué devuelve la función': 'What the function returns is missing',
  'Después de los parámetros va {palabra} y el tipo.':
    'After the parameters goes {palabra} and the type.',
  'El cuerpo va entre $$': 'The body goes between $$',
  'Escribe AS $$ antes del BEGIN, y $$ después del último END.':
    'Write AS $$ before BEGIN, and $$ after the last END.',
  'Falta AS antes del cuerpo': 'AS is missing before the body',
  'El cuerpo empieza con AS $$.': 'The body starts with AS $$.',
  'Un cuerpo con BEGIN necesita LANGUAGE plpgsql': 'A body with BEGIN needs LANGUAGE plpgsql',
  'En LANGUAGE sql van solo las consultas, sin BEGIN, variables ni IF.':
    'LANGUAGE sql takes only queries, with no BEGIN, variables or IF.',
  'Falta {palabra} antes del BEGIN': '{palabra} is missing before BEGIN',
  'Separa los parámetros del cuerpo.': 'It separates the parameters from the body.',
  'DECLARE no hace falta aquí': 'DECLARE is not needed here',
  'Las variables van entre IS y BEGIN, sin DECLARE.':
    'Variables go between IS and BEGIN, without DECLARE.',
  'Aquí no va {palabra}': '{palabra} does not go here',
  'Un trigger de Oracle pasa directo a DECLARE o a BEGIN.':
    'An Oracle trigger goes straight to DECLARE or BEGIN.',
  'El cuerpo empieza directo con BEGIN.': 'The body starts directly with BEGIN.',
  'A {nombre} le falta la @': '{nombre} is missing its @',
  'En SQL Server, los parámetros y las variables empiezan con @.':
    'In SQL Server, parameters and variables start with @.',
  'El parámetro {nombre} no tiene tipo': 'The parameter {nombre} has no type',
  'Escribe su tipo después del nombre.': 'Write its type after the name.',
  '{tipo} necesita su tamaño': '{tipo} needs its size',
  'Escribe entre paréntesis cuántas letras caben, como VARCHAR(255).':
    'Write in parentheses how many characters fit, like VARCHAR(255).',
  'El tipo de un parámetro va sin tamaño': 'A parameter’s type goes without a size',
  'En Oracle, el tamaño lo pone quien lo llama.': 'In Oracle, the caller sets the size.',
  '{nombre} no es un tipo del motor': '{nombre} is not a type the engine knows',
  'Revisa cómo está escrito, o usa uno de los que ofrece el editor de tablas.':
    'Check how it is spelled, or use one of those the table editor offers.',
  'En {motor}, un trigger tiene un solo evento': 'In {motor}, a trigger has a single event',
  'Crea otro trigger para el otro evento.': 'Create another trigger for the other event.',
  'Falta FOR EACH ROW': 'FOR EACH ROW is missing',
  'Va después de la tabla, antes de lo que hace el trigger.':
    'It goes after the table, before what the trigger does.',
  '{motor} no tiene triggers {momento}': '{motor} has no {momento} triggers',
  'Usa AFTER, o INSTEAD OF para reemplazar lo que se iba a hacer.':
    'Use AFTER, or INSTEAD OF to replace what was about to happen.',
  'Usa BEFORE o AFTER.': 'Use BEFORE or AFTER.',
  'SQL Server no tiene FOR EACH ROW': 'SQL Server has no FOR EACH ROW',
  'El trigger corre una vez por sentencia, y las filas están en inserted y deleted.':
    'The trigger runs once per statement, and the rows are in inserted and deleted.',
  'Falta el BEGIN': 'BEGIN is missing',
  'En SQLite, lo que hace el trigger va entre BEGIN y END.':
    'In SQLite, what the trigger does goes between BEGIN and END.',
  'El trigger no dice qué función ejecuta': 'The trigger does not say which function it runs',
  'En PostgreSQL, el código va en una función que devuelve trigger, y el trigger termina con EXECUTE FUNCTION y su nombre.':
    'In PostgreSQL, the code goes in a function that returns trigger, and the trigger ends with EXECUTE FUNCTION and its name.',
  'La función se ejecuta con sus paréntesis, aunque no reciba nada.':
    'The function runs with its parentheses, even if it takes nothing.',
  'Los comentarios no empiezan con //': 'Comments do not start with //',
  'Un comentario de una línea empieza con dos guiones y un espacio.':
    'A one-line comment starts with two hyphens and a space.',
  'Para comparar se usa un solo =': 'A single = is used to compare',
  'El == es de otros lenguajes.': '== is from other languages.',
  'Aquí no se usan llaves': 'Braces are not used here',
  'Un IF se escribe IF … THEN … END IF.': 'An IF is written IF … THEN … END IF.',
  'Lo que va junto se escribe entre BEGIN y END.':
    'What goes together is written between BEGIN and END.',
  'TOP es de SQL Server': 'TOP is from SQL Server',
  'Aquí se escribe {otro}, al final de la consulta.':
    'Here you write {otro}, at the end of the query.',
  '{motor} no tiene LIMIT': '{motor} has no LIMIT',
  'Aquí se escribe {otro}, al principio de la consulta.':
    'Here you write {otro}, at the start of the query.',
  '{motor} no tiene {nombre}': '{motor} has no {nombre}',
  'En Oracle, la transacción empieza sola con el primer cambio.':
    'In Oracle, the transaction starts by itself with the first change.',
  'Un trigger de SQLite solo lleva INSERT, UPDATE, DELETE y SELECT. La condición va en WHEN, antes del BEGIN.':
    'A SQLite trigger only takes INSERT, UPDATE, DELETE and SELECT. The condition goes in WHEN, before BEGIN.',
  'En Oracle, {palabra} no va suelto en el código':
    'In Oracle, {palabra} cannot stand alone in the code',
  "Escríbelo como texto: EXECUTE IMMEDIATE '…';": "Write it as text: EXECUTE IMMEDIATE '…';",
  'Esas comillas son de otro motor': 'Those quotes are from another engine',
  'En {motor}, un nombre va solo, o como {ejemplo} si lleva espacios.':
    'In {motor}, a name goes alone, or like {ejemplo} if it has spaces.',
  Cambiarlas: 'Change them',
  'Una variable se cambia con :=': 'A variable is changed with :=',
  'Escríbelo como {ejemplo}': 'Write it like {ejemplo}',
  'Aquí va =, no :=': 'This should be =, not :=',
  'Falta SET': 'SET is missing',
  'Una variable se cambia con SET: {ejemplo}': 'A variable is changed with SET: {ejemplo}',
  'DECLARE va antes del BEGIN': 'DECLARE goes before BEGIN',
  'Pasa esa variable a la parte de arriba, antes del BEGIN.':
    'Move that variable to the top, before BEGIN.',
  'SQL Server no usa THEN ni END IF': 'SQL Server does not use THEN or END IF',
  'Lo que hace el IF va entre BEGIN y END, y si es una sola sentencia, sin nada.':
    'What the IF does goes between BEGIN and END, or alone if it is a single statement.',
  'Falta {palabra}': '{palabra} is missing',
  'Después de la condición del {inicio} va {palabra}.':
    'After the condition of the {inicio} goes {palabra}.',
  'El motor lo nota más adelante, pero lo que falta es el ; de esta línea.':
    'The engine notices it later on, but what is missing is the ; on this line.',
  '{palabra} se escribe separado': '{palabra} is written as two words',
  'Aquí es {otro}.': 'Here it is {otro}.',
  'A este TRY le falta su CATCH': 'This TRY is missing its CATCH',
  'Después de END TRY va BEGIN CATCH … END CATCH, con algo adentro.':
    'After END TRY goes BEGIN CATCH … END CATCH, with something inside.',
  'Sobra un END': 'There is one END too many',
  'Hay más END que BEGIN.': 'There are more ENDs than BEGINs.',
  'Este {palabra} no cierra nada': 'This {palabra} closes nothing',
  'Revisa que su {inicio} esté antes, y que lo de adentro ya esté cerrado.':
    'Check that its {inicio} comes before it, and that what is inside is already closed.',
  'Entre BEGIN y END no hay nada': 'There is nothing between BEGIN and END',
  'Oracle necesita al menos una sentencia. NULL; no hace nada y sirve.':
    'Oracle needs at least one statement. NULL; does nothing and is enough.',
  '{motor} necesita al menos una sentencia.': '{motor} needs at least one statement.',
  'El BEGIN de la línea {n} no tiene su END.': 'The BEGIN on line {n} has no END.',
  'ELSE IF abre otro IF, y le falta su END IF':
    'ELSE IF opens another IF, and its END IF is missing',
  'Para seguir con el mismo IF, se escribe {palabra}.': 'To continue the same IF, write {palabra}.',
  'Cierra el {inicio} de la línea {n}.': 'It closes the {inicio} on line {n}.',
  'El {inicio} de la línea {n} no se cierra. Ponlo donde termina lo que hace.':
    'The {inicio} on line {n} is never closed. Put it where what it does ends.',
  'DELETE no lleva *': 'DELETE does not take *',
  'Siempre borra filas completas: DELETE FROM tabla WHERE …':
    'It always deletes whole rows: DELETE FROM table WHERE …',
  'Va entre la tabla y los campos: UPDATE tabla SET campo = valor.':
    'It goes between the table and the fields: UPDATE table SET field = value.',
  'Falta INTO': 'INTO is missing',
  'Se escribe INSERT INTO y la tabla.': 'Write INSERT INTO and the table.',
  'Falta VALUES': 'VALUES is missing',
  'Va antes de los valores: INSERT INTO tabla (campos) VALUES (valores).':
    'It goes before the values: INSERT INTO table (fields) VALUES (values).',
  '{palabra} es una palabra reservada': '{palabra} is a reserved word',
  'Usa otro nombre, o escríbela entre comillas: {ejemplo}.':
    'Use another name, or write it in quotes: {ejemplo}.',
  '{palabra} va antes de {otra}': '{palabra} goes before {otra}',
  'El orden es SELECT, FROM, WHERE, GROUP BY, HAVING y ORDER BY.':
    'The order is SELECT, FROM, WHERE, GROUP BY, HAVING and ORDER BY.',
  'Falta algo después de {palabra}': 'Something is missing after {palabra}',
  'Escribe la condición o el valor que va ahí, o quita {palabra}.':
    'Write the condition or value that goes there, or remove {palabra}.',
  'La lista del IN está vacía': 'The IN list is empty',
  'Escribe al menos un valor entre los paréntesis, o una consulta.':
    'Write at least one value between the parentheses, or a query.',
  'A BETWEEN le falta su AND': 'BETWEEN is missing its AND',
  'Lleva dos valores: campo BETWEEN 1 AND 10.': 'It takes two values: field BETWEEN 1 AND 10.',
  'IS solo compara con NULL': 'IS only compares with NULL',
  'Para comparar con un valor se usa =.': 'Use = to compare with a value.',
  'A este JOIN le falta su ON': 'This JOIN is missing its ON',
  'Di cómo se unen las tablas: JOIN pedido p ON p.cliente_id = c.id.':
    'Say how the tables join: JOIN orders o ON o.customer_id = c.id.',
  'A este CASE le falta su END': 'This CASE is missing its END',
  'Se escribe CASE WHEN … THEN … ELSE … END.': 'It is written CASE WHEN … THEN … ELSE … END.',
  'Falta una coma': 'A comma is missing',
  'Va antes de {palabra}: separa cada campo o valor de la lista.':
    'It goes before {palabra}: it separates each field or value in the list.',
  Ponerla: 'Add it',
  'Una vista es una sola consulta': 'A view is a single query',
  'Quita lo que está después del punto y coma, o júntalo con UNION ALL.':
    'Remove what comes after the semicolon, or join it with UNION ALL.',
  'DECLARE va al principio': 'DECLARE goes at the start',
  'Todas las variables se declaran justo después del BEGIN, antes de lo demás.':
    'All variables are declared right after BEGIN, before everything else.',
  'El código del SIGNAL va entre comillas': 'The SIGNAL code goes in quotes',
  'EXECUTE no recibe un texto': 'EXECUTE does not take text',
  "Primero se prepara: PREPARE x FROM '…'; EXECUTE x; DEALLOCATE PREPARE x;":
    "Prepare it first: PREPARE x FROM '…'; EXECUTE x; DEALLOCATE PREPARE x;",
  "Se escribe EXECUTE IMMEDIATE '…';": "Write EXECUTE IMMEDIATE '…';",
  "Un texto se ejecuta entre paréntesis: EXEC ('…');": "Text runs inside parentheses: EXEC ('…');",
  'Aquí no puede ir una consulta': 'A query cannot go here',
  'Guárdala antes en una variable con SELECT … INTO, y usa la variable.':
    'Store it first in a variable with SELECT … INTO, and use the variable.',
  'En Oracle, el alias de una tabla va sin AS.': 'In Oracle, a table alias goes without AS.',
  'RAISE necesita decir qué hacer': 'RAISE needs to say what to do',
  "Se escribe RAISE(ABORT, 'texto').": "Write RAISE(ABORT, 'text').",
  'THROW lleva tres datos': 'THROW takes three values',
  "El número, el texto y el estado: THROW 50001, 'texto', 1;":
    "The number, the text and the state: THROW 50001, 'text', 1;",
  'RAISERROR lleva tres datos': 'RAISERROR takes three values',
  "El texto, la gravedad y el estado: RAISERROR('texto', 16, 1);":
    "The text, the severity and the state: RAISERROR('text', 16, 1);",
  'Este ELSE no tiene su IF': 'This ELSE has no IF',
  'El IF solo abarca una sentencia. Si son varias, ponlas entre BEGIN y END.':
    'The IF covers a single statement. If there are several, put them between BEGIN and END.',
  'La función devuelve {tipo}: escribe el valor.': 'The function returns {tipo}: write the value.',
  'Lo que hace va entre BEGIN y END.': 'What it does goes between BEGIN and END.',
  'La consulta de adentro necesita un nombre': 'The inner query needs a name',
  'Escribe un alias después de su paréntesis, como FROM (SELECT …) AS t.':
    'Write an alias after its parenthesis, like FROM (SELECT …) AS t.',
  'Los textos van entre comillas simples': 'Text goes in single quotes',
  'Las comillas dobles son para nombres de campos y tablas.':
    'Double quotes are for field and table names.',
  'En Oracle se escribe :{nombre}': 'In Oracle it is written :{nombre}',
  'Dentro del trigger, la fila lleva dos puntos antes.':
    'Inside the trigger, the row has a colon before it.',
  'WHERE todavía no conoce a {nombre}': 'WHERE does not know {nombre} yet',
  'Es un alias del SELECT, y WHERE va antes. Repite ahí la operación completa.':
    'It is an alias from the SELECT, and WHERE runs first. Repeat the whole expression there.',
  'A esta consulta le falta el FROM': 'This query is missing its FROM',
  'Agrega FROM y la tabla de la que salen los campos.':
    'Add FROM and the table the fields come from.',
  'Guarda lo que da en una variable con INTO. Para mostrar filas, usa una vista o una función.':
    'Store its result in a variable with INTO. To show rows, use a view or a function.',
  'Hay un campo que no está en el GROUP BY': 'A field is not in the GROUP BY',
  'Al usar COUNT, SUM y las demás, cada otro campo del SELECT va también en GROUP BY, o dentro de una de ellas.':
    'When you use COUNT, SUM and the like, every other field in the SELECT also goes in GROUP BY, or inside one of them.',
  'WHERE no puede usar COUNT, SUM ni las demás': 'WHERE cannot use COUNT, SUM and the like',
  'Pon esa condición en HAVING, después del GROUP BY.':
    'Put that condition in HAVING, after GROUP BY.',
  'Hay dos campos con el mismo nombre': 'Two fields have the same name',
  'Ponle otro nombre a uno con AS, como p.id AS pedido_id.':
    'Rename one with AS, like o.id AS order_id.',
  'No hay la misma cantidad de campos en cada parte':
    'The parts do not have the same number of fields',
  'Cada SELECT de un UNION da la misma cantidad, y cada campo de un INTO tiene su variable.':
    'Every SELECT in a UNION gives the same number, and every field of an INTO has its variable.',
  'A un campo de la vista le falta su nombre': 'A field of the view is missing its name',
  'Las operaciones llevan un nombre con AS, como COUNT(*) AS cuantos.':
    'Expressions get a name with AS, like COUNT(*) AS total.',
  'En SQL Server, una vista no lleva ORDER BY': 'In SQL Server, a view does not take ORDER BY',
  'Quítalo, y ordena al consultar la vista.': 'Remove it, and sort when you query the view.',
  'Hay un nombre declarado dos veces': 'A name is declared twice',
  'Quita uno, o ponle otro nombre. Cuentan también los parámetros.':
    'Remove one, or rename it. Parameters count too.',
  'Aquí RETURN no puede llevar un valor': 'RETURN cannot take a value here',
  'Para devolver algo, usa una función, o un parámetro de salida (OUT).':
    'To return something, use a function, or an output parameter (OUT).',
  'Esta función devuelve filas, no un valor': 'This function returns rows, not a value',
  'Usa RETURN QUERY y la consulta, o RETURN NEXT para una fila.':
    'Use RETURN QUERY and the query, or RETURN NEXT for one row.',
  'Esta función devuelve un solo valor, no filas': 'This function returns a single value, not rows',
  'Para devolver filas, di RETURNS TABLE (campo tipo) o RETURNS SETOF tabla.':
    'To return rows, say RETURNS TABLE (field type) or RETURNS SETOF table.',
  'La consulta no da lo mismo que dice devolver la función':
    'The query does not give what the function says it returns',
  'Los campos van en el mismo orden y con el mismo tipo. Conviértelos con CAST si hace falta.':
    'The fields go in the same order and with the same type. Convert them with CAST if needed.',
  'A este RETURN le falta su valor': 'This RETURN is missing its value',
  'Una función devuelve algo en cada RETURN.': 'A function returns something in every RETURN.',
  'Aquí un SELECT no puede mostrar filas': 'A SELECT cannot show rows here',
  'Guarda lo que da en una variable. Para mostrar filas, usa un procedimiento o una vista.':
    'Store its result in a variable. To show rows, use a procedure or a view.',
  'En SQL Server, una función no puede cambiar datos ni lanzar errores':
    'In SQL Server, a function cannot change data or raise errors',
  'Hazlo en un procedimiento.': 'Do it in a procedure.',
  'Falta decir en qué lenguaje está': 'The language it is written in is missing',
  'Agrega LANGUAGE plpgsql antes de AS, o LANGUAGE sql si son solo consultas.':
    'Add LANGUAGE plpgsql before AS, or LANGUAGE sql if it is only queries.',
  'Ese lenguaje no existe': 'That language does not exist',
  'Usa LANGUAGE plpgsql, o LANGUAGE sql si son solo consultas.':
    'Use LANGUAGE plpgsql, or LANGUAGE sql if it is only queries.',
  'La función del trigger tiene que devolver trigger':
    'The trigger’s function has to return trigger',
  'Escribe RETURNS trigger, y termina con RETURN NEW o RETURN OLD.':
    'Write RETURNS trigger, and end with RETURN NEW or RETURN OLD.',
  'La función del trigger terminó sin devolver nada':
    'The trigger’s function ended without returning anything',
  'Agrega RETURN NEW antes del END, o RETURN OLD al borrar. RETURN NULL cancela el cambio.':
    'Add RETURN NEW before END, or RETURN OLD when deleting. RETURN NULL cancels the change.',
  'Aquí no se puede empezar ni terminar una transacción': 'A transaction cannot start or end here',
  'Quítalo: la transacción la maneja quien lo llama.':
    'Remove it: the caller manages the transaction.',
  'El RAISE no tiene un valor por cada %': 'The RAISE does not have a value for each %',
  "Cada % del texto se cambia por un valor: RAISE NOTICE 'Son % de %', uno, dos;":
    "Each % in the text is replaced by a value: RAISE NOTICE '% of %', one, two;",
  'Al RAISE le faltan las comillas': 'The RAISE is missing its quotes',
  "El texto va entre comillas simples: RAISE EXCEPTION 'texto';":
    "The text goes in single quotes: RAISE EXCEPTION 'text';",
  'En PostgreSQL, los textos no se juntan con +': 'In PostgreSQL, text is not joined with +',
  "Se juntan con ||, como 'Hola ' || nombre, o con CONCAT.":
    "Join it with ||, like 'Hello ' || name, or with CONCAT.",
  'INSTEAD OF es solo para vistas': 'INSTEAD OF is only for views',
  'En una tabla, usa BEFORE o AFTER.': 'On a table, use BEFORE or AFTER.',
  'Esa función recibe otra cantidad de valores': 'That function takes a different number of values',
  'Compara cuántos lleva. En otros motores puede ser distinto.':
    'Check how many it takes. Other engines may differ.',
  'Ese número de error no se puede usar': 'That error number cannot be used',
  'En RAISE_APPLICATION_ERROR va uno entre -20999 y -20000.':
    'RAISE_APPLICATION_ERROR takes one between -20999 and -20000.',
  'SQL Server no tiene {nombre}': 'SQL Server has no {nombre}',
  'Las filas están en la tabla {tabla}: úsala en un FROM o un JOIN.':
    'The rows are in the table {tabla}: use it in a FROM or a JOIN.',
  'Sin eso, el trigger corre una vez por sentencia y no tiene :NEW ni :OLD.':
    'Without it, the trigger runs once per statement and has no :NEW or :OLD.',
  'Revisa cómo está escrito. Si es una variable, declárala antes de usarla.':
    'Check how it is spelled. If it is a variable, declare it before using it.',
  'Para que la función devuelva esas filas, va RETURN QUERY antes.':
    'For the function to return those rows, put RETURN QUERY before it.',
  'Un procedimiento no devuelve filas: para eso crea una función con RETURNS TABLE. Para un solo valor usa INTO. PERFORM la ejecuta y descarta lo que da.':
    'A procedure returns no rows: for that, create a function with RETURNS TABLE. For a single value use INTO. PERFORM runs it and discards the result.',
  'Para un solo valor usa INTO, y para devolver filas, RETURNS TABLE con RETURN QUERY. PERFORM la ejecuta y descarta lo que da.':
    'For a single value use INTO, and to return rows, RETURNS TABLE with RETURN QUERY. PERFORM runs it and discards the result.',
  'Cambiar por PERFORM y descartar las filas': 'Change to PERFORM and discard the rows',
} as const;
