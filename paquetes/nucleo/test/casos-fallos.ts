import type { ClaseObjeto, MotorSql } from '../src/index.ts';

/** Código con un error, y lo que Esquemia debe decir de él después de probarlo en el motor. */
export interface CasoDeFallo {
  nombre: string;
  clase: ClaseObjeto;
  sql: string;
  que: RegExp;
  linea?: number;
  /** Con el arreglo que se ofrece queda bien, y se puede volver a probar. */
  seArregla?: boolean;
}

type Escribir = (clase: 'funcion' | 'procedimiento', cuerpo: string, declara?: string) => string;

const ESCRIBIR: Record<Exclude<MotorSql, 'sqlite'>, Escribir> = {
  mysql: (clase, cuerpo, declara = '') =>
    clase === 'funcion'
      ? `CREATE FUNCTION caso(p_uno INT)\nRETURNS INT\nREADS SQL DATA\nBEGIN\n  ${declara && `DECLARE ${declara};`}\n  ${cuerpo}\nEND`
      : `CREATE PROCEDURE caso(p_uno INT)\n\n\nBEGIN\n  ${declara && `DECLARE ${declara};`}\n  ${cuerpo}\nEND`,
  mariadb: (...x) => ESCRIBIR.mysql(...x),
  postgresql: (clase, cuerpo, declara = '') =>
    `CREATE ${clase === 'funcion' ? 'FUNCTION caso(p_uno int) RETURNS int' : 'PROCEDURE caso(p_uno int)'}\nLANGUAGE plpgsql AS $$\nDECLARE\n  ${declara && `${declara};`}\nBEGIN\n  ${cuerpo}\nEND\n$$`,
  sqlserver: (clase, cuerpo, declara = '') =>
    `CREATE ${clase === 'funcion' ? 'FUNCTION caso(@p_uno int) RETURNS int' : 'PROCEDURE caso @p_uno int'}\nAS\n\nBEGIN\n  ${declara && `DECLARE ${declara};`}\n  ${cuerpo}\nEND`,
  oracle: (clase, cuerpo, declara = '') =>
    `CREATE OR REPLACE ${clase === 'funcion' ? 'FUNCTION caso(p_uno NUMBER) RETURN NUMBER' : 'PROCEDURE caso(p_uno NUMBER)'}\nIS\n\n  ${declara && `${declara};`}\nBEGIN\n  ${cuerpo}\nEND;`,
};

