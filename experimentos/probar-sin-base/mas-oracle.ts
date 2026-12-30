import type { ClaseObjeto } from '../../paquetes/nucleo/src/index.ts';

/** PL/SQL correcto y variado. Sirve para ver si un analizador se queja de lo que Oracle acepta. */
type Fila = [string, ClaseObjeto, string, string];
const V = (n: string, q: string): Fila => [
  n,
  'vista',
  `CREATE OR REPLACE VIEW caso AS\n${q}`,
  'SELECT * FROM caso;',
];
const P = (n: string, dec: string, cuerpo: string, args = ''): Fila => [
  n,
  'procedimiento',
  `CREATE OR REPLACE PROCEDURE caso${args} IS\n${dec}\nBEGIN\n${cuerpo}\nEND caso;`,
  'BEGIN caso; END;',
];
const F = (n: string, sql: string): Fila => [
  n,
  'funcion',
  `CREATE OR REPLACE FUNCTION caso${sql}`,
  'SELECT caso(1) FROM dual;',
];
const T = (n: string, sql: string): Fila => [
  n,
  'trigger',
  `CREATE OR REPLACE TRIGGER caso\n${sql}`,
  'UPDATE cliente SET saldo = 5;',
];

export const MAS_ORACLE: Fila[] = [
  V(
    'ventana',
    'SELECT id, saldo, ROW_NUMBER() OVER (PARTITION BY saldo ORDER BY id DESC) AS n,\n  SUM(saldo) OVER (ORDER BY id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS s\nFROM cliente',
  ),
  V(
    'jerarquia',
    "SELECT LEVEL AS n, LPAD(' ', LEVEL * 2) || id AS t, SYS_CONNECT_BY_PATH(id, '/') AS r\nFROM pedido\nSTART WITH cliente_id IS NULL\nCONNECT BY NOCYCLE PRIOR id = cliente_id\nORDER SIBLINGS BY id",
  ),
  V(
    'cte recursiva',
    'WITH n (i) AS (\n  SELECT 1 FROM dual\n  UNION ALL\n  SELECT i + 1 FROM n WHERE i < 5\n)\nSELECT i, i * i AS c FROM n',
  ),
  V(
    'listagg',
    "SELECT cliente_id, LISTAGG(id, ', ') WITHIN GROUP (ORDER BY id) AS ids\nFROM pedido\nGROUP BY cliente_id\nHAVING COUNT(*) > 0",
  ),
  V(
    'pivot',
    'SELECT * FROM (SELECT cliente_id, id FROM pedido)\nPIVOT (COUNT(id) FOR cliente_id IN (1 AS uno, 2 AS dos))',
  ),
  V(
    'unpivot',
    'SELECT id, que, cuanto\nFROM (SELECT id, saldo, id * 2 AS doble FROM cliente)\nUNPIVOT (cuanto FOR que IN (saldo, doble))',
  ),
  V(
    'json_table',
    "SELECT j.a, j.b\nFROM JSON_TABLE('[{\"a\":1,\"b\":\"x\"}]', '$[*]'\n  COLUMNS (a NUMBER PATH '$.a', b VARCHAR2(10) PATH '$.b')) j",
  ),
  V(
    'fetch first',
    'SELECT id, saldo FROM cliente ORDER BY saldo DESC NULLS LAST FETCH FIRST 3 ROWS WITH TIES',
  ),
  V('offset', 'SELECT id FROM cliente ORDER BY id OFFSET 1 ROWS FETCH NEXT 2 ROWS ONLY'),
  V(
    'lateral',
    'SELECT c.id, x.t\nFROM cliente c CROSS JOIN LATERAL (SELECT SUM(p."total final") AS t FROM pedido p WHERE p.cliente_id = c.id) x',
  ),
  V(
    'outer apply',
    'SELECT c.id, x.id AS pid\nFROM cliente c OUTER APPLY (SELECT p.id FROM pedido p WHERE p.cliente_id = c.id) x',
  ),
  V(
    'union externa vieja',
    'SELECT c.id, p.id AS pid FROM cliente c, pedido p WHERE p.cliente_id(+) = c.id',
  ),
  V(
    'fechas',
    "SELECT id, TRUNC(SYSDATE) - INTERVAL '1' DAY AS ayer, ADD_MONTHS(DATE '2026-01-31', 1) AS m,\n  EXTRACT(YEAR FROM SYSDATE) AS a, TO_CHAR(SYSTIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS u\nFROM cliente",
  ),
  V(
    'decode y expresiones',
    "SELECT DECODE(saldo, 1, 'uno', 2, 'dos', 'otro') AS d, NVL2(saldo, 1, 0) AS v,\n  REGEXP_REPLACE('a1b2', '[0-9]+', '') AS r, GREATEST(id, 1) AS g\nFROM cliente",
  ),
  V(
    'grouping sets',
    'SELECT cliente_id, GROUPING(cliente_id) AS g, COUNT(*) AS n\nFROM pedido\nGROUP BY GROUPING SETS ((cliente_id), ())',
  ),
  V('rollup', 'SELECT cliente_id, COUNT(*) AS n FROM pedido GROUP BY ROLLUP (cliente_id)'),
  V(
    'keep',
    'SELECT cliente_id, MAX(id) KEEP (DENSE_RANK LAST ORDER BY "total final") AS m FROM pedido GROUP BY cliente_id',
  ),
  V('minus', 'SELECT id FROM cliente MINUS SELECT cliente_id FROM pedido'),
  V('comillas q', "SELECT q'[it's]' AS a, N'ñ' AS b, 'it''s' AS c FROM dual"),
  V('solo lectura', 'SELECT id FROM cliente WITH READ ONLY'),
  V(
    'subconsulta escalar',
    'SELECT c.id, (SELECT COUNT(*) FROM pedido p WHERE p.cliente_id = c.id) AS n\nFROM cliente c\nWHERE EXISTS (SELECT 1 FROM pedido p WHERE p.cliente_id = c.id) OR c.saldo NOT BETWEEN 1 AND 5',
  ),
  V(
    'match_recognize',
    'SELECT * FROM pedido\nMATCH_RECOGNIZE (\n  PARTITION BY cliente_id ORDER BY id\n  MEASURES FIRST(a.id) AS ini, LAST(b.id) AS fin\n  ONE ROW PER MATCH\n  PATTERN (a b*)\n  DEFINE b AS b."total final" > PREV(b."total final")\n)',
  ),
  P(
    'ciclos',
    '  i PLS_INTEGER := 0;\n  t VARCHAR2(200 CHAR);',
    '  WHILE i < 5 LOOP\n    i := i + 1;\n    CONTINUE WHEN MOD(i, 2) = 0;\n    t := t || i;\n  END LOOP;\n  FOR k IN REVERSE 1..3 LOOP\n    DBMS_OUTPUT.PUT_LINE(k);\n  END LOOP;\n  LOOP\n    EXIT WHEN i > 9;\n    i := i + 1;\n  END LOOP;',
  ),
  P(
    'case',
    '  n NUMBER := 2;\n  t VARCHAR2(10);',
    "  CASE n\n    WHEN 1 THEN t := 'uno';\n    WHEN 2 THEN t := 'dos';\n    ELSE NULL;\n  END CASE;\n  t := CASE WHEN n > 1 THEN 'mas' ELSE 'uno' END;",
  ),
  P(
    'etiquetas y goto',
    '  n NUMBER := 0;',
    '  <<fuera>>\n  FOR i IN 1..3 LOOP\n    FOR j IN 1..3 LOOP\n      EXIT fuera WHEN j = 2;\n      n := n + 1;\n    END LOOP;\n  END LOOP fuera;\n  IF n > 100 THEN\n    GOTO fin;\n  END IF;\n  n := 0;\n  <<fin>>\n  NULL;',
  ),
  P(
    'dinamico',
    '  n NUMBER;',
    "  EXECUTE IMMEDIATE 'SELECT COUNT(*) FROM cliente WHERE id > :1' INTO n USING 1;\n  EXECUTE IMMEDIATE 'UPDATE cliente SET saldo = :a WHERE id = :b' USING n, 1;",
  ),
  P(
    'bulk con limite',
    '  CURSOR c IS SELECT id, saldo FROM cliente;\n  TYPE t_filas IS TABLE OF c%ROWTYPE;\n  f t_filas;',
    '  OPEN c;\n  LOOP\n    FETCH c BULK COLLECT INTO f LIMIT 10;\n    EXIT WHEN f.COUNT = 0;\n    FOR i IN 1..f.COUNT LOOP\n      UPDATE cliente SET saldo = f(i).saldo + 1 WHERE id = f(i).id;\n    END LOOP;\n  END LOOP;\n  CLOSE c;',
  ),
  P(
    'returning',
    '  v NUMBER;',
    '  UPDATE cliente SET saldo = NVL(saldo, 0) + 1 WHERE id = 1 RETURNING saldo INTO v;\n  DBMS_OUTPUT.PUT_LINE(SQL%ROWCOUNT || v);',
  ),
  P(
    'autonoma',
    '  PRAGMA AUTONOMOUS_TRANSACTION;',
    '  DELETE FROM pedido WHERE id = 99;\n  COMMIT;\nEXCEPTION\n  WHEN OTHERS THEN\n    ROLLBACK;\n    RAISE;',
  ),
  P(
    'registro y arreglo',
    '  TYPE r_punto IS RECORD (x NUMBER, y NUMBER := 0);\n  TYPE t_mapa IS TABLE OF NUMBER INDEX BY VARCHAR2(20);\n  TYPE t_tres IS VARRAY(3) OF NUMBER;\n  p r_punto;\n  m t_mapa;\n  a t_tres := t_tres(1, 2);\n  k VARCHAR2(20);',
    "  p.x := 1;\n  m('a') := p.x;\n  a.EXTEND;\n  a(3) := 3;\n  k := m.FIRST;\n  WHILE k IS NOT NULL LOOP\n    k := m.NEXT(k);\n  END LOOP;",
  ),
  P(
    'ref cursor',
    '  c SYS_REFCURSOR;\n  v NUMBER;',
    '  OPEN c FOR SELECT id FROM cliente ORDER BY id;\n  FETCH c INTO v;\n  IF c%FOUND THEN\n    NULL;\n  END IF;\n  CLOSE c;\n  OPEN c FOR SELECT 1 FROM dual;\n  DBMS_SQL.RETURN_RESULT(c);',
  ),
  P(
    'bloque interno',
    '  v NUMBER;',
    '  DECLARE\n    w NUMBER := 1;\n  BEGIN\n    SELECT saldo INTO v FROM cliente WHERE id = w;\n  EXCEPTION\n    WHEN NO_DATA_FOUND OR TOO_MANY_ROWS THEN\n      v := 0;\n  END;\n  SAVEPOINT aqui;\n  ROLLBACK TO aqui;',
  ),
  P(
    'inserciones',
    '',
    '  INSERT INTO pedido (cliente_id, "total final") SELECT id, saldo FROM cliente WHERE id < 2;\n  INSERT ALL\n    WHEN saldo > 1 THEN INTO pedido (cliente_id) VALUES (id)\n    ELSE INTO pedido (cliente_id, "total final") VALUES (id, 0)\n  SELECT id, saldo FROM cliente;',
  ),
  P(
    'parametros',
    '  l NUMBER := 1;',
    '  s := e + l;\n  es := es * 2;',
    '(e IN NUMBER, s OUT NOCOPY NUMBER, es IN OUT NUMBER, t IN VARCHAR2 := NULL)',
  ),
  P(
    'cursor para actualizar',
    '  CURSOR c IS SELECT id FROM cliente FOR UPDATE OF saldo NOWAIT;',
    '  FOR r IN c LOOP\n    UPDATE cliente SET saldo = 1 WHERE CURRENT OF c;\n  END LOOP;',
  ),
  P(
    'sin llamada extra',
    '',
    "  DBMS_OUTPUT.PUT_LINE(UPPER('a') || CHR(10) || TO_CHAR(1.5, 'FM0.00') || USER);\n  RAISE_APPLICATION_ERROR(-20001, 'no ' || SQLERRM);",
    ' AUTHID CURRENT_USER',
  ),
  F(
    'determinista',
    '(n IN NUMBER) RETURN NUMBER DETERMINISTIC IS\nBEGIN\n  RETURN n * 2;\nEND caso;',
  ),
  F(
    'recursiva',
    '(n NUMBER) RETURN NUMBER IS\nBEGIN\n  IF n <= 1 THEN\n    RETURN 1;\n  ELSIF n > 50 THEN\n    RETURN NULL;\n  END IF;\n  RETURN n * caso(n - 1);\nEND;',
  ),
  F(
    'con cache',
    '(n NUMBER) RETURN VARCHAR2 RESULT_CACHE AS\n  v VARCHAR2(20);\nBEGIN\n  SELECT TO_CHAR(MAX(saldo)) INTO v FROM cliente WHERE id = n;\n  RETURN v;\nEND;',
  ),
  F(
    'potencia y booleano',
    '(n NUMBER) RETURN NUMBER IS\n  b BOOLEAN := n > 1 AND NOT n = 3;\nBEGIN\n  IF b OR n IN (1, 2) OR n IS NULL THEN\n    RETURN n ** 2;\n  END IF;\n  RETURN MOD(n, 2);\nEND;',
  ),
  F(
    'por lineas',
    '(n NUMBER) RETURN sys.odcinumberlist PIPELINED IS\nBEGIN\n  FOR i IN 1..n LOOP\n    PIPE ROW (i);\n  END LOOP;\n  RETURN;\nEND;',
  ),
  T(
    'varios eventos',
    "BEFORE INSERT OR UPDATE OF saldo OR DELETE ON cliente\nFOR EACH ROW\nWHEN (NVL(NEW.saldo, 0) >= 0 OR OLD.id IS NOT NULL)\nBEGIN\n  IF INSERTING THEN\n    :NEW.saldo := NVL(:NEW.saldo, 0);\n  ELSIF UPDATING('SALDO') THEN\n    :NEW.saldo := :OLD.saldo + 1;\n  ELSE\n    NULL;\n  END IF;\nEND;",
  ),
  T(
    'compuesto',
    'FOR UPDATE ON cliente\nCOMPOUND TRIGGER\n  n NUMBER := 0;\n  BEFORE STATEMENT IS\n  BEGIN\n    n := 0;\n  END BEFORE STATEMENT;\n  AFTER EACH ROW IS\n  BEGIN\n    n := n + 1;\n  END AFTER EACH ROW;\n  AFTER STATEMENT IS\n  BEGIN\n    DBMS_OUTPUT.PUT_LINE(n);\n  END AFTER STATEMENT;\nEND caso;',
  ),
  T(
    'de sentencia',
    'AFTER DELETE ON pedido\nDECLARE\n  n NUMBER;\nBEGIN\n  SELECT COUNT(*) INTO n FROM pedido;\nEND;',
  ),
  T(
    'referencing',
    'AFTER INSERT ON pedido\nREFERENCING NEW AS nuevo OLD AS viejo\nFOR EACH ROW\nBEGIN\n  UPDATE cliente SET saldo = saldo + :nuevo."total final" WHERE id = :nuevo.cliente_id;\nEND;',
  ),
];
