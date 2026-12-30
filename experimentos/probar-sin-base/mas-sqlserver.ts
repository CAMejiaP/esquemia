import type { ClaseObjeto } from '../../paquetes/nucleo/src/index.ts';

/** T-SQL menos común, para encontrar dónde se separa el emulador del real. */
const proc = (cuerpo: string, args = '') =>
  `CREATE PROCEDURE caso ${args} AS\nBEGIN\n${cuerpo}\nEND`;
const P = (n: string, cuerpo: string, llamada = 'EXEC caso;', args = ''): Fila => [
  n,
  'procedimiento',
  proc(cuerpo, args),
  llamada,
];
const V = (n: string, q: string): Fila => [
  n,
  'vista',
  `CREATE VIEW caso AS\n${q}`,
  'SELECT * FROM caso;',
];
const T = (n: string, cab: string, cuerpo: string, llamada: string): Fila => [
  n,
  'trigger',
  `CREATE TRIGGER caso ON ${cab} AS\nBEGIN\n${cuerpo}\nEND`,
  llamada,
];
type Fila = [string, ClaseObjeto, string, string];

export const MAS_SQLSERVER: Fila[] = [
  V(
    'cte recursiva',
    'WITH n AS (SELECT 1 AS i UNION ALL SELECT i + 1 FROM n WHERE i < 5) SELECT i, i * i AS c FROM n',
  ),
  V(
    'ventanas',
    'SELECT id, ROW_NUMBER() OVER (ORDER BY id DESC) AS r, SUM([total final]) OVER (ORDER BY id ROWS UNBOUNDED PRECEDING) AS s, NTILE(2) OVER (ORDER BY id) AS q FROM pedido',
  ),
  V(
    'rollup',
    'SELECT cliente_id, SUM([total final]) AS s, GROUPING(cliente_id) AS g FROM pedido GROUP BY ROLLUP (cliente_id)',
  ),
  V(
    'except e intersect',
    'SELECT id FROM cliente EXCEPT SELECT cliente_id FROM pedido WHERE id = 1',
  ),
  V(
    'unpivot',
    'SELECT id, col, val FROM (SELECT id, saldo AS a, saldo * 2 AS b FROM cliente) p UNPIVOT (val FOR col IN (a, b)) u',
  ),
  V(
    'textos',
    "SELECT LEFT('abcdef', 2) AS a, RIGHT('abc', 1) AS b, STUFF('abcdef', 2, 3, 'X') AS c, REPLACE('aAa', 'a', 'z') AS d, CHARINDEX('c', 'abc') AS e, PATINDEX('%[0-9]%', 'ab3') AS f, REPLICATE('x', 3) AS g, LTRIM(RTRIM('  a ')) AS h, LEN('ab  ') AS i, DATALENGTH(N'ab') AS j, REVERSE('abc') AS k",
  ),
  V(
    'numeros',
    'SELECT ROUND(2.345, 2) AS a, CEILING(1.2) AS b, FLOOR(-1.2) AS c, 10 / 4 AS d, 10 % 4 AS e, POWER(2, 10) AS f, CAST(1.0 / 3 AS decimal(9, 4)) AS g, ABS(-5) AS h, SIGN(-3) AS i, CAST(2.5 AS int) AS j, 1.10 * 2.00 AS k, 1e3 AS l, CAST(10 AS money) / 3 AS m',
  ),
  V(
    'fechas',
    "SELECT DATEADD(month, 1, CAST('2026-01-31' AS date)) AS a, DATEDIFF(month, '2026-01-31', '2026-02-01') AS b, DATEPART(weekday, CAST('2026-12-30' AS date)) AS c, YEAR('2026-05-06') AS d, DATENAME(month, '2026-05-06') AS e, CONVERT(varchar(20), CAST('2026-05-06T07:08:09' AS datetime), 120) AS f, DATEFROMPARTS(2026, 2, 3) AS g, ISDATE('2026-13-01') AS h",
  ),
  V(
    'nulos',
    "SELECT NULLIF(1, 1) AS a, COALESCE(NULL, 'x') AS b, CONCAT('a', NULL, 'b') AS c, ISNULL(CAST(NULL AS varchar(2)), 'largo') AS d, CASE WHEN NULL = NULL THEN 1 ELSE 0 END AS e",
  ),
  V(
    'convertir',
    "SELECT TRY_CAST('x' AS int) AS a, TRY_CONVERT(date, '2026-02-30') AS b, CAST('abcdef' AS varchar(3)) AS c, CAST(1234.5678 AS varchar(20)) AS d, CAST(CAST(1.5 AS float) AS varchar(20)) AS e, CAST(0x41 AS varchar(1)) AS f",
  ),
  V('json', 'SELECT j.[key], j.value, j.type FROM OPENJSON(\'{"a":1,"b":[1,2],"c":"x"}\') j'),
  V('json para', 'SELECT (SELECT id, saldo FROM cliente ORDER BY id FOR JSON PATH) AS j'),
  V(
    'xml para',
    "SELECT STUFF((SELECT ',' + CAST(id AS varchar(9)) FROM cliente ORDER BY id FOR XML PATH('')), 1, 1, '') AS x",
  ),
  V('string split', "SELECT value, ordinal FROM STRING_SPLIT('a,b,c', ',', 1)"),
  V('desplazar', 'SELECT id FROM cliente ORDER BY id OFFSET 1 ROWS FETCH NEXT 1 ROWS ONLY'),
  V('top con empates', 'SELECT TOP 1 WITH TIES cliente_id FROM pedido ORDER BY 1'),
  V(
    'like',
    "SELECT id FROM cliente WHERE 'a_c' LIKE 'a[_]c' AND 'abc' LIKE '[a-c]%' AND 'x' NOT LIKE '[^x]'",
  ),
  V('dividir entre cero', 'SELECT id, 1 / (id - 1) AS d FROM cliente'),
  V('texto a numero', "SELECT id FROM cliente WHERE id = 'abc'"),
  P(
    'while con break',
    "  DECLARE @i int = 0;\n  WHILE 1 = 1 BEGIN SET @i += 1; IF @i = 2 CONTINUE; IF @i > 4 BREAK; PRINT CONCAT('v', @i); END",
  ),
  P('goto', "  GOTO fin;\n  PRINT 'no';\n  fin:\n  PRINT 'si';"),
  P(
    'tabla temporal',
    "  CREATE TABLE #t (i int IDENTITY(10, 5), n varchar(9));\n  INSERT #t (n) VALUES ('a'), ('b');\n  SELECT i, n, SCOPE_IDENTITY() AS s, @@ROWCOUNT AS r FROM #t;",
  ),
  P(
    'output inserted',
    '  INSERT INTO cliente (saldo) OUTPUT inserted.id, inserted.saldo VALUES (7), (8);\n  DELETE FROM pedido OUTPUT deleted.id WHERE id = 3;\n  SELECT SCOPE_IDENTITY() AS s, @@IDENTITY AS i;',
  ),
  P(
    'merge completo',
    '  MERGE cliente AS d USING (VALUES (1, 100), (50, 200)) AS o (id, s) ON d.id = o.id\n  WHEN MATCHED THEN UPDATE SET saldo = o.s\n  WHEN NOT MATCHED THEN INSERT (saldo) VALUES (o.s)\n  WHEN NOT MATCHED BY SOURCE AND d.id = 99 THEN DELETE\n  OUTPUT $action AS que, inserted.saldo;',
  ),
  P(
    'puntos de guardado',
    '  BEGIN TRAN;\n  UPDATE cliente SET saldo = 1 WHERE id = 2;\n  SAVE TRAN p;\n  UPDATE cliente SET saldo = 2 WHERE id = 3;\n  ROLLBACK TRAN p;\n  COMMIT;\n  SELECT @@TRANCOUNT AS t;',
  ),
  P(
    'raiserror con formato',
    "  RAISERROR('hay %d de %s', 10, 1, 3, 'x') WITH NOWAIT;\n  RAISERROR('grave %5.2d', 16, 2, 7);\n  PRINT 'sigue';",
  ),
  P(
    'throw relanza',
    '  BEGIN TRY SELECT 1 / 0 AS x; END TRY\n  BEGIN CATCH PRINT ERROR_MESSAGE(); PRINT ERROR_SEVERITY(); THROW; END CATCH',
  ),
  P(
    'unico repetido',
    '  INSERT INTO cliente (saldo) VALUES (1);\n  SET IDENTITY_INSERT cliente ON;\n  INSERT INTO cliente (id, saldo) VALUES (1, 1);',
  ),
  P(
    'no nulo',
    '  INSERT INTO pedido (cliente_id) VALUES (NULL);\n  UPDATE pedido SET id = 5 WHERE id = 1;',
  ),
  P(
    'texto muy largo',
    "  DECLARE @t TABLE (a varchar(3));\n  INSERT @t VALUES ('abcdef');\n  SELECT a FROM @t;",
  ),
  P(
    'cursor hacia atras',
    '  DECLARE c CURSOR SCROLL FOR SELECT id FROM cliente ORDER BY id;\n  DECLARE @i int;\n  OPEN c;\n  FETCH LAST FROM c INTO @i; PRINT @i;\n  FETCH PRIOR FROM c INTO @i; PRINT @i;\n  FETCH ABSOLUTE 1 FROM c INTO @i; PRINT @i;\n  CLOSE c; DEALLOCATE c;',
  ),
  P(
    'update con cursor',
    '  DECLARE c CURSOR FOR SELECT id FROM cliente FOR UPDATE;\n  OPEN c; FETCH NEXT FROM c;\n  UPDATE cliente SET saldo = 77 WHERE CURRENT OF c;\n  CLOSE c; DEALLOCATE c;',
  ),
  P(
    'recursivo',
    '  IF @n <= 0 RETURN;\n  PRINT @n;\n  SET @n -= 1;\n  EXEC caso @n;',
    'EXEC caso 3;',
    '@n int',
  ),
  P(
    'por nombre y omision',
    '  SELECT @a AS a, @b AS b;',
    'EXEC caso @b = 5;\nEXEC caso DEFAULT, 9;',
    '@a int = 3, @b int',
  ),
  P('falta parametro', '  SELECT @a AS a;', 'EXEC caso;', '@a int'),
  P(
    'insert exec',
    "  CREATE TABLE #r (a int);\n  INSERT #r EXEC ('SELECT 4 AS x');\n  SELECT * FROM #r;",
  ),
  P(
    'apply y values',
    '  SELECT c.id, v.k, v.x FROM cliente c CROSS APPLY (VALUES (1, c.saldo), (2, c.saldo * 2)) v (k, x) ORDER BY c.id, v.k;',
  ),
  P(
    'update desde cte',
    '  WITH x AS (SELECT saldo, ROW_NUMBER() OVER (ORDER BY id DESC) AS r FROM cliente) UPDATE x SET saldo = r * 10;',
  ),
  P(
    'asignar en update',
    '  DECLARE @a int = 0;\n  UPDATE cliente SET @a = saldo = saldo + 1 WHERE id = 1;\n  SELECT @a AS a;',
  ),
  P('delay', "  WAITFOR DELAY '00:00:00.010'; PRINT 'ya';"),
  P(
    'secuencia',
    '  CREATE SEQUENCE s START WITH 5 INCREMENT BY 2;\n  SELECT NEXT VALUE FOR s AS a;\n  SELECT NEXT VALUE FOR s AS b;',
  ),
  P(
    'error que no corta',
    "  INSERT INTO pedido (cliente_id) VALUES (999);\n  PRINT 'siguio ' + CAST(@@ERROR AS varchar(9));",
  ),
  P('transaccion abierta', '  BEGIN TRAN;\n  UPDATE cliente SET saldo = 3;'),
  T(
    'update de columna',
    'cliente AFTER UPDATE',
    "  IF UPDATE(saldo) PRINT 'saldo';\n  IF COLUMNS_UPDATED() > 0 PRINT 'algo';\n  SELECT i.id, d.saldo AS antes, i.saldo AS despues FROM inserted i JOIN deleted d ON d.id = i.id ORDER BY i.id;",
    'UPDATE cliente SET saldo = saldo + 1 WHERE id < 3;',
  ),
  T(
    'anidado',
    'cliente AFTER UPDATE',
    "  PRINT CONCAT('nivel ', TRIGGER_NESTLEVEL(), ' filas ', (SELECT COUNT(*) FROM inserted));\n  UPDATE pedido SET [total final] = 0 WHERE cliente_id IN (SELECT id FROM inserted);",
    'UPDATE cliente SET saldo = 1 WHERE id = 1;',
  ),
  T(
    'salta sin filas',
    'cliente AFTER DELETE',
    "  PRINT 'salto';\n  IF NOT EXISTS (SELECT 1 FROM deleted) RETURN;\n  PRINT 'con filas';",
    'DELETE FROM cliente WHERE id = 12345;',
  ),
  T(
    'en lugar de insertar',
    'cliente INSTEAD OF INSERT',
    '  INSERT INTO cliente (saldo) SELECT saldo * 10 FROM inserted;',
    'INSERT INTO cliente (saldo) VALUES (1), (2);\nSELECT id, saldo FROM cliente ORDER BY id;',
  ),
  T(
    'throw en trigger',
    'pedido AFTER INSERT',
    "  IF EXISTS (SELECT 1 FROM inserted WHERE [total final] < 0) THROW 50010, 'negativo', 1;",
    'BEGIN TRY INSERT INTO pedido (cliente_id, [total final]) VALUES (1, -1); END TRY BEGIN CATCH PRINT ERROR_MESSAGE(); PRINT XACT_STATE(); END CATCH;\nSELECT COUNT(*) AS n FROM pedido;',
  ),
  T(
    'context info',
    'cliente AFTER INSERT',
    "  DECLARE @u sysname = CAST(SESSION_CONTEXT(N'quien') AS sysname);\n  PRINT ISNULL(@u, 'nadie');",
    "EXEC sp_set_session_context 'quien', 'ana';\nINSERT INTO cliente (saldo) VALUES (1);",
  ),
];
