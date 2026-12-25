import { probarLaboratorio } from './probar-laboratorio.ts';

probarLaboratorio('oracle', {
  mover: `CREATE PROCEDURE mover AS
BEGIN
  UPDATE cliente SET saldo = saldo + 5 WHERE id = 1;
  DELETE FROM pedido WHERE id = 2;
  INSERT INTO cliente (saldo) VALUES (100);
  DBMS_OUTPUT.PUT_LINE('listo');
END;`,
  dice: ['listo'],
  mala: { sql: 'CREATE VIEW v AS\nSELECT nada\nFROM cliente', linea: 2 },
  // Una línea vacía también cuenta.
  falla: {
    sql: "CREATE PROCEDURE x AS\nBEGIN\n  \n  RAISE_APPLICATION_ERROR(-20001, 'no se puede');\nEND;",
    linea: 4,
    mensaje: /^ORA-20001: no se puede$/,
  },
  trigger: {
    sql: "CREATE TRIGGER x\nBEFORE INSERT ON cliente\nFOR EACH ROW\nBEGIN\n  RAISE_APPLICATION_ERROR(-20001, 'no se puede');\nEND;",
    linea: 5,
  },
  ciclo: 'CREATE PROCEDURE x AS\nBEGIN\n  LOOP NULL; END LOOP;\nEND;',
  muchas: 'SELECT a.object_name FROM all_objects a, all_objects b',
  prohibido: [
    'SELECT * FROM dba_users',
    'CREATE USER x IDENTIFIED BY "Abc_12345"',
    "BEGIN EXECUTE IMMEDIATE 'ALTER SYSTEM SET processes = 1 SCOPE = SPFILE'; END;",
    "DECLARE f UTL_FILE.FILE_TYPE; BEGIN f := UTL_FILE.FOPEN('/tmp', 'x', 'w'); END;",
    "BEGIN DBMS_OUTPUT.PUT_LINE(UTL_HTTP.REQUEST('http://127.0.0.1:1/')); END;",
    "BEGIN DBMS_SCHEDULER.CREATE_JOB('j', 'PLSQL_BLOCK', 'NULL;'); END;",
  ],
});
