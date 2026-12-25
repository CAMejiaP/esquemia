import { probarLaboratorio } from './probar-laboratorio.ts';

probarLaboratorio('sqlserver', {
  mover: `CREATE PROCEDURE mover AS
BEGIN
  UPDATE cliente SET saldo = saldo + 5 WHERE id = 1;
  DELETE FROM pedido WHERE id = 2;
  INSERT INTO cliente (saldo) VALUES (100);
  PRINT 'listo';
END`,
  dice: ['listo'],
  mala: { sql: 'CREATE VIEW v AS\nSELECT nada\nFROM cliente', linea: 2 },
  falla: {
    sql: "CREATE PROCEDURE x AS\nBEGIN\n  THROW 50001, 'no se puede', 1;\nEND",
    linea: 3,
    mensaje: /^no se puede$/,
  },
  trigger: {
    sql: "CREATE TRIGGER x ON cliente\nAFTER INSERT AS\nBEGIN\n  THROW 50001, 'no se puede', 1;\nEND",
    linea: 4,
  },
  ciclo: 'CREATE PROCEDURE x AS\nBEGIN\n  DECLARE @a int; WHILE 1 = 1 SET @a = 1;\nEND',
  muchas: 'SELECT a.name FROM sys.all_columns a, sys.all_columns b;',
  prohibido: [
    'CREATE DATABASE otra;',
    'SELECT * FROM msdb.dbo.sysjobs;',
    "EXEC xp_cmdshell 'id';",
    "BACKUP DATABASE master TO DISK = '/tmp/x.bak';",
    "DECLARE @s nvarchar(400) = 'BACKUP DATABASE ' + DB_NAME() + ' TO DISK = ''/tmp/x.bak'''; EXEC (@s);",
    "CREATE LOGIN x WITH PASSWORD = 'Abc_12345';",
    "SELECT * FROM OPENROWSET(BULK '/etc/passwd', SINGLE_CLOB) AS x;",
    "EXEC sp_configure 'show advanced options', 1;",
  ],
});
