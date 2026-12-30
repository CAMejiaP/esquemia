import type { ClaseObjeto } from '../../paquetes/nucleo/src/index.ts';
import { MAS_ORACLE } from './mas-oracle.ts';
import { MAS_SQLSERVER } from './mas-sqlserver.ts';

type Propio = [nombre: string, clase: ClaseObjeto, sql: string, llamada: string];

const MYSQL: Propio[] = [
  [
    'total al agregar pedido',
    'trigger',
    `CREATE TRIGGER caso AFTER INSERT ON pedido FOR EACH ROW
BEGIN
  UPDATE cliente SET saldo = COALESCE(saldo, 0) + NEW.\`total final\` WHERE id = NEW.cliente_id;
END`,
    'INSERT INTO pedido (cliente_id, `total final`) VALUES (1, 50), (2, 25);\nSELECT * FROM cliente ORDER BY id;',
  ],
  [
    'no deja borrar con total',
    'trigger',
    `CREATE TRIGGER caso BEFORE DELETE ON pedido FOR EACH ROW
BEGIN
  IF OLD.\`total final\` > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'tiene total';
  END IF;
END`,
    'UPDATE pedido SET `total final` = 9 WHERE id = 1;\nDELETE FROM pedido WHERE id = 1;',
  ],
  [
    'transaccion con error',
    'procedimiento',
    `CREATE PROCEDURE caso()
BEGIN
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; SELECT 'deshecho' AS que; END;
  START TRANSACTION;
  UPDATE cliente SET saldo = 999;
  INSERT INTO pedido (cliente_id) VALUES (123456);
  COMMIT;
END`,
    'CALL caso();\nSELECT id, saldo FROM cliente ORDER BY id;',
  ],
  [
    'factorial con ciclo',
    'funcion',
    `CREATE FUNCTION caso(n INT) RETURNS BIGINT DETERMINISTIC
BEGIN
  DECLARE r BIGINT DEFAULT 1;
  WHILE n > 1 DO SET r = r * n, n = n - 1; END WHILE;
  RETURN r;
END`,
    'SELECT caso(5) AS a, caso(0) AS b, caso(20) AS c;',
  ],
  [
    'desborde de tipo',
    'procedimiento',
    `CREATE PROCEDURE caso(IN p INT)
BEGIN
  DECLARE v TINYINT;
  SET v = p;
  SELECT v;
END`,
    'CALL caso(100);\nCALL caso(1000);',
  ],
  [
    'sql dinamico',
    'procedimiento',
    `CREATE PROCEDURE caso(IN t VARCHAR(64))
BEGIN
  SET @s = CONCAT('SELECT COUNT(*) AS n FROM ', t);
  PREPARE p FROM @s; EXECUTE p; DEALLOCATE PREPARE p;
END`,
    "CALL caso('cliente');",
  ],
  [
    'fechas y textos',
    'funcion',
    `CREATE FUNCTION caso(d DATE) RETURNS VARCHAR(80) DETERMINISTIC
RETURN CONCAT(DATE_FORMAT(d, '%d/%m/%Y'), ' ', UPPER(SUBSTRING('esquemia', 1, 3)), ' ', DATEDIFF('2026-12-31', d))`,
    "SELECT caso('2026-02-10') AS t, 7/2 AS d, 7 DIV 2 AS e, '10' + 5 AS s, 'a' = 'A' AS igual;",
  ],
];

