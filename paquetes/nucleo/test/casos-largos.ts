import type { ClaseObjeto, MotorSql } from '../src/index.ts';

/** Código de verdad, con casi todo lo que admite cada motor. Todo esto funciona. */
export const LARGOS: Record<MotorSql, [ClaseObjeto, string][]> = {
  mysql: [
    [
      'procedimiento',
      `CREATE PROCEDURE caso(IN p_tope DECIMAL(10,2), OUT p_cuantos INT, INOUT p_nota VARCHAR(50))
READS SQL DATA
BEGIN
  DECLARE v_listo BOOLEAN DEFAULT FALSE;
  DECLARE v_id, v_otro BIGINT;
  DECLARE v_saldo INT DEFAULT 0;
  DECLARE c_clientes CURSOR FOR SELECT c.id, c.saldo FROM cliente c WHERE c.saldo < p_tope;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    GET DIAGNOSTICS CONDITION 1 @texto = MESSAGE_TEXT;
    ROLLBACK;
  END;
  DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_listo = TRUE;
  SET p_cuantos = 0, @veces = 1;
  START TRANSACTION;
  OPEN c_clientes;
  vuelta: LOOP
    FETCH c_clientes INTO v_id, v_saldo;
    IF v_listo THEN
      LEAVE vuelta;
    END IF;
    UPDATE pedido p JOIN cliente c ON c.id = p.cliente_id
       SET p.\`total final\` = COALESCE(p.\`total final\`, 0) + v_saldo
     WHERE c.id = v_id AND p.\`total final\` BETWEEN 0 AND p_tope;
    SET p_cuantos = p_cuantos + ROW_COUNT();
  END LOOP vuelta;
  CLOSE c_clientes;
  WHILE v_saldo > 0 DO
    SET v_saldo = v_saldo - 1000000;
  END WHILE;
  INSERT INTO cliente (saldo) VALUES (v_saldo) ON DUPLICATE KEY UPDATE saldo = VALUES(saldo);
  SELECT COUNT(*), MAX(x.saldo) INTO v_otro, v_saldo
    FROM (SELECT saldo, ROW_NUMBER() OVER (PARTITION BY saldo ORDER BY id DESC) AS puesto FROM cliente) x
   WHERE x.puesto = 1;
  CASE v_otro WHEN 1 THEN SET p_nota = CONCAT(p_nota, 'uno'); ELSE SET p_nota = 'varios'; END CASE;
  COMMIT;
END`,
    ],
    [
      'vista',
      `CREATE VIEW caso AS
WITH RECURSIVE numeros AS (
  SELECT 1 AS n UNION ALL SELECT n + 1 FROM numeros WHERE n < 3
), sumas (cliente, suma) AS (
  SELECT cliente_id, SUM(\`total final\`) FROM pedido GROUP BY cliente_id HAVING SUM(\`total final\`) > 0
)
SELECT c.id, CASE WHEN c.saldo > 10 THEN 'alto' ELSE 'bajo' END AS nivel, s.suma, n.n,
  (SELECT COUNT(*) FROM pedido p WHERE p.cliente_id = c.id AND saldo = 1) AS cuantos
FROM cliente c LEFT JOIN sumas s ON s.cliente = c.id CROSS JOIN numeros n
WHERE EXISTS (SELECT 1 FROM pedido WHERE cliente_id = c.id) OR nivel_de(c.saldo) = 1
ORDER BY nivel, suma DESC LIMIT 10`.replace(' OR nivel_de(c.saldo) = 1', ''),
    ],
  ],
  mariadb: [],
  postgresql: [
    [
      'funcion',
      `CREATE OR REPLACE FUNCTION caso(p_tope numeric DEFAULT 100, VARIADIC p_ids bigint[] DEFAULT '{}')
RETURNS TABLE (cliente bigint, suma numeric)
LANGUAGE plpgsql STABLE AS $cuerpo$
#variable_conflict use_column
DECLARE
  fila record;
  uno cliente%ROWTYPE;
  v_saldo cliente.saldo%TYPE := 0;
  c_pedidos CURSOR (quien bigint) FOR SELECT * FROM pedido p WHERE p.cliente_id = quien;
  v_texto CONSTANT text := format('hasta %s', p_tope);
BEGIN
  <<afuera>>
  FOR fila IN SELECT c.id, c.saldo AS cuanto FROM cliente c WHERE c.saldo < p_tope LOOP
    CONTINUE afuera WHEN fila.cuanto IS NULL;
    v_saldo := v_saldo + fila.cuanto;
    FOR i IN REVERSE 3..1 LOOP
      EXIT WHEN i = 2;
    END LOOP;
  END LOOP;
  SELECT * INTO uno FROM cliente WHERE id = (SELECT MIN(id) FROM cliente);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'sin clientes %', v_texto USING ERRCODE = 'P0001';
  ELSIF uno.saldo = ANY (p_ids) THEN
    RAISE NOTICE 'está: %', uno.saldo;
  END IF;
  FOR fila IN c_pedidos(uno.id) LOOP
    PERFORM fila."total final";
  END LOOP;
  RETURN QUERY
    SELECT p.cliente_id, SUM(p."total final")::numeric FILTER (WHERE p.id > 0)
    FROM pedido AS p
    JOIN LATERAL (SELECT c.saldo FROM cliente c WHERE c.id = p.cliente_id) l ON l.saldo >= 0
    GROUP BY p.cliente_id;
EXCEPTION
  WHEN division_by_zero OR unique_violation THEN
    RAISE WARNING '% %', SQLERRM, SQLSTATE;
END;
$cuerpo$`.replace(
        'SUM(p."total final")::numeric FILTER (WHERE p.id > 0)',
        '(SUM(p."total final") FILTER (WHERE p.id > 0))::numeric',
      ),
    ],
    [
      'procedimiento',
      `CREATE PROCEDURE caso(p_id bigint, INOUT p_cuantos integer DEFAULT 0)
LANGUAGE plpgsql AS $$
DECLARE
  v_ids bigint[];
  v_estado text;
BEGIN
  WITH nuevos AS (
    INSERT INTO pedido (cliente_id, "total final") VALUES (p_id, 5) RETURNING id, cliente_id
  )
  SELECT array_agg(n.id) INTO v_ids FROM nuevos n;
  INSERT INTO cliente AS c (id, saldo) OVERRIDING SYSTEM VALUE VALUES (p_id, 1)
    ON CONFLICT (id) DO UPDATE SET saldo = c.saldo + EXCLUDED.saldo WHERE c.saldo IS DISTINCT FROM 0;
  UPDATE pedido SET "total final" = s.saldo FROM cliente s WHERE s.id = pedido.cliente_id AND pedido.id = p_id;
  GET DIAGNOSTICS p_cuantos = ROW_COUNT;
  DELETE FROM pedido USING cliente c WHERE c.id = cliente_id AND c.saldo > 1000000;
  EXECUTE 'SELECT $1' INTO v_estado USING p_id;
  MERGE INTO cliente d USING (SELECT cliente_id AS quien, 1 AS mas FROM pedido GROUP BY cliente_id) o
    ON d.id = o.quien WHEN MATCHED THEN UPDATE SET saldo = d.saldo + o.mas;
  FOREACH p_cuantos IN ARRAY ARRAY[1, 2] LOOP
    NULL;
  END LOOP;
END;
$$`,
    ],
  ],
  sqlserver: [
    [
      'procedimiento',
      `CREATE PROCEDURE caso
  @p_tope decimal(10,2) = 100,
  @p_cuantos int = 0 OUTPUT
AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @id bigint, @saldo int = 0, @texto nvarchar(200);
  DECLARE @cambios TABLE (id bigint, antes int);
  DECLARE clientes CURSOR LOCAL FAST_FORWARD FOR SELECT c.id, c.saldo FROM cliente c WHERE c.saldo < @p_tope;
  BEGIN TRY
    BEGIN TRANSACTION;
    OPEN clientes;
    FETCH NEXT FROM clientes INTO @id, @saldo;
    WHILE @@FETCH_STATUS = 0
    BEGIN
      UPDATE c SET c.saldo = c.saldo + 1 OUTPUT deleted.id, deleted.saldo INTO @cambios (id, antes)
        FROM cliente AS c JOIN pedido p ON p.cliente_id = c.id WHERE c.id = @id;
      FETCH NEXT FROM clientes INTO @id, @saldo;
    END;
    CLOSE clientes;
    DEALLOCATE clientes;
    SELECT @p_cuantos = COUNT(*), @saldo = MAX(x.antes) FROM @cambios x;
    IF @p_cuantos = 0
      PRINT 'nada';
    ELSE
      SET @texto = CONCAT(N'hubo ', @p_cuantos);
    WITH sumas AS (SELECT cliente_id, SUM([total final]) AS suma FROM pedido GROUP BY cliente_id)
    MERGE cliente AS d USING sumas AS o ON d.id = o.cliente_id
      WHEN MATCHED AND o.suma > 0 THEN UPDATE SET saldo = o.suma;
    SELECT TOP (5) c.id, nivel = IIF(c.saldo > 1, 'alto', 'bajo'), t.[total final]
      FROM cliente c OUTER APPLY (SELECT TOP 1 p.[total final] FROM pedido p WHERE p.cliente_id = c.id ORDER BY p.id) t
      ORDER BY nivel;
    EXEC sp_executesql N'SELECT @x AS x', N'@x int', @x = @saldo;
    SELECT * INTO #temporal FROM cliente;
    DELETE t FROM #temporal t WHERE t.saldo IS NULL;
    COMMIT;
  END TRY
  BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
  END CATCH;
END`,
    ],
  ],
  oracle: [
    [
      'procedimiento',
      `CREATE OR REPLACE PROCEDURE caso(p_tope IN NUMBER DEFAULT 100, p_cuantos OUT NUMBER)
IS
  CURSOR c_clientes(quien NUMBER) IS SELECT c.id, c.saldo FROM cliente c WHERE c.saldo < quien;
  TYPE t_ids IS TABLE OF cliente.id%TYPE INDEX BY PLS_INTEGER;
  v_ids t_ids;
  v_fila cliente%ROWTYPE;
  v_saldo cliente.saldo%TYPE := 0;
  e_nada EXCEPTION;
  PRAGMA EXCEPTION_INIT(e_nada, -20001);
  FUNCTION doble(p_n NUMBER) RETURN NUMBER IS
  BEGIN
    RETURN p_n * 2;
  END doble;
BEGIN
  p_cuantos := 0;
  FOR r IN c_clientes(p_tope) LOOP
    v_saldo := v_saldo + NVL(r.saldo, 0);
    p_cuantos := p_cuantos + 1;
  END LOOP;
  FOR r IN (SELECT p.id, p."total final" AS total FROM pedido p) LOOP
    EXIT WHEN r.total = 0;
    DBMS_OUTPUT.PUT_LINE('pedido ' || r.id || ': ' || TO_CHAR(r.total, 'FM990.00'));
  END LOOP;
  SELECT c.id BULK COLLECT INTO v_ids FROM cliente c;
  FORALL i IN 1..v_ids.COUNT
    UPDATE cliente SET saldo = doble(1) WHERE id = v_ids(i);
  SELECT * INTO v_fila FROM cliente WHERE ROWNUM = 1;
  MERGE INTO cliente d USING (SELECT cliente_id, COUNT(*) AS n FROM pedido GROUP BY cliente_id) o
    ON (d.id = o.cliente_id) WHEN MATCHED THEN UPDATE SET d.saldo = o.n;
  IF SQL%ROWCOUNT = 0 OR v_fila.saldo IS NULL THEN
    NULL;
  ELSIF v_fila.id < 0 THEN
    RAISE e_nada;
  END IF;
EXCEPTION
  WHEN NO_DATA_FOUND THEN
    RAISE_APPLICATION_ERROR(-20002, 'sin clientes: ' || SQLERRM);
  WHEN OTHERS THEN
    RAISE;
END caso;`,
    ],
  ],
  sqlite: [
    [
      'trigger',
      `CREATE TRIGGER caso AFTER UPDATE OF saldo ON cliente
FOR EACH ROW WHEN NEW.saldo > OLD.saldo
BEGIN
  INSERT INTO pedido (cliente_id, "total final") VALUES (NEW.id, NEW.saldo - OLD.saldo)
    ON CONFLICT (id) DO UPDATE SET "total final" = excluded."total final";
  UPDATE pedido SET "total final" = c.saldo FROM cliente AS c WHERE c.id = pedido.cliente_id AND c.id = NEW.id;
  SELECT CASE WHEN NEW.saldo < 0 THEN RAISE(ABORT, 'saldo negativo') END;
  DELETE FROM pedido WHERE cliente_id IN (SELECT id FROM cliente WHERE saldo IS NULL);
END`,
    ],
  ],
};
LARGOS.mariadb = LARGOS.mysql;
