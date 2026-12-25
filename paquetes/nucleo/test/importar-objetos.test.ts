import { expect, test } from 'vitest';
import {
  type ContenidoDiagrama,
  diagramaVacio,
  fotoDe,
  generarCambios,
  generarScript,
  importarSql,
  type MotorSql,
  revisarObjetos,
} from '../src/index.ts';
import { escritosAMano, tienda } from './casos-objetos.ts';

const leer = (motor: MotorSql, script: string, base: ContenidoDiagrama = diagramaVacio(motor)) => {
  const { contenido, avisos, objetos } = importarSql(motor, script, base);
  const lista = (contenido.objetos ?? []).map((o) => [o.clase, o.nombre, o.sql]);
  return { contenido, lista, nuevos: objetos.length, avisos: avisos.map((a) => a.mensaje) };
};

test('lee una copia de mysqldump: sin quién lo creó ni las vistas provisionales', () => {
  const { lista, avisos, contenido } = leer(
    'mysql',
    `CREATE TABLE \`a\` (\`id\` int NOT NULL, PRIMARY KEY (\`id\`));
SET @saved_cs_client     = @@character_set_client;
/*!50001 CREATE VIEW \`v\` AS SELECT 
 1 AS \`id\`*/;
/*!50003 SET sql_mode = 'STRICT' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 DEFINER=\`root\`@\`localhost\`*/ /*!50003 TRIGGER \`t\` BEFORE INSERT ON \`a\` FOR EACH ROW BEGIN
  /* se queda */ SET NEW.id = 1; -- y esto
END */;;
DELIMITER ;
DELIMITER ;;
CREATE DEFINER=\`root\`@\`%\` PROCEDURE \`p\`(IN x INT)
    SQL SECURITY INVOKER
BEGIN SELECT 'a;;' IS NULL; END ;;
DELIMITER ;
/*!50001 DROP VIEW IF EXISTS \`v\`*/;
/*!50001 CREATE ALGORITHM=UNDEFINED */
/*!50013 DEFINER=\`root\`@\`localhost\` SQL SECURITY INVOKER */
/*!50001 VIEW \`v\` AS select \`a\`.\`id\` AS \`id\` from \`a\` */;`,
  );
  expect(lista.map(([, nombre]) => nombre)).toEqual(['t', 'v']);
  expect(lista[0]?.[2]).toBe(
    'CREATE TRIGGER `t` BEFORE INSERT ON `a` FOR EACH ROW BEGIN\n  /* se queda */ SET NEW.id = 1; -- y esto\nEND',
  );
  expect(lista[1]?.[2]).toBe(
    'CREATE SQL SECURITY INVOKER VIEW `v` AS select `a`.`id` AS `id` from `a`',
  );
  // El delimitador está dentro del texto: el cliente de MySQL tampoco podría leerlo.
  expect(avisos.join()).toContain('Procedimiento p');
  expect(revisarObjetos('mysql', contenido)).toEqual([]);
});

test('el delimitador puede ir pegado a la última palabra', () => {
  for (const fin of ['$$', '//', ';;', '$fin$']) {
    const { lista, avisos } = leer(
      'mysql',
      `DELIMITER ${fin}\nCREATE PROCEDURE p()\nBEGIN\n  SELECT 1;\nEND${fin}\nCREATE FUNCTION f() RETURNS INT DETERMINISTIC RETURN 1${fin}\nDELIMITER ;`,
    );
    expect(avisos).toEqual([]);
    expect(lista.map(([, nombre]) => nombre)).toEqual(['p', 'f']);
    expect(lista[0]?.[2]).toBe('CREATE PROCEDURE p()\nBEGIN\n  SELECT 1;\nEND');
  }
});

test('una rutina de MySQL sin DELIMITER viene cortada, y se dice', () => {
  const { lista, avisos } = leer(
    'mysql',
    'CREATE PROCEDURE p() BEGIN SELECT 1; SELECT 2; END;\nCREATE PROCEDURE q() SELECT 1;',
  );
  expect(lista.map(([, nombre]) => nombre)).toEqual(['q']);
  expect(avisos).toEqual([
    'Procedimiento p: el script no trae DELIMITER y se corta antes de terminar, así que no se importa.',
  ]);
});

test('en PostgreSQL, un trigger llega con su función si es solo suya', () => {
  const { lista } = leer(
    'postgresql',
    `CREATE TABLE a (id integer PRIMARY KEY); CREATE TABLE b (id integer PRIMARY KEY);
CREATE OR REPLACE FUNCTION public.sola() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
CREATE FUNCTION public.compartida() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
CREATE FUNCTION suma(a int, b int) RETURNS int BEGIN ATOMIC SELECT a; SELECT a + b; END;
CREATE FUNCTION suma(a text) RETURNS int LANGUAGE sql AS 'SELECT 1';
CREATE TRIGGER uno BEFORE INSERT ON a FOR EACH ROW EXECUTE FUNCTION public.sola();
CREATE TRIGGER igual AFTER INSERT ON a FOR EACH ROW EXECUTE FUNCTION compartida();
CREATE TRIGGER igual AFTER INSERT ON b FOR EACH ROW EXECUTE FUNCTION compartida();
CREATE MATERIALIZED VIEW IF NOT EXISTS public.m AS SELECT 1 AS uno WITH NO DATA;`,
  );
  expect(lista.map(([clase, nombre]) => `${clase} ${nombre}`)).toEqual([
    'funcion compartida',
    'funcion suma',
    'funcion suma',
    'trigger uno',
    'trigger igual',
    'trigger igual',
    'vista m',
  ]);
  expect(lista[3]?.[2]).toBe(
    'CREATE FUNCTION sola() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;\n\nCREATE TRIGGER uno BEFORE INSERT ON a FOR EACH ROW EXECUTE FUNCTION public.sola()',
  );
  expect(lista[1]?.[2]).toContain('BEGIN ATOMIC SELECT a; SELECT a + b; END');
  expect(lista[6]?.[2]).toBe('CREATE MATERIALIZED VIEW m AS SELECT 1 AS uno WITH NO DATA');
});

