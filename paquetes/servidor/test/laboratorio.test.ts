import { createConnection } from 'mysql2/promise';
import { beforeAll } from 'vitest';
import { direccionesDe, probarLaboratorio } from './probar-laboratorio.ts';

// El contenedor de pruebas arranca sin registro binario, que no deja crear funciones a cualquiera.
beforeAll(async () => {
  for (const direccion of direccionesDe('mysql')) {
    const raiz = await createConnection(direccion);
    await raiz.query('SET GLOBAL log_bin_trust_function_creators = 1');
    await raiz.end();
  }
});

for (const motor of ['mysql', 'mariadb'] as const) {
  probarLaboratorio(motor, {
    mover: `CREATE PROCEDURE mover()
BEGIN
  UPDATE cliente SET saldo = saldo + 5 WHERE id = 1;
  DELETE FROM pedido WHERE id = 2;
  INSERT INTO cliente (saldo) VALUES (100);
  SIGNAL SQLSTATE '01000' SET MESSAGE_TEXT = 'listo';
END`,
    dice: ['Warning: listo'],
    // MySQL 5.7 no cuenta el salto de línea que va justo después de AS.
    mala: { sql: 'CREATE VIEW v AS SELECT 1\nFORM cliente', linea: 2 },
    falla: {
      sql: "CREATE PROCEDURE x()\nBEGIN\n  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'no se puede';\nEND",
      mensaje: /^no se puede$/,
    },
    trigger: {
      sql: "CREATE TRIGGER x BEFORE INSERT ON cliente FOR EACH ROW\nBEGIN\n  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'no se puede';\nEND",
    },
    ciclo: 'CREATE PROCEDURE x()\nBEGIN\n  WHILE 1 = 1 DO DO 0; END WHILE;\nEND',
    muchas: 'SELECT a.* FROM information_schema.COLUMNS a, information_schema.COLUMNS b;',
    prohibido: [
      'SELECT * FROM mysql.user;',
      'CREATE DATABASE otra;',
      'CREATE DATABASE esquemia_prueba_ajena;',
      "SELECT 1 INTO OUTFILE '/tmp/x';",
      "LOAD DATA LOCAL INFILE '/etc/passwd' INTO TABLE cliente;",
      "CREATE USER x IDENTIFIED BY 'x';",
      'SET GLOBAL max_connections = 1;',
    ],
  });
}
