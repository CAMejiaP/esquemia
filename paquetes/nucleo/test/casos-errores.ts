import type { ClaseObjeto, MotorSql } from '../src/index.ts';

/**
 * Los errores que más se cometen al escribir en cada motor. Lo que contestó cada uno está grabado
 * en `errores/`, y así se comprueba cómo se explican sin tener los motores.
 */
export type CasoDeError = [nombre: string, clase: ClaseObjeto, sql: string];

type ConCuerpo = Exclude<MotorSql, 'sqlite'>;
const PROCEDIMIENTO: Record<ConCuerpo, (b: string, d?: string) => string> = {
  mysql: (b, d = '') =>
    `CREATE PROCEDURE caso(p_uno INT)\nBEGIN\n${d ? `  DECLARE ${d}\n` : ''}  ${b}\nEND`,
  postgresql: (b, d = '') =>
    `CREATE PROCEDURE caso(p_uno int)\nLANGUAGE plpgsql AS $$\n${d ? `DECLARE\n  ${d}\n` : ''}BEGIN\n  ${b}\nEND\n$$`,
  sqlserver: (b, d = '') =>
    `CREATE PROCEDURE caso @p_uno int\nAS\nBEGIN\n${d ? `  DECLARE ${d}\n` : ''}  ${b}\nEND`,
  oracle: (b, d = '') =>
    `CREATE OR REPLACE PROCEDURE caso(p_uno NUMBER)\nIS\n${d ? `  ${d}\n` : ''}BEGIN\n  ${b}\nEND;`,
  mariadb: (...x) => PROCEDIMIENTO.mysql(...x),
};
const FUNCION: Record<ConCuerpo, (b: string) => string> = {
  mysql: (b) => `CREATE FUNCTION caso(p_uno INT)\nRETURNS INT\nREADS SQL DATA\nBEGIN\n  ${b}\nEND`,
  postgresql: (b) =>
    `CREATE FUNCTION caso(p_uno int) RETURNS int\nLANGUAGE plpgsql AS $$\nBEGIN\n  ${b}\nEND\n$$`,
  sqlserver: (b) => `CREATE FUNCTION caso(@p_uno int) RETURNS int\nAS\nBEGIN\n  ${b}\nEND`,
  oracle: (b) =>
    `CREATE OR REPLACE FUNCTION caso(p_uno NUMBER) RETURN NUMBER\nIS\nBEGIN\n  ${b}\nEND;`,
  mariadb: (...x) => FUNCION.mysql(...x),
};
export function casosDeError(motor: MotorSql): CasoDeError[] {
  const casos: CasoDeError[] = [];
  const v = (n: string, q: string) => casos.push([`V ${n}`, 'vista', `CREATE VIEW caso AS\n${q}`]);
  v('falta coma', 'SELECT id AS a saldo AS b\nFROM cliente');
  v('FORM', 'SELECT id\nFORM cliente');
  v('comilla abierta', "SELECT id, 'hola AS x\nFROM cliente");
  v('comillas dobles', 'SELECT id, saldo\nFROM cliente\nWHERE saldo = "abc"');
  v('==', 'SELECT id\nFROM cliente\nWHERE saldo == 1');
  v('group by', 'SELECT cliente_id, id, COUNT(*) AS n\nFROM pedido\nGROUP BY cliente_id');
  v('sin group by', 'SELECT cliente_id, COUNT(*) AS n\nFROM pedido');
  v('agregado en where', 'SELECT cliente_id\nFROM pedido\nWHERE COUNT(*) > 1\nGROUP BY cliente_id');
  v('reservada', 'SELECT id AS order\nFROM cliente');
  v('sin alias', 'SELECT COUNT(*)\nFROM cliente');
  v('subconsulta sin alias', 'SELECT id\nFROM (SELECT id FROM cliente)');
  v('repetida', 'SELECT c.id, p.id\nFROM cliente c\nJOIN pedido p ON p.cliente_id = c.id');
  v('join sin on', 'SELECT c.id\nFROM cliente c\nJOIN pedido p');
  v('join sin on2', 'SELECT c.id\nFROM cliente c\nJOIN pedido p\nWHERE c.id = 1');
  v('union', 'SELECT id, saldo FROM cliente\nUNION\nSELECT id FROM pedido');
  v('where vacio', 'SELECT id\nFROM cliente\nWHERE');
  v('where and', 'SELECT id\nFROM cliente\nWHERE saldo > 1 AND');
  v('orden malo', 'SELECT id\nFROM cliente\nORDER BY id\nWHERE saldo > 1');
  v('order', 'SELECT id\nFROM cliente\nORDER BY id');
  v('limit', 'SELECT id\nFROM cliente\nLIMIT 5');
  v('top', 'SELECT TOP 5 id\nFROM cliente');
  v('funcion ajena', 'SELECT NVL2X(saldo, 0) AS n\nFROM cliente');
  for (const f of [
    'NVL(saldo, 0)',
    'IFNULL(saldo, 0)',
    'ISNULL(saldo, 0)',
    'GETDATE()',
    'NOW()',
    'SYSDATE',
    'LEN(saldo)',
    "CONCAT('a', saldo)",
    'IF(saldo > 1, 1, 0)',
    "DATE_FORMAT(NULL, '%Y')",
  ])
    v(f, `SELECT ${f} AS n\nFROM cliente`);
  v('backticks', 'SELECT `id`\nFROM `cliente`');
  v('corchetes', 'SELECT [id]\nFROM [cliente]');
  v('alias where', 'SELECT saldo * 2 AS doble\nFROM cliente\nWHERE doble > 1');
  v('in vacio', 'SELECT id\nFROM cliente\nWHERE id IN ()');
  v('case sin end', 'SELECT CASE WHEN saldo > 1 THEN 1 ELSE 0 AS n\nFROM cliente');
  v('paren de mas', 'SELECT COUNT(*)) AS n\nFROM cliente');
  v('sin from', 'SELECT id, saldo');
  v('is = null', 'SELECT id\nFROM cliente\nWHERE saldo IS 5');
  v('between', 'SELECT id\nFROM cliente\nWHERE saldo BETWEEN 1');
  v('dos selects', 'SELECT id FROM cliente;\nSELECT id FROM pedido;');
  if (motor === 'sqlite') {
    const t = (n: string, b: string) =>
      casos.push([
        `T ${n}`,
        'trigger',
        `CREATE TRIGGER caso\nAFTER INSERT ON pedido\nFOR EACH ROW\nBEGIN\n  ${b}\nEND`,
      ]);
    t('ultima sin ;', 'UPDATE cliente SET saldo = 1');
    t('vacio', '');
    t('set', 'SET NEW.id = 1;');
    t('if', 'IF NEW.id > 1 THEN\n    UPDATE cliente SET saldo = 1;\n  END IF;');
    t('update sin set', 'UPDATE cliente saldo = 1;');
    t('delete *', 'DELETE * FROM cliente;');
    t('insert sin values', 'INSERT INTO pedido (cliente_id) (1);');
    t('raise', "SELECT RAISE('no');");
    t('declare', 'DECLARE x INT;');
    casos.push([
      'T sin begin',
      'trigger',
      'CREATE TRIGGER caso\nAFTER INSERT ON pedido\nUPDATE cliente SET saldo = 1;',
    ]);
    casos.push([
      'T sin end',
      'trigger',
      'CREATE TRIGGER caso\nAFTER INSERT ON pedido\nBEGIN\n  UPDATE cliente SET saldo = 1;',
    ]);
    casos.push([
      'T en vista before',
      'trigger',
      'CREATE TRIGGER caso\nINSTEAD OF INSERT ON pedido\nBEGIN\n  UPDATE cliente SET saldo = 1;\nEND',
    ]);
    return casos;
  }
  const ss = motor === 'sqlserver',
    or = motor === 'oracle',
    pg = motor === 'postgresql',
    my = motor === 'mysql' || motor === 'mariadb';
  const a = ss ? '@' : '';
  const T = or ? 'NUMBER' : 'INT';
  const asig = (x: string, y: string) =>
    my ? `SET ${x} = ${y}` : ss ? `SET ${x} = ${y}` : `${x} := ${y}`;
  const p = (n: string, b: string, d?: string) =>
    casos.push([`P ${n}`, 'procedimiento', PROCEDIMIENTO[motor](b, d)]);
  const f = (n: string, b: string) => casos.push([`F ${n}`, 'funcion', FUNCION[motor](b)]);
  p('ultima select sin ;', 'SELECT *\n  FROM cliente');
  p('ultima update sin ;', 'UPDATE cliente SET saldo = 1 WHERE id = 1');
  p('ultima asignacion sin ;', asig(`${a}x`, '1'), `${a}x ${T};`);
  f('ultimo return sin ;', 'RETURN 1');
  p('declare sin ;', asig(`${a}x`, '1;'), `${a}x ${T}`);
  p(
    'medio asignacion sin ;',
    `${asig(`${a}x`, '1')}\n  UPDATE cliente SET saldo = 1;`,
    `${a}x ${T};`,
  );
  if (!ss) {
    p('if sin then', `IF p_uno = 1\n    UPDATE cliente SET saldo = 1;\n  END IF;`);
    p('if sin end if', `IF p_uno = 1 THEN\n    UPDATE cliente SET saldo = 1;`);
    p('end if sin ;', `IF p_uno = 1 THEN\n    UPDATE cliente SET saldo = 1;\n  END IF`);
    p(
      'end if sin ; medio',
      `IF p_uno = 1 THEN\n    UPDATE cliente SET saldo = 1;\n  END IF\n  UPDATE cliente SET saldo = 2;`,
    );
    p('dentro de if sin ;', `IF p_uno = 1 THEN\n    UPDATE cliente SET saldo = 1\n  END IF;`);
    p(
      'antes de else sin ;',
      `IF p_uno = 1 THEN\n    UPDATE cliente SET saldo = 1\n  ELSE\n    UPDATE cliente SET saldo = 2;\n  END IF;`,
    );
    p(
      'else if',
      `IF p_uno = 1 THEN\n    UPDATE cliente SET saldo = 1;\n  ELSE IF p_uno = 2 THEN\n    UPDATE cliente SET saldo = 2;\n  END IF;`,
    );
    p('endif', `IF p_uno = 1 THEN\n    UPDATE cliente SET saldo = 1;\n  ENDIF;`);
    p('end solo', `IF p_uno = 1 THEN\n    UPDATE cliente SET saldo = 1;\n  END;`);
    p('llaves', `IF (p_uno = 1) {\n    UPDATE cliente SET saldo = 1;\n  }`);
    p(
      'while',
      my
        ? `WHILE p_uno > 1\n    SET p_uno = 1;\n  END WHILE;`
        : `WHILE p_uno > 1\n    UPDATE cliente SET saldo = 1;\n  END LOOP;`,
    );
    p(
      'while sin end',
      my
        ? `WHILE p_uno > 1 DO\n    SET p_uno = 1;`
        : `WHILE p_uno > 1 LOOP\n    UPDATE cliente SET saldo = 1;`,
    );
    p('for sin variable', `FOR i IN 1..3 LOOP\n    UPDATE cliente SET saldo = i\n  END LOOP;`);
  } else {
    p('then', `IF @p_uno = 1 THEN\n    UPDATE cliente SET saldo = 1;\n  END IF;`);
    p('if vacio', `IF @p_uno = 1\n  BEGIN\n  END`);
    p(
      'else sin begin',
      `IF @p_uno = 1\n    UPDATE cliente SET saldo = 1;\n    UPDATE cliente SET saldo = 3;\n  ELSE\n    UPDATE cliente SET saldo = 2;`,
    );
    p('try sin catch', `BEGIN TRY\n    UPDATE cliente SET saldo = 1;\n  END TRY`);
    p('sin set', `@x = 1;`, '@x INT;');
    p(':=', `SET @x := 1;`, '@x INT;');
    p('sin arroba', `SET x = 1;`, '@x INT;');
    p('declare sin arroba', `SET @x = 1;`, 'x INT;');
    p('go', `UPDATE cliente SET saldo = 1;\nEND\nGO\nBEGIN\n  SELECT 1;`);
    p('exec', `EXEC no_hay 1;`);
    p('raiserror', `RAISERROR('no');`);
    p('throw', `THROW 50001, 'no';`);
    p('begin sin end', `IF @p_uno = 1\n  BEGIN\n    UPDATE cliente SET saldo = 1;`);
    f('update en funcion', 'UPDATE cliente SET saldo = 1;\n  RETURN 1;');
    f('select en funcion', 'SELECT id FROM cliente;\n  RETURN 1;');
    f('return no ultimo', 'IF @p_uno = 1 RETURN 1;');
    f('raiserror en funcion', "RAISERROR('x', 16, 1);\n  RETURN 1;");
    casos.push([
      'P sin as',
      'procedimiento',
      'CREATE PROCEDURE caso @p_uno int\nBEGIN\n  SELECT 1;\nEND',
    ]);
    casos.push([
      'P param sin tipo',
      'procedimiento',
      'CREATE PROCEDURE caso @p_uno\nAS\nBEGIN\n  SELECT 1;\nEND',
    ]);
    casos.push([
      'P param sin arroba',
      'procedimiento',
      'CREATE PROCEDURE caso p_uno int\nAS\nBEGIN\n  SELECT 1;\nEND',
    ]);
    casos.push([
      'F sin returns',
      'funcion',
      'CREATE FUNCTION caso(@p_uno int)\nAS\nBEGIN\n  RETURN 1;\nEND',
    ]);
    casos.push([
      'T for each row',
      'trigger',
      'CREATE TRIGGER caso ON pedido\nAFTER INSERT\nFOR EACH ROW\nAS\nBEGIN\n  UPDATE cliente SET saldo = 1;\nEND',
    ]);
    casos.push([
      'T new',
      'trigger',
      'CREATE TRIGGER caso ON pedido\nAFTER INSERT\nAS\nBEGIN\n  UPDATE cliente SET saldo = NEW.id;\nEND',
    ]);
    casos.push([
      'T before',
      'trigger',
      'CREATE TRIGGER caso ON pedido\nBEFORE INSERT\nAS\nBEGIN\n  UPDATE cliente SET saldo = 1;\nEND',
    ]);
  }
  p('vacio', '');
  p('sin declarar', asig(`${a}y`, '1;'));
  p(
    'declarada dos veces',
    asig(`${a}x`, '1;'),
    my || ss ? `${a}x ${T};\n  DECLARE ${a}x ${T};` : `x ${T};\n  x ${T};`,
  );
  p('declare tipo malo', asig(`${a}x`, '1;'), `${a}x INTT;`);
  p('texto en numero', asig(`${a}x`, "'abc';"), `${a}x ${T};`);
  p('update sin set', 'UPDATE cliente saldo = 1;');
  p('update coma', 'UPDATE cliente SET saldo = 1, WHERE id = 1;');
  p('update and', 'UPDATE pedido SET cliente_id = 1 cliente_id = 2;');
  p('delete *', 'DELETE * FROM cliente;');
  p('insert sin values', 'INSERT INTO pedido (cliente_id) (1);');
  p('insert value', 'INSERT INTO pedido (cliente_id) VALUE (1);');
  p('insert sin into', 'INSERT pedido (cliente_id) VALUES (1);');
  p('insert falta coma', 'INSERT INTO pedido (id cliente_id) VALUES (1, 1);');
  p('insert falta coma valores', 'INSERT INTO pedido (id, cliente_id) VALUES (1 1);');
  p('return valor en proc', 'RETURN 5;');
  p('print', "PRINT 'hola';");
  p('call no hay', or ? 'no_hay(1);' : ss ? 'EXEC dbo.no_hay 1;' : 'CALL no_hay(1);');
  p('comilla', "UPDATE cliente SET saldo = 'abc WHERE id = 1;");
  p('end de mas', 'UPDATE cliente SET saldo = 1;\n  END;');
  p('comentario //', '// hola\n  UPDATE cliente SET saldo = 1;');
  p('commit', 'COMMIT;');
  p('begin transaction', 'START TRANSACTION;\n  UPDATE cliente SET saldo = 1;\n  COMMIT;');
  p('select into dos', `SELECT id, saldo INTO x FROM cliente WHERE id = 1;`, `x ${T};`);
  p('exec dinamico', "EXECUTE 'SELECT 1';");
  p('ddl', 'CREATE TABLE algo (id INT);');
  p('update sin fin y otra palabra', 'UPDATE cliente SET saldo = 1 WERE id = 1;');
  f('sin valor', 'RETURN;');
  f('dos filas', 'RETURN (SELECT id FROM cliente);');
  f('texto', "RETURN 'abc';");
  if (my) {
    p('asigna sin set', 'x = 1;', 'x INT;');
    p('asigna := sin set', 'x := 1;', 'x INT;');
    p('declare tarde', 'UPDATE cliente SET saldo = 1;\n  DECLARE x INT;');
    p('raise', "RAISE EXCEPTION 'no';");
    p('signal corto', 'SIGNAL SQLSTATE 45000;');
    p('cursor sin handler', 'OPEN c;', 'c CURSOR FOR SELECT id FROM cliente');
    p(
      'elsif',
      `IF p_uno = 1 THEN\n    SET p_uno = 1;\n  ELSIF p_uno = 2 THEN\n    SET p_uno = 2;\n  END IF;`,
    );
    f('select en funcion', 'SELECT id FROM cliente;\n  RETURN 1;');
    casos.push([
      'P delimiter',
      'procedimiento',
      'DELIMITER $$\nCREATE PROCEDURE caso()\nBEGIN\n  UPDATE cliente SET saldo = 1;\nEND$$\nDELIMITER ;',
    ]);
    casos.push([
      'P sin begin',
      'procedimiento',
      'CREATE PROCEDURE caso()\n  UPDATE cliente SET saldo = 1;\n  UPDATE cliente SET saldo = 2;\nEND',
    ]);
    casos.push([
      'P sin parentesis',
      'procedimiento',
      'CREATE PROCEDURE caso\nBEGIN\n  UPDATE cliente SET saldo = 1;\nEND',
    ]);
    casos.push([
      'P param sin tipo',
      'procedimiento',
      'CREATE PROCEDURE caso(p_uno)\nBEGIN\n  UPDATE cliente SET saldo = 1;\nEND',
    ]);
    casos.push([
      'P param coma',
      'procedimiento',
      'CREATE PROCEDURE caso(p_uno INT, )\nBEGIN\n  UPDATE cliente SET saldo = 1;\nEND',
    ]);
    casos.push([
      'P as',
      'procedimiento',
      'CREATE PROCEDURE caso()\nAS\nBEGIN\n  UPDATE cliente SET saldo = 1;\nEND',
    ]);
    casos.push([
      'P varchar sin largo',
      'procedimiento',
      'CREATE PROCEDURE caso(p_x VARCHAR)\nBEGIN\n  UPDATE cliente SET saldo = 1;\nEND',
    ]);
    casos.push([
      'F sin returns',
      'funcion',
      'CREATE FUNCTION caso(p_uno INT)\nREADS SQL DATA\nBEGIN\n  RETURN 1;\nEND',
    ]);
    casos.push([
      'F return',
      'funcion',
      'CREATE FUNCTION caso(p_uno INT)\nRETURN INT\nREADS SQL DATA\nBEGIN\n  RETURN 1;\nEND',
    ]);
    casos.push([
      'F sin caracteristica',
      'funcion',
      'CREATE FUNCTION caso(p_uno INT)\nRETURNS INT\nBEGIN\n  RETURN 1;\nEND',
    ]);
    casos.push([
      'T sin for each row',
      'trigger',
      'CREATE TRIGGER caso\nAFTER INSERT ON pedido\nBEGIN\n  UPDATE cliente SET saldo = 1;\nEND',
    ]);
    casos.push([
      'T set new after',
      'trigger',
      'CREATE TRIGGER caso\nAFTER INSERT ON pedido\nFOR EACH ROW\nBEGIN\n  SET NEW.cliente_id = 1;\nEND',
    ]);
    casos.push([
      'T sin new',
      'trigger',
      'CREATE TRIGGER caso\nAFTER INSERT ON pedido\nFOR EACH ROW\nBEGIN\n  UPDATE cliente SET saldo = 1 WHERE id = cliente_id;\nEND',
    ]);
    casos.push([
      'T select',
      'trigger',
      'CREATE TRIGGER caso\nAFTER INSERT ON pedido\nFOR EACH ROW\nBEGIN\n  SELECT * FROM cliente;\nEND',
    ]);
    casos.push([
      'T instead',
      'trigger',
      'CREATE TRIGGER caso\nINSTEAD OF INSERT ON pedido\nFOR EACH ROW\nBEGIN\n  UPDATE cliente SET saldo = 1;\nEND',
    ]);
    casos.push([
      'T or',
      'trigger',
      'CREATE TRIGGER caso\nAFTER INSERT OR UPDATE ON pedido\nFOR EACH ROW\nBEGIN\n  UPDATE cliente SET saldo = 1;\nEND',
    ]);
  }
  if (pg) {
    const q = (n: string, clase: ClaseObjeto, s: string) =>
      casos.push([`${clase[0]?.toUpperCase()} ${n}`, clase, s]);
    p('set', 'SET x = 1;', 'x INT;');
    p('raise mal', 'RAISE EXCEPTION no;');
    p('raise params', "RAISE NOTICE 'hola %', 1, 2;");
    p('declare dentro', 'DECLARE x INT;\n  x := 1;');
    p('signal', "SIGNAL SQLSTATE '45000';");
    p('concat +', "RAISE NOTICE '%', 'a' + 'b';");
    p('concat + num', "RAISE NOTICE '%', 'a' + p_uno;");
    q(
      'sin language',
      'procedimiento',
      'CREATE PROCEDURE caso()\nAS $$\nBEGIN\n  UPDATE cliente SET saldo = 1;\nEND\n$$',
    );
    q(
      'sin as',
      'procedimiento',
      'CREATE PROCEDURE caso()\nLANGUAGE plpgsql $$\nBEGIN\n  UPDATE cliente SET saldo = 1;\nEND\n$$',
    );
    q(
      'sin dolares',
      'procedimiento',
      'CREATE PROCEDURE caso()\nLANGUAGE plpgsql AS\nBEGIN\n  UPDATE cliente SET saldo = 1;\nEND',
    );
    q(
      'dolares abiertos',
      'procedimiento',
      'CREATE PROCEDURE caso()\nLANGUAGE plpgsql AS $$\nBEGIN\n  UPDATE cliente SET saldo = 1;\nEND',
    );
    q(
      'language sql con begin',
      'procedimiento',
      'CREATE PROCEDURE caso()\nLANGUAGE sql AS $$\nBEGIN\n  UPDATE cliente SET saldo = 1;\nEND\n$$',
    );
    q(
      'language mal',
      'procedimiento',
      'CREATE PROCEDURE caso()\nLANGUAGE plsql AS $$\nBEGIN\n  UPDATE cliente SET saldo = 1;\nEND\n$$',
    );
    q(
      'sin begin',
      'procedimiento',
      'CREATE PROCEDURE caso()\nLANGUAGE plpgsql AS $$\n  UPDATE cliente SET saldo = 1;\nEND\n$$',
    );
    q(
      'sql ultima sin ;',
      'procedimiento',
      'CREATE PROCEDURE caso()\nLANGUAGE sql AS $$\n  UPDATE cliente SET saldo = 1\n  UPDATE cliente SET saldo = 2\n$$',
    );
    q(
      'sin returns',
      'funcion',
      'CREATE FUNCTION caso()\nLANGUAGE plpgsql AS $$\nBEGIN\n  RETURN 1;\nEND\n$$',
    );
    q(
      'return query en int',
      'funcion',
      'CREATE FUNCTION caso() RETURNS int\nLANGUAGE plpgsql AS $$\nBEGIN\n  RETURN QUERY SELECT id FROM cliente;\nEND\n$$',
    );
    q(
      'return valor en table',
      'funcion',
      'CREATE FUNCTION caso() RETURNS TABLE (a int)\nLANGUAGE plpgsql AS $$\nBEGIN\n  RETURN 1;\nEND\n$$',
    );
    q(
      'return query tipos',
      'funcion',
      'CREATE FUNCTION caso() RETURNS TABLE (a text)\nLANGUAGE plpgsql AS $$\nBEGIN\n  RETURN QUERY SELECT id FROM cliente;\nEND\n$$',
    );
    q(
      'return query ambigua',
      'funcion',
      'CREATE FUNCTION caso() RETURNS TABLE (id int)\nLANGUAGE plpgsql AS $$\nBEGIN\n  RETURN QUERY SELECT id FROM cliente;\nEND\n$$',
    );
    q(
      'return en void',
      'funcion',
      'CREATE FUNCTION caso() RETURNS void\nLANGUAGE plpgsql AS $$\nBEGIN\n  RETURN 1;\nEND\n$$',
    );
    q(
      'select en table',
      'funcion',
      'CREATE FUNCTION caso() RETURNS TABLE (a int)\nLANGUAGE plpgsql AS $$\nBEGIN\n  SELECT id FROM cliente;\nEND\n$$',
    );
    q(
      'sql devuelve otro',
      'funcion',
      'CREATE FUNCTION caso() RETURNS text\nLANGUAGE sql AS $$\n  SELECT id FROM cliente;\n$$',
    );
    const cab = 'CREATE FUNCTION caso_f() RETURNS trigger\nLANGUAGE plpgsql AS $$\nBEGIN\n';
    q(
      'sin return',
      'trigger',
      `${cab}  NEW.cliente_id := 1;\nEND\n$$;\nCREATE TRIGGER caso BEFORE INSERT ON pedido\nFOR EACH ROW EXECUTE FUNCTION caso_f();`,
    );
    q(
      'sin execute',
      'trigger',
      `${cab}  RETURN NEW;\nEND\n$$;\nCREATE TRIGGER caso BEFORE INSERT ON pedido\nFOR EACH ROW caso_f();`,
    );
    q(
      'cuerpo en trigger',
      'trigger',
      `CREATE TRIGGER caso BEFORE INSERT ON pedido\nFOR EACH ROW\nBEGIN\n  UPDATE cliente SET saldo = 1;\nEND`,
    );
    q(
      'execute sin parentesis',
      'trigger',
      `${cab}  RETURN NEW;\nEND\n$$;\nCREATE TRIGGER caso BEFORE INSERT ON pedido\nFOR EACH ROW EXECUTE FUNCTION caso_f;`,
    );
    q(
      'sin for each row',
      'trigger',
      `${cab}  NEW.cliente_id := 1;\n  RETURN NEW;\nEND\n$$;\nCREATE TRIGGER caso BEFORE INSERT ON pedido\nEXECUTE FUNCTION caso_f();`,
    );
    q(
      'no devuelve trigger',
      'trigger',
      `${cab.replace('trigger', 'int')}  RETURN 1;\nEND\n$$;\nCREATE TRIGGER caso BEFORE INSERT ON pedido\nFOR EACH ROW EXECUTE FUNCTION caso_f();`,
    );
    q(
      'sin ; entre',
      'trigger',
      `${cab}  RETURN NEW;\nEND\n$$\nCREATE TRIGGER caso BEFORE INSERT ON pedido\nFOR EACH ROW EXECUTE FUNCTION caso_f();`,
    );
    q(
      'return sin ;',
      'trigger',
      `${cab}  RETURN NEW\nEND\n$$;\nCREATE TRIGGER caso BEFORE INSERT ON pedido\nFOR EACH ROW EXECUTE FUNCTION caso_f();`,
    );
  }
  if (or) {
    const q = (n: string, clase: ClaseObjeto, s: string) =>
      casos.push([`${clase[0]?.toUpperCase()} ${n}`, clase, s]);
    p('= por :=', 'x = 1;', 'x NUMBER;');
    p('set', 'SET x = 1;', 'x NUMBER;');
    p('sin dual', 'SELECT 1 INTO x;', 'x NUMBER;');
    p('as tabla', 'SELECT c.id INTO x FROM cliente AS c WHERE c.id = 1;', 'x NUMBER;');
    p('varchar sin largo', "x := 'a';", 'x VARCHAR2;');
    p('raise', 'RAISE no_hay;');
    p('put_line sin paquete', "PUT_LINE('a');");
    p('raise num', "RAISE_APPLICATION_ERROR(100, 'a');");
    p('declare dentro', 'DECLARE x NUMBER;\n  x := 1;');
    q(
      'sin ; final',
      'procedimiento',
      'CREATE PROCEDURE caso\nIS\nBEGIN\n  UPDATE cliente SET saldo = 1;\nEND',
    );
    q(
      'barra',
      'procedimiento',
      'CREATE PROCEDURE caso\nIS\nBEGIN\n  UPDATE cliente SET saldo = 1;\nEND;\n/',
    );
    q(
      'sin is',
      'procedimiento',
      'CREATE PROCEDURE caso\nBEGIN\n  UPDATE cliente SET saldo = 1;\nEND;',
    );
    q(
      'parentesis vacios',
      'procedimiento',
      'CREATE PROCEDURE caso()\nIS\nBEGIN\n  UPDATE cliente SET saldo = 1;\nEND;',
    );
    q(
      'param con largo',
      'procedimiento',
      'CREATE PROCEDURE caso(p VARCHAR2(20))\nIS\nBEGIN\n  UPDATE cliente SET saldo = 1;\nEND;',
    );
    q(
      'param sin tipo',
      'procedimiento',
      'CREATE PROCEDURE caso(p)\nIS\nBEGIN\n  UPDATE cliente SET saldo = 1;\nEND;',
    );
    q(
      'con declare',
      'procedimiento',
      'CREATE PROCEDURE caso\nIS\nDECLARE\n  x NUMBER;\nBEGIN\n  UPDATE cliente SET saldo = 1;\nEND;',
    );
    q(
      'returns',
      'funcion',
      'CREATE FUNCTION caso(p NUMBER) RETURNS NUMBER\nIS\nBEGIN\n  RETURN 1;\nEND;',
    );
    q('sin return tipo', 'funcion', 'CREATE FUNCTION caso(p NUMBER)\nIS\nBEGIN\n  RETURN 1;\nEND;');
    q(
      'new sin :',
      'trigger',
      'CREATE TRIGGER caso\nBEFORE INSERT ON pedido\nFOR EACH ROW\nBEGIN\n  NEW.cliente_id := 1;\nEND;',
    );
    q(
      'sin for each row',
      'trigger',
      'CREATE TRIGGER caso\nBEFORE INSERT ON pedido\nBEGIN\n  :NEW.cliente_id := 1;\nEND;',
    );
    q(
      'is',
      'trigger',
      'CREATE TRIGGER caso\nBEFORE INSERT ON pedido\nFOR EACH ROW\nIS\nBEGIN\n  :NEW.cliente_id := 1;\nEND;',
    );
  }
  return casos;
}