/** El cuerpo empieza en la línea 6 en todos. */
export function casosDeFallo(motor: MotorSql): CasoDeFallo[] {
  const vista = (sql: string) => `CREATE VIEW caso AS\n${sql}`;
  const deVista: CasoDeFallo[] = [
    {
      nombre: 'un campo mal escrito en una vista',
      clase: 'vista',
      sql: vista('SELECT c.sald\nFROM cliente c'),
      que: /cliente no tiene el campo sald|sald no está declarado/,
      linea: 2,
      seArregla: true,
    },
    {
      nombre: 'una tabla que la consulta no usa',
      clase: 'vista',
      sql: vista('SELECT k.saldo\nFROM cliente c'),
      que: /no usa ninguna tabla que se llame k/,
      linea: 2,
      seArregla: true,
    },
    {
      nombre: 'un campo mal escrito sin su tabla',
      clase: 'vista',
      sql: vista('SELECT id\nFROM cliente\nWHERE sald > 1'),
      que: /sald no está declarado/,
      linea: 4,
      seArregla: true,
    },
    {
      nombre: 'una tabla mal escrita',
      clase: 'vista',
      sql: vista('SELECT 1 AS uno\nFROM clinte'),
      que: /La tabla clinte no existe/,
      linea: 3,
      seArregla: true,
    },
    {
      nombre: 'un paréntesis sin cerrar',
      clase: 'vista',
      sql: vista('SELECT COUNT(id AS uno\nFROM cliente'),
      que: /paréntesis sin cerrar/,
      linea: 2,
    },
    {
      nombre: 'una coma de más',
      clase: 'vista',
      sql: vista('SELECT id,\nFROM cliente'),
      que: /Sobra una coma/,
      linea: 2,
      seArregla: true,
    },
    {
      nombre: 'un campo que está en dos tablas',
      clase: 'vista',
      sql: vista('SELECT id\nFROM cliente c JOIN pedido p ON p.cliente_id = c.id'),
      que: /más de una cosa con ese nombre/,
    },
  ];
  if (motor === 'sqlite') {
    const trigger = (cuerpo: string, evento = 'INSERT') =>
      `CREATE TRIGGER caso\nAFTER ${evento} ON pedido\nFOR EACH ROW\n\nBEGIN\n  ${cuerpo}\nEND`;
    return [
      ...deVista,
      {
        nombre: 'una palabra mal escrita',
        clase: 'trigger',
        sql: trigger('UPDTE cliente SET saldo = 1;'),
        que: /UPDTE no es una palabra/,
        linea: 6,
        seArregla: true,
      },
      {
        nombre: 'falta un punto y coma',
        clase: 'trigger',
        sql: trigger('UPDATE cliente SET saldo = 1\n  UPDATE cliente SET saldo = 2;'),
        que: /Falta un punto y coma/,
        linea: 6,
        seArregla: true,
      },
      {
        nombre: 'OLD al agregar',
        clase: 'trigger',
        sql: trigger('UPDATE cliente SET saldo = OLD.id;'),
        que: /Esa fila no existe en este evento/,
      },
    ];
  }
  const a = motor === 'sqlserver' ? '@' : '';
  const v = ESCRIBIR[motor];
  const tipo = motor === 'oracle' ? 'NUMBER' : 'INT';
  const casos: CasoDeFallo[] = [
    ...deVista,
    {
      nombre: 'una palabra mal escrita',
      clase: 'procedimiento',
      sql: v('procedimiento', `UPDTE cliente SET saldo = 1 WHERE id = ${a}p_uno;`),
      que: /UPDTE no es una palabra/,
      linea: 6,
      seArregla: true,
    },
    {
      nombre: 'un parámetro sin declarar',
      clase: 'procedimiento',
      sql: v('procedimiento', `UPDATE cliente SET saldo = 1 WHERE id = ${a}cual;`),
      que: /cual no está declarado/,
      linea: 6,
      seArregla: true,
    },
    {
      nombre: 'una división entre cero',
      clase: 'funcion',
      sql: v('funcion', `SET x = 1 / (${a}p_uno - ${a}p_uno);`).replace(
        'SET x = ',
        motor === 'sqlserver'
          ? 'RETURN '
          : motor === 'mysql' || motor === 'mariadb'
            ? "SIGNAL SQLSTATE '22012' SET MESSAGE_TEXT = 'division by zero';\n  RETURN 1; -- "
            : 'RETURN ',
      ),
      que: /Se dividió entre cero/,
    },
    {
      nombre: 'un valor repetido',
      clase: 'procedimiento',
      sql: v('procedimiento', 'INSERT INTO cliente (id, saldo) VALUES (1, 1);'),
      que:
        motor === 'sqlserver'
          ? /número de ese campo lo pone el motor/
          : /ya existe y no se puede repetir/,
    },
    {
      nombre: 'una fila que no existe',
      clase: 'procedimiento',
      sql: v('procedimiento', 'INSERT INTO pedido (cliente_id) VALUES (99);'),
      que: /Apunta a una fila que no existe/,
    },
    {
      nombre: 'más campos que valores',
      clase: 'procedimiento',
      sql: v('procedimiento', 'INSERT INTO pedido (id, cliente_id) VALUES (99);'),
      que: /No hay la misma cantidad/,
    },
  ];
  if (motor !== 'sqlserver') {
    casos.push(
      {
        nombre: 'falta un punto y coma',
        clase: 'procedimiento',
        sql: v(
          'procedimiento',
          `UPDATE cliente SET saldo = 1 WHERE id = p_uno\n  UPDATE cliente SET saldo = 2;`,
        ),
        que: /Falta un punto y coma/,
        linea: 6,
        seArregla: true,
      },
      {
        nombre: 'una variable mal escrita',
        clase: 'procedimiento',
        sql: v('procedimiento', 'SELECT COUNT(*) INTO sumas FROM cliente;', `suma ${tipo}`),
        que: /sumas no es una variable declarada/,
        linea: 6,
        seArregla: true,
      },
      {
        nombre: 'un END que falta',
        clase: 'procedimiento',
        sql: v('procedimiento', 'UPDATE cliente SET saldo = 1;').replace(/\nEND;?/, ''),
        que: /Falta un END|termina antes/,
      },
    );
  } else {
    casos.push({
      nombre: 'una variable mal escrita',
      clase: 'procedimiento',
      sql: v('procedimiento', 'SET @sumas = 1;', '@suma int'),
      que: /@sumas no está declarado/,
      linea: 6,
      seArregla: true,
    });
  }
  if (motor === 'postgresql' || motor === 'oracle') {
    casos.push({
      nombre: 'un SELECT que no guarda lo que da',
      clase: 'procedimiento',
      sql: v('procedimiento', 'SELECT saldo FROM cliente;'),
      que: /Este SELECT no guarda lo que da/,
      linea: 6,
      seArregla: motor === 'postgresql',
    });
  }
  if (motor !== 'sqlserver') {
    casos.push(
      {
        nombre: 'el punto y coma de la última sentencia',
        clase: 'procedimiento',
        sql: v('procedimiento', 'UPDATE cliente\n    SET saldo = 1'),
        que: /Falta un punto y coma/,
        linea: 7,
        seArregla: true,
      },
      {
        nombre: 'un IF sin su THEN',
        clase: 'procedimiento',
        sql: v('procedimiento', 'IF p_uno = 1\n    UPDATE cliente SET saldo = 1;\n  END IF;'),
        que: /Falta THEN/,
        linea: 6,
        seArregla: true,
      },
    );
  }
  if (motor === 'postgresql') {
    casos.push({
      nombre: 'un SELECT suelto y sin punto y coma',
      clase: 'procedimiento',
      sql: 'CREATE PROCEDURE procedimiento()\nLANGUAGE plpgsql AS $$\nBEGIN\n  SELECT *\n  FROM cliente\nEND\n$$',
      que: /Falta un punto y coma/,
      linea: 5,
    });
  }
  casos.push({
    nombre: 'una comilla sin cerrar',
    clase: 'procedimiento',
    sql: v('procedimiento', "UPDATE cliente SET saldo = 'uno WHERE id = 1;"),
    que: /comilla sin cerrar/,
    linea: 6,
  });
  casos.push({
    nombre: 'una función que no devuelve nada',
    clase: 'funcion',
    sql: v(
      'funcion',
      motor === 'sqlserver'
        ? 'SET @p_uno = 1;'
        : motor === 'oracle'
          ? 'NULL;'
          : motor === 'postgresql'
            ? 'PERFORM 1;'
            : 'SET p_uno = 1;',
    ),
    que: /nunca devuelve nada|terminó sin devolver/,
  });
  return casos;
}