test('SQL Server y Oracle dan sus objetos sin el esquema delante del nombre', () => {
  const ms = leer(
    'sqlserver',
    'CREATE OR ALTER VIEW [dbo].[v 1] AS SELECT 1 AS uno;\nGO\nCREATE PROC dbo.p @x int AS\nSELECT @x;\nSELECT 2;\nGO\n',
  );
  expect(ms.lista).toEqual([
    ['vista', 'v 1', 'CREATE VIEW [v 1] AS SELECT 1 AS uno;'],
    ['procedimiento', 'p', 'CREATE PROC p @x int AS\nSELECT @x;\nSELECT 2;'],
  ]);
  const ora = leer(
    'oracle',
    'CREATE OR REPLACE EDITIONABLE PACKAGE "X"."PAQ" AS\n PROCEDURE uno;\nEND;\n/\nCREATE OR REPLACE FORCE EDITIONABLE VIEW "X"."V" ("ID") AS SELECT 1 FROM dual;\nCREATE OR REPLACE EDITIONABLE FUNCTION "X"."F" RETURN NUMBER IS BEGIN RETURN 1; END;\n/',
  );
  expect(ora.lista).toEqual([
    ['vista', 'V', 'CREATE OR REPLACE FORCE VIEW "V" ("ID") AS SELECT 1 FROM dual'],
    ['funcion', 'F', 'CREATE OR REPLACE FUNCTION "F" RETURN NUMBER IS BEGIN RETURN 1; END;'],
  ]);
  expect(ora.avisos).toEqual(['Lo que el diagrama no guarda, no se importa: 1 paquete.']);
});

test('no cambia los que ya están en el diagrama, y borra los que el script borra', () => {
  const base = leer('sqlite', 'CREATE VIEW v AS SELECT 1 AS uno;').contenido;
  const { lista, avisos, nuevos } = leer(
    'sqlite',
    'CREATE VIEW V AS SELECT 2 AS dos; CREATE VIEW w AS SELECT 3 AS tres; CREATE VIEW x AS SELECT 4; DROP VIEW IF EXISTS x;',
    base,
  );
  expect(lista.map(([, nombre, sql]) => [nombre, sql])).toEqual([
    ['v', 'CREATE VIEW v AS SELECT 1 AS uno'],
    ['w', 'CREATE VIEW w AS SELECT 3 AS tres'],
  ]);
  expect(nuevos).toBe(1);
  expect(avisos).toEqual(['Vista V ya está en el diagrama, y no se cambia.']);
});

test('lo que la cuenta no puede leer se dice, y el script de cambios no lo toca', () => {
  const lectura = {
    script: 'CREATE VIEW `deudores`;\nCREATE TRIGGER `x`;',
    base: 'b',
    esquema: '',
  };
  const diagrama = escritosAMano('mysql');
  const foto = fotoDe('mysql', lectura, 'b', diagrama);
  expect(foto.avisos.map((a) => a.mensaje)).toEqual([
    'La cuenta no puede ver cómo está hecho lo siguiente: 1 vista, 1 trigger. Para traerlo, importa un script de la base.',
  ]);
  const { script, advertencias } = generarCambios('mysql', foto, diagrama);
  expect(script).toContain('CREATE FUNCTION doble');
  expect(script).not.toMatch(/create view deudores/);
  expect(advertencias.map((a) => a.mensaje).join()).toContain('el script no los toca: deudores.');
});

test('la lectura guardada no puede meter en el script una orden del cliente', () => {
  const diagrama = tienda('postgresql');
  const lectura = { script: generarScript('postgresql', diagrama), base: 'b', esquema: '' };
  const foto = fotoDe('postgresql', lectura, 'b', diagrama);
  const objeto = { clase: 'vista' as const, nombre: 'v', x: 0, y: 0, id: 'v' };
  const mala = {
    ...foto,
    contenido: {
      ...foto.contenido,
      objetos: [
        { ...objeto, sql: 'CREATE VIEW v AS SELECT saldo FROM cliente\n\\! rm -rf x' },
        { ...objeto, id: 'w', nombre: 'w', sql: 'CREATE VIEW w AS SELECT saldo FROM cliente' },
      ],
    },
  };
  // Cambiar el tipo obliga a quitar y volver a crear las vistas de la lectura.
  const cambiado = {
    ...diagrama,
    tablas: diagrama.tablas.map((t) => ({
      ...t,
      campos: t.campos.map((x) => (x.nombre === 'saldo' ? { ...x, tipo: 'bigint' } : x)),
    })),
  };
  const { script } = generarCambios('postgresql', mala, cambiado);
  expect(script).toContain('CREATE VIEW w AS');
  expect(script).not.toContain('\\!');
  // Y uno del diagrama con errores tampoco va, aunque se diga.
  const propio = generarCambios('postgresql', foto, {
    ...cambiado,
    objetos: [{ ...objeto, sql: 'CREATE VIEW v AS SELECT 1; DROP TABLE cliente' }],
  });
  expect(propio.script).not.toContain('DROP TABLE');
  expect(propio.advertencias[0]?.mensaje).toBe(
    'Tienen algo que corregir, y no van en el script: v.',
  );
});