const SQLSERVER: Propio[] = [
  [
    'trigger con varias filas',
    'trigger',
    `CREATE TRIGGER caso ON pedido AFTER INSERT, DELETE AS
BEGIN
  SET NOCOUNT ON;
  UPDATE c SET saldo = ISNULL(c.saldo, 0) + ISNULL(i.s, 0) - ISNULL(d.s, 0)
  FROM cliente c
  LEFT JOIN (SELECT cliente_id, SUM([total final]) s FROM inserted GROUP BY cliente_id) i ON i.cliente_id = c.id
  LEFT JOIN (SELECT cliente_id, SUM([total final]) s FROM deleted GROUP BY cliente_id) d ON d.cliente_id = c.id
  WHERE i.s IS NOT NULL OR d.s IS NOT NULL;
END`,
    'UPDATE cliente SET saldo = 0;\nINSERT INTO pedido (cliente_id, [total final]) VALUES (1, 50), (2, 25), (1, 5);\nSELECT id, saldo FROM cliente ORDER BY id;',
  ],
  [
    'trigger que deshace',
    'trigger',
    `CREATE TRIGGER caso ON cliente AFTER UPDATE AS
BEGIN
  IF UPDATE(saldo) AND EXISTS (SELECT 1 FROM inserted WHERE saldo < 0)
  BEGIN
    RAISERROR('No puede ser negativo', 16, 1);
    ROLLBACK TRANSACTION;
  END
END`,
    'UPDATE cliente SET saldo = -5 WHERE id = 1;',
  ],
  [
    'en lugar de borrar',
    'trigger',
    `CREATE TRIGGER caso ON pedido INSTEAD OF DELETE AS
BEGIN
  UPDATE p SET [total final] = -1 FROM pedido p JOIN deleted d ON d.id = p.id;
END`,
    'DELETE FROM pedido WHERE id IN (1, 2);\nSELECT id, [total final] FROM pedido ORDER BY id;',
  ],
  [
    'transaccion con error',
    'procedimiento',
    `CREATE PROCEDURE caso AS
BEGIN
  BEGIN TRY
    BEGIN TRAN;
    UPDATE cliente SET saldo = 999;
    INSERT INTO pedido (cliente_id) VALUES (123456);
    COMMIT;
  END TRY
  BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK;
    SELECT ERROR_NUMBER() AS n, ERROR_LINE() AS l, ERROR_PROCEDURE() AS p;
  END CATCH
END`,
    'EXEC caso;\nSELECT id, saldo FROM cliente ORDER BY id;',
  ],
  [
    'salida y retorno',
    'procedimiento',
    `CREATE PROCEDURE caso @a int, @b int OUTPUT AS
BEGIN
  SET @b = @a * 2;
  RETURN 7;
END`,
    'DECLARE @r int, @b int;\nEXEC @r = caso 5, @b OUTPUT;\nSELECT @r AS r, @b AS b;',
  ],
  [
    'funcion de tabla',
    'funcion',
    `CREATE FUNCTION caso(@n int) RETURNS @t TABLE (i int PRIMARY KEY, c int) AS
BEGIN
  DECLARE @i int = 1;
  WHILE @i <= @n BEGIN INSERT INTO @t VALUES (@i, @i * @i); SET @i += 1; END
  RETURN;
END`,
    'SELECT * FROM dbo.caso(4);',
  ],
  [
    'desborde de tipo',
    'procedimiento',
    `CREATE PROCEDURE caso @p int AS
BEGIN
  DECLARE @v tinyint = @p;
  SELECT @v AS v;
END`,
    'EXEC caso 100;\nEXEC caso 1000;',
  ],
  [
    'sql dinamico',
    'procedimiento',
    `CREATE PROCEDURE caso @t sysname AS
BEGIN
  DECLARE @s nvarchar(400) = N'SELECT COUNT(*) AS n FROM ' + QUOTENAME(@t);
  EXEC (@s);
END`,
    "EXEC caso N'cliente';",
  ],
  [
    'fechas y textos',
    'funcion',
    `CREATE FUNCTION caso(@d date) RETURNS varchar(100) AS
BEGIN
  RETURN CONVERT(varchar(10), @d, 103) + ' ' + FORMAT(EOMONTH(@d), 'yyyy-MM-dd') + ' ' + CAST(DATEDIFF(day, @d, '2026-12-31') AS varchar(5));
END`,
    "SELECT dbo.caso('2026-02-10') AS t, 7/2 AS d, '10' + 5 AS s, IIF('a' = 'A', 1, 0) AS igual;",
  ],
  [
    'pivot',
    'vista',
    `CREATE VIEW caso AS
SELECT [1] AS uno, [2] AS dos FROM (SELECT cliente_id, id FROM pedido) s PIVOT (COUNT(id) FOR cliente_id IN ([1], [2])) x`,
    'SELECT * FROM caso;',
  ],
];

export const PROPIOS: Record<'mysql' | 'mariadb' | 'sqlserver' | 'oracle', Propio[]> = {
  mysql: MYSQL,
  mariadb: MYSQL,
  sqlserver: [...SQLSERVER, ...MAS_SQLSERVER],
  oracle: MAS_ORACLE,
};
