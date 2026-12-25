import { describe, expect, test } from 'vitest';
import {
  agregarCampo,
  buscarTabla,
  type Campo,
  type ContenidoDiagrama,
  cajaTabla,
  cambiarAcciones,
  cambiarTabla,
  contenidoDiagrama,
  crearTabla,
  diagramaVacio,
  generarOracle,
  importarSql,
  relacionarTablas,
  revisarOracle,
  seTocan,
} from '../src/index.ts';
import { casosInvalidos, casosValidos, type Datos, taller } from './casos-comunes.ts';
import { plantillasDe } from './plantillas-prueba.ts';
import { sentenciasOracle, servidorOracle } from './servidor-oracle.ts';

const { conTablas, cambiar, conCampo, conIndice, conCheck, haciaUnico } = taller('oracle');
const texto: Partial<Campo> = { tipo: 'VARCHAR2', parametros: '255' };
const actualizar = { lista: false, actualizar: true };

const DATOS: Datos = {
  texto,
  entero: { tipo: 'NUMBER', parametros: '10' },
  decimal: { tipo: 'NUMBER', parametros: '12,2' },
  lista: 'ENUM',
  largo: 128,
  condicion:
    "LENGTH(x) > 3 AND x NOT LIKE '%)%' AND SUBSTR(x, 1, 1) <> 'z' AND REGEXP_LIKE(x, '^a')",
  defectos: [
    [{ tipo: 'NUMBER' }, '-9223372036854775808'],
    [{ tipo: 'NUMBER', parametros: '5,2' }, '-999.99'],
    [{ tipo: 'BINARY_DOUBLE' }, '1.5e3'],
    [{ tipo: 'BINARY_FLOAT' }, '-3.4e38'],
    [{ tipo: 'BOOLEAN' }, 'true'],
    [texto, "l'eña \\ 1 & más"],
    [texto, 'uno;\n/\n#dos\n\n@tres'],
    [texto, "'null'"],
    [texto, "''"],
    [{ tipo: 'VARCHAR2', parametros: '1' }, '😀'],
    [{ tipo: 'NVARCHAR2', parametros: '3' }, 'ñ😀'],
    [texto, "(LOWER('A' || 'B'))"],
    [{ tipo: 'CHAR', parametros: '6' }, 'activo'],
    [{ tipo: 'CLOB' }, 'largo'],
    [{ tipo: 'ENUM', valores: ['a', "b'c"] }, "b'c"],
    [{ tipo: 'DATE' }, '2024-02-29'],
    [{ tipo: 'DATE' }, '2024-02-29 08:30'],
    [{ tipo: 'DATE' }, 'SYSDATE'],
    [{ tipo: 'TIMESTAMP', parametros: '3' }, '2026-01-31T08:30:00.123'],
    [{ tipo: 'TIMESTAMP' }, 'now()'],
    [{ tipo: 'TIMESTAMP' }, '(CURRENT_TIMESTAMP)'],
    [{ tipo: 'TIMESTAMP WITH TIME ZONE' }, 'SYSTIMESTAMP'],
    [{ tipo: 'TIMESTAMP WITH TIME ZONE', parametros: '0' }, '2026-01-31'],
    [{ tipo: 'INTERVAL DAY TO SECOND' }, "(INTERVAL '8:30' HOUR TO MINUTE)"],
    [{ tipo: 'RAW', parametros: '16' }, 'SYS_GUID()'],
    [{ tipo: 'RAW', parametros: '2' }, '0x1f2e'],
    [{ tipo: 'BLOB' }, '0x1f2e'],
    [{ tipo: 'JSON' }, '{"a": "b\'c"}'],
    [{ tipo: 'NUMBER' }, 'NULL'],
  ],
};

const VALIDOS: Record<string, ContenidoDiagrama> = {
  'fecha que se actualiza en una tabla llamada como otro tipo': conCampo(
    { tipo: 'TIMESTAMP WITH TIME ZONE', parametros: '3', postgres: actualizar },
    conTablas('timestamp'),
  ),
  ...casosValidos('oracle', DATOS),
  'muchas cascadas a la misma tabla': (() => {
    let c = conTablas('a', 'b', 'c');
    for (const [uno, otra] of [
      ['t0', 't1'],
      ['t0', 't2'],
      ['t1', 't2'],
      ['t2', 't2'],
    ] as const) {
      c = relacionarTablas(c, 'uno-muchos', uno, otra);
      c = cambiarAcciones(c, c.relaciones.at(-1)?.id ?? '', { alBorrar: 'CASCADE' });
    }
    return c;
  })(),
  'fecha que se actualiza sola': [
    'DATE',
    'TIMESTAMP',
    'TIMESTAMP WITH TIME ZONE',
    'TIMESTAMP WITH LOCAL TIME ZONE',
  ].reduce(
    (c, tipo, i) =>
      conCampo(
        { nombre: ['uno', "l'eña dos", 'date', 'año'][i] ?? '', tipo, postgres: actualizar },
        c,
      ),
    conTablas('a'),
  ),
  'índice que se llama como una tabla': conIndice(conCampo(DATOS.entero), ['x'], { nombre: 'a' }),
  'índice con zona horaria': conIndice(conCampo({ tipo: 'TIMESTAMP WITH TIME ZONE' }), ['x']),
  'índice largo': conIndice(
    conCampo(
      { nombre: 'y', tipo: 'VARCHAR2', parametros: '590' },
      conCampo({ tipo: 'VARCHAR2', parametros: '4000' }),
    ),
    ['x', 'y'],
  ),
  'lista con muchos valores': conCampo({
    tipo: 'ENUM',
    valores: Array.from({ length: 200 }, (_, i) => `${'v'.repeat(20)}${i}`),
  }),
  'condición con un nombre entre comillas': conCheck(
    conCampo({ ...DATOS.entero, nombre: 'date' }),
    '"date" > 0 AND "ID" > 0 AND id < 9',
  ),
};

const INVALIDOS: Record<string, ContenidoDiagrama> = {
  ...casosInvalidos('oracle', DATOS),

  'nombre muy largo': conTablas('ñ'.repeat(65)),
  'CLOB único': conCampo({ tipo: 'CLOB', unico: true }),
  'BLOB en un índice': conIndice(conCampo({ tipo: 'BLOB' }), ['x']),
  'zona horaria única': conCampo({ tipo: 'TIMESTAMP WITH TIME ZONE', unico: true }),
  'índice repetido': conIndice(conTablas('a'), ['id']),
  'el mismo índice en dos tablas': conIndice(
    conIndice(
      agregarCampo(conCampo(DATOS.entero, conTablas('a', 'b')), 't1', { nombre: 'y' }),
      ['x'],
      { nombre: 'ix' },
    ),
    ['y'],
    { nombre: 'IX' },
    't1',
  ),
  'dos restricciones con el mismo nombre': conCheck(
    conCheck(conTablas('a', 'b'), 'id > 0', 'r'),
    'id > 0',
    'R',
    't1',
  ),
  'condición con la fecha de hoy': conCheck(conCampo({ tipo: 'DATE' }), 'x < SYSDATE'),
  'palabra reservada sin comillas': conCheck(
    conCampo({ ...DATOS.entero, nombre: 'number' }),
    'number > 0',
  ),
  'comillas que no son como se guardó': conCheck(conCampo(DATOS.entero), '"x" > 0'),
  'símbolos de otro lenguaje en una condición': conCheck(conCampo(DATOS.entero), 'x > :x'),
  'nombre con # sin comillas': conCheck(conCampo({ ...DATOS.entero, nombre: '#x' }), '#x > 0'),
  'nombre que empieza con un número': conCheck(
    conCampo({ ...DATOS.entero, nombre: '9n' }),
    '9n > 0',
  ),
  'tipo donde iría un campo': conCheck(conTablas('a'), 'number IS NULL'),
  'fecha que se actualiza en una tabla llamada como su tipo': conCampo(
    { tipo: 'TIMESTAMP', postgres: actualizar },
    conTablas('timestamp'),
  ),
  'fecha que se actualiza en una tabla llamada como la clave': conCampo(
    { tipo: 'DATE', postgres: actualizar },
    conTablas('NUMBER'),
  ),
  'dos autoincrementos': (() => {
    const c = conCampo(DATOS.entero);
    const [t] = c.tablas;
    if (!t) throw new Error();
    const campos = t.campos.map((x) => ({ ...x, autoincremento: true, nulo: false }));
    return { ...c, tablas: [{ ...t, campos }] };
  })(),
  'dos relaciones iguales': (() => {
    const c = relacionarTablas(conTablas('a', 'b'), 'uno-muchos', 't0', 't1');
    return { ...c, relaciones: c.relaciones.flatMap((r) => [r, { ...r, id: 'otra' }]) };
  })(),
  'texto demasiado largo': conCampo({ tipo: 'VARCHAR2', parametros: '4001' }),
};

/** Lo que solo falla al guardar una fila. */
const DEFECTOS_MALOS: [Partial<Campo>, string][] = [
  [{ tipo: 'NUMBER', parametros: '4,2' }, '1000'],
  [{ tipo: 'VARCHAR2', parametros: '1' }, 'ab'],
  [{ tipo: 'NVARCHAR2', parametros: '1' }, '😀'],
  [{ tipo: 'RAW', parametros: '1' }, '0x1f2e'],
  [{ tipo: 'RAW', parametros: '15' }, 'SYS_GUID()'],
  [{ tipo: 'BOOLEAN' }, '2'],
  [{ tipo: 'JSON' }, '{'],
  [{ ...texto, nulo: false }, "''"],
];

const errores = (c: ContenidoDiagrama) => revisarOracle(c).filter((p) => p.nivel === 'error');
const plantillas = plantillasDe('oracle');

test('el script de dos tablas relacionadas', () => {
  let c = conCampo({ ...texto, unico: true }, conTablas('a', 'order'));
  c = conCampo({ nombre: 'cambio', tipo: 'DATE', postgres: actualizar }, c);
  c = relacionarTablas(c, 'uno-muchos', 't0', 't1');
  c = cambiar(c, 't0', 'x', { comentario: "l'eña & algo" });
  c = cambiarAcciones(c, c.relaciones[0]?.id ?? '', { alBorrar: 'CASCADE' });
  expect(generarOracle(c)).toBe(`SET DEFINE OFF

CREATE TABLE a (
  id NUMBER(19) GENERATED BY DEFAULT ON NULL AS IDENTITY NOT NULL PRIMARY KEY,
  x VARCHAR2(255 CHAR) UNIQUE,
  cambio DATE
);

CREATE TABLE "order" (
  id NUMBER(19) GENERATED BY DEFAULT ON NULL AS IDENTITY NOT NULL PRIMARY KEY,
  a_id NUMBER(19) NOT NULL
);

CREATE INDEX ix_order_a_id ON "order" (a_id);

ALTER TABLE "order"
  ADD CONSTRAINT fk_order_a FOREIGN KEY (a_id) REFERENCES a (id)
  ON DELETE CASCADE;

COMMENT ON COLUMN a.x IS 'l''eña & algo';

CREATE OR REPLACE TRIGGER set_a_cambio
BEFORE UPDATE ON a FOR EACH ROW
BEGIN
  IF NOT UPDATING('CAMBIO') THEN
    :NEW.cambio := SYSDATE;
  END IF;
END;
/
`);
});

test('los mensajes no dejan ningún hueco sin llenar', () => {
  const malos = DEFECTOS_MALOS.map(([campo, porDefecto]) =>
    conCampo({ ...campo, porDefecto }, conTablas('a')),
  );
  for (const c of [...Object.values(INVALIDOS), ...malos]) {
    for (const { mensaje } of revisarOracle(c)) expect(mensaje).not.toMatch(/\{\w+\}|undefined/);
  }
});

test.each([...Object.entries(VALIDOS), ...plantillas])('sin errores: %s', (_, c) => {
  expect(errores(c)).toEqual([]);
  expect(contenidoDiagrama.safeParse(c).success).toBe(true);
  // SQL*Plus corta las líneas más largas.
  expect(
    Math.max(
      ...generarOracle(c)
        .split('\n')
        .map((x) => x.length),
    ),
  ).toBeLessThan(2500);
});

test.each(Object.entries(INVALIDOS))('con errores: %s', (_, c) => {
  const antes = errores(c);
  expect(antes.length).toBeGreaterThan(0);
  for (const p of antes) {
    if (p.arreglo) expect(errores(p.arreglo.aplicar(c)).length).toBeLessThan(antes.length);
  }
});

test.each(DEFECTOS_MALOS)(
  'avisa de un valor por defecto que no cabe: %j %s',
  (datos, porDefecto) => {
    expect(errores(conCampo({ ...datos, porDefecto }))).toHaveLength(1);
  },
);

test('avisa de una clave que no cabe y de un texto vacío entre los valores', () => {
  const c = conIndice(
    conCampo(
      { ...texto, parametros: '4000', nombre: 'y' },
      conCampo({ ...texto, parametros: '4000' }),
    ),
    ['x', 'y'],
  );
  expect(errores(c)).toHaveLength(1);
  const lista = conCampo({ tipo: 'ENUM', valores: ['a', ''] });
  const [p] = revisarOracle(lista);
  expect(p?.nivel).toBe('aviso');
  expect(p?.arreglo?.aplicar(lista).tablas[0]?.campos[1]?.valores).toEqual(['a']);
});

test('lo que se escriba no puede cortar el script y ejecutar otra cosa', () => {
  const malo = 'x\n/\nDROP TABLE b;\n';
  let c = conCheck(
    conCampo({ nombre: malo, ...texto, comentario: malo, porDefecto: malo }),
    "x <> 'a;\nDROP TABLE b;\n'",
    malo,
  );
  c = conCampo({ ...texto, nombre: 'y', porDefecto: "('a;\nDROP TABLE b;\n')" }, c);
  c = cambiarTabla(c, 't0', { nombre: 'a" (x INT);\nDROP TABLE b;\n', comentario: malo });
  expect(generarOracle(c)).not.toMatch(/^\s*(DROP|\/)/m);
  expect(errores(c).length).toBeGreaterThan(0);
});

test('un campo no se relaciona con él mismo', () => {
  const c = relacionarTablas(conTablas('a', 'b'), 'uno-muchos', 't0', 't1');
  const [r] = c.relaciones;
  const [par] = r?.pares ?? [];
  if (!r || !par) throw new Error();
  const solo = { ...r, origen: 't0', pares: [{ origen: par.destino, destino: par.destino }] };
  expect(errores({ ...c, relaciones: [solo] })).toHaveLength(1);
});

test('Oracle no cambia las claves foráneas al cambiar la clave a la que apuntan', () => {
  const c = haciaUnico(DATOS.entero);
  expect(c.relaciones).toMatchObject([{ alBorrar: 'NO ACTION', alActualizar: 'NO ACTION' }]);
});

test.each([...Object.entries(VALIDOS), ...plantillas])(
  'un script de Esquemia se importa y vuelve a salir igual: %s',
  (_, c) => {
    const script = generarOracle(c);
    const { contenido, avisos } = importarSql('oracle', script, diagramaVacio('oracle'));
    expect(generarOracle(contenido)).toBe(
      script.replace(' DEFAULT NULL', '').replace('"ID" > 0', 'ID > 0'),
    );
    expect(avisos).toEqual([]);
  },
);

test('lee lo que escriben Oracle y SQL Developer', () => {
  const { contenido, avisos } = importarSql(
    'oracle',
    `--------------------------------------------------------
--  DDL for Table EMP
--------------------------------------------------------
SET DEFINE OFF;
REM una nota; con punto y coma
CREATE SEQUENCE "RH"."EMP_SEQ" MINVALUE 1 START WITH 21 CACHE 20;
  CREATE TABLE "RH"."EMP" 
   (	"EMPNO" NUMBER(4,0) GENERATED ALWAYS AS IDENTITY MINVALUE 1 MAXVALUE 9999 INCREMENT BY 1 START WITH 100 CACHE 20 NOORDER  NOCYCLE  NOKEEP  NOSCALE , 
	"ENAME" VARCHAR2(10 BYTE) COLLATE "USING_NLS_COMP" DEFAULT 'sin nombre', 
	"Apodo" VARCHAR2(6 CHAR) DEFAULT q'[it's]', 
	"HIREDATE" DATE DEFAULT sysdate, 
	"VISTO" TIMESTAMP (6) WITH LOCAL TIME ZONE DEFAULT current_timestamp, 
	"SAL" NUMBER(7,2) DEFAULT -1.5, 
	"ACTIVO" NUMBER(1,0) DEFAULT 1, 
	"TOTAL" NUMBER GENERATED ALWAYS AS ("SAL"*12) VIRTUAL , 
	"GUIA" RAW(16) DEFAULT sys_guid(), 
	"FOTO" LONG RAW, 
	"EXTRA" CLOB, 
	"TURNO" INTERVAL DAY (2) TO SECOND (6), 
	"SITIO" "MDSYS"."SDO_GEOMETRY" , 
	"MGR" NUMBER(4,0), 
	 CONSTRAINT "SAL_OK" CHECK ("SAL" > 0 AND "ENAME" <> '"SAL"') ENABLE, 
	 CONSTRAINT "ACTIVO_OK" CHECK ("ACTIVO" IN (0, 1)) ENABLE, 
	 CONSTRAINT "APODO_OK" CHECK ("Apodo" IN ('uno', 'dos''x')) DISABLE, 
	 CONSTRAINT "PK_EMP" PRIMARY KEY ("EMPNO")
  USING INDEX PCTFREE 10 INITRANS 2 MAXTRANS 255 
  STORAGE(INITIAL 65536 NEXT 1048576 MINEXTENTS 1)
  TABLESPACE "USERS"  ENABLE
   ) SEGMENT CREATION IMMEDIATE 
  PCTFREE 10 PCTUSED 40 INITRANS 1 MAXTRANS 255 
 NOCOMPRESS LOGGING
  TABLESPACE "USERS" 
 LOB ("EXTRA") STORE AS SECUREFILE (ENABLE STORAGE IN ROW) ;
REM INSERTING into RH.EMP
Insert into RH.EMP (EMPNO,ENAME) values (1,'x; CREATE TABLE no (id INT);');
   COMMENT ON COLUMN "RH"."EMP"."SAL" IS 'Lo que gana; al mes';
   COMMENT ON TABLE "RH"."EMP"  IS 'Quién trabaja aquí';
  CREATE UNIQUE INDEX "RH"."UQ_ENAME" ON "RH"."EMP" ("ENAME") 
  PCTFREE 10 INITRANS 2 TABLESPACE "USERS" ;
  CREATE INDEX "RH"."IX_ALTA" ON "RH"."EMP" ("HIREDATE" DESC, "SAL");
  CREATE BITMAP INDEX "RH"."IX_ACTIVO" ON "RH"."EMP" ("ACTIVO");
  CREATE INDEX "RH"."IX_MAYUS" ON "RH"."EMP" (UPPER("ENAME"));
  CREATE OR REPLACE EDITIONABLE TRIGGER "RH"."EMP_BI" 
before insert on emp
for each row
begin
  select emp_seq.nextval into :new.empno from dual;
end;

/
ALTER TRIGGER "RH"."EMP_BI" ENABLE;
CREATE OR REPLACE PACKAGE rh.p AS
  PROCEDURE q;
END;
/
  ALTER TABLE "RH"."EMP" MODIFY ("ENAME" NOT NULL ENABLE);
  ALTER TABLE "RH"."EMP" MODIFY ("SAL" CONSTRAINT "SAL_NN" NOT NULL ENABLE);
  ALTER TABLE "RH"."EMP" ADD CHECK ("HIREDATE" IS NOT NULL) ENABLE;
  ALTER TABLE "RH"."EMP" ADD CONSTRAINT "EXTRA_JSON" CHECK ("EXTRA" IS JSON) ENABLE;
  ALTER TABLE "RH"."EMP" ADD CONSTRAINT "FK_MGR" FOREIGN KEY ("MGR")
	  REFERENCES "RH"."EMP" ("EMPNO") ON DELETE SET NULL ENABLE;
CREATE GLOBAL TEMPORARY TABLE paso (id INT) ON COMMIT DELETE ROWS;
create table otra (
  id integer constraint otra_pk primary key,
  codigo varchar(5), letra char, precio decimal, medida float(63), entero number(*,0),
  emp references emp on delete cascade
);
alter table otra add (uno int default 1 not null, dos date);
alter table otra add ( constraint otra_uq unique (dos), constraint otra_ck check (uno > 0) , tres int );
alter table otra add constraint otra_u2 unique (uno, dos) add cuatro int;
create unique index otra_ix on otra (id);
alter table otra modify precio number(8,2) default 0;
alter table otra modify (codigo varchar2(9), letra not null);
CREATE VIEW v AS SELECT 1 AS uno FROM dual;`,
    diagramaVacio('oracle'),
  );
  const [emp, otra] = contenido.tablas;
  const tipos = (t = emp) =>
    t?.campos.map((c) => `${c.nombre} ${c.tipo}${c.parametros && `(${c.parametros})`}`);
  expect(tipos()).toEqual([
    'EMPNO NUMBER(4)',
    'ENAME VARCHAR2(10)',
    'Apodo VARCHAR2(6)',
    'HIREDATE DATE',
    'VISTO TIMESTAMP WITH LOCAL TIME ZONE(6)',
    'SAL NUMBER(7,2)',
    'ACTIVO BOOLEAN',
    'TOTAL NUMBER',
    'GUIA RAW(16)',
    'FOTO BLOB',
    'EXTRA JSON',
    'TURNO INTERVAL DAY TO SECOND',
    'SITIO CLOB',
    'MGR NUMBER(4)',
  ]);
  expect(emp?.campos).toMatchObject([
    { pk: true, autoincremento: true },
    { porDefecto: 'sin nombre', unico: true, nulo: false },
    { porDefecto: "it's" },
    { porDefecto: 'sysdate', nulo: false },
    { porDefecto: '(current_timestamp)' },
    { porDefecto: '-1.5', nulo: false, comentario: 'Lo que gana; al mes' },
    { porDefecto: '1' },
    {},
    { porDefecto: 'sys_guid()' },
    {},
    {},
    {},
    {},
    {},
  ]);
  expect(emp?.comentario).toBe('Quién trabaja aquí');
  expect(emp?.restricciones).toMatchObject([
    { nombre: 'SAL_OK', expresion: `SAL > 0 AND ENAME <> '"SAL"'` },
  ]);
  expect(emp?.indices).toMatchObject([{ nombre: 'IX_ALTA' }, { nombre: 'IX_ACTIVO' }]);
  expect(tipos(otra)).toEqual([
    'id NUMBER(38)',
    'codigo VARCHAR2(9)',
    'letra CHAR(1)',
    'precio NUMBER(8,2)',
    'medida NUMBER',
    'entero NUMBER(38)',
    'emp NUMBER(4)',
    'uno NUMBER(38)',
    'dos DATE',
    'tres NUMBER(38)',
    'cuatro NUMBER(38)',
  ]);
  expect(otra?.campos).toMatchObject([
    { pk: true },
    { nulo: true },
    { nulo: false },
    { porDefecto: '0' },
    {},
    {},
    { nulo: true },
    { porDefecto: '1', nulo: false },
    { unico: true },
    {},
    {},
  ]);
  expect(otra?.indices).toMatchObject([{ nombre: 'otra_u2', unico: true }]);
  expect(otra?.restricciones).toMatchObject([{ nombre: 'otra_ck' }]);
  expect(contenido.relaciones).toMatchObject([{ alBorrar: 'SET NULL' }, { alBorrar: 'CASCADE' }]);
  expect(errores(contenido)).toEqual([]);
  expect(avisos.map((a) => a.mensaje)).toEqual([
    'EMP.TOTAL: es un campo calculado, y queda como uno normal.',
    'EMP.FOTO: el tipo LONG RAW no está en Esquemia, y queda como BLOB.',
    'EMP.SITIO: el tipo SDO_GEOMETRY no está en Esquemia, y queda como CLOB.',
    "EMP: la condición Apodo IN ('uno', 'dos''x') está desactivada, y no se importa.",
    'EMP: el índice IX_MAYUS usa una expresión, y no se importa.',
    'paso es una tabla temporal, y no se importa.',
    'EMP: su numeración empieza en 1, y no en 100.',
    'EMP: sus campos quedan sin COLLATE USING_NLS_COMP.',
    'EMP: sus índices con DESC quedan en el orden normal.',
    'El diagrama solo guarda tablas. No se importa: 1 secuencia, 1 disparador, 1 paquete, 1 vista.',
  ]);
});

test('un diagrama nuevo empieza con los tipos de Oracle', () => {
  const c = agregarCampo(crearTabla(diagramaVacio('oracle'), 0, 0, 't0'), 't0');
  expect(c.tablas[0]?.campos).toMatchObject([
    { tipo: 'NUMBER', parametros: '19', autoincremento: true, sinSigno: false },
    { tipo: 'VARCHAR2', parametros: '255' },
  ]);
});

test.each(plantillas)('la plantilla %s no tiene problemas ni tablas encimadas', (_, c) => {
  expect(revisarOracle(c)).toEqual([]);
  for (const a of c.tablas) {
    expect(c.tablas.filter((b) => a !== b && seTocan(cajaTabla(a), cajaTabla(b)))).toEqual([]);
  }
});

const direcciones = (process.env.ORACLE_URLS ?? '').split(',').filter(Boolean);

describe.skipIf(!direcciones.length).each(direcciones)('en %s', (direccion) => {
  const ejecutar = servidorOracle(direccion);
  const contar = 'SELECT COUNT(*) AS n FROM user_tables';

  test.each([...Object.entries(VALIDOS), ...plantillas])(
    'crea: %s',
    async (_, c) => {
      expect(await ejecutar(generarOracle(c), contar)).toEqual([{ N: c.tablas.length }]);
    },
    60_000,
  );

  test.each(Object.entries(INVALIDOS))(
    'rechaza: %s',
    async (caso, c) => {
      const fila =
        caso === 'defecto de texto en un número' ? 'INSERT INTO a (x) VALUES (DEFAULT)' : contar;
      await expect(ejecutar(generarOracle(c), fila)).rejects.toThrow();
    },
    60_000,
  );

  test('rechaza los valores por defecto que no caben', async () => {
    for (const [datos, porDefecto] of DEFECTOS_MALOS) {
      const script = generarOracle(conCampo({ ...datos, porDefecto }));
      await expect(
        ejecutar(script, 'INSERT INTO a (x) VALUES (DEFAULT)'),
        porDefecto,
      ).rejects.toThrow();
    }
  }, 60_000);

  test('los valores por defecto y los comentarios quedan como se escribieron', async () => {
    let c = VALIDOS['valores por defecto'] as ContenidoDiagrama;
    c = cambiarTabla(c, 't0', { comentario: "l'eña\n\ndos & tres" });
    const script = `${generarOracle(c)}\nINSERT INTO defectos (c0) VALUES (DEFAULT);`;
    const [fila] = await ejecutar(
      script,
      `SELECT d.*, TO_CHAR(c16, 'YYYY-MM-DD HH24:MI') AS momento, TO_CHAR(c18) AS fino,
         (SELECT comments FROM user_tab_comments WHERE table_name = 'DEFECTOS') AS comentario
       FROM defectos d`,
    );
    expect(fila).toMatchObject({
      C1: -999.99,
      C2: 1500,
      C4: 1,
      C5: "l'eña \\ 1 & más",
      C6: 'uno;\n/\n#dos\n\n@tres',
      C7: 'null',
      C8: null,
      C9: '😀',
      C10: 'ñ😀',
      C11: 'ab',
      C12: 'activo',
      C13: 'largo',
      C14: "b'c",
      MOMENTO: '2024-02-29 08:30',
      FINO: expect.stringContaining('08.30.00.123'),
      C25: Buffer.from([0x1f, 0x2e]),
      C27: '{"a": "b\'c"}',
      C28: null,
      COMENTARIO: "l'eña\n\ndos & tres",
    });
  }, 60_000);

  test('la fecha de modificación se pone sola, y respeta la que se escriba', async () => {
    for (const nombre of ['cambio', "l'eña dos", 'date']) {
      const c = conCampo(
        { nombre, tipo: 'TIMESTAMP', postgres: actualizar },
        conCampo({ nombre: 'y', ...DATOS.entero }),
      );
      const campo = nombre === 'cambio' ? nombre : `"${nombre}"`;
      const script = `${generarOracle(c)}
INSERT INTO a (y) VALUES (1);
INSERT INTO a (y) VALUES (2);
INSERT INTO a (y) VALUES (3);
UPDATE a SET y = 5 WHERE id < 3;
UPDATE a SET ${campo} = DATE '2021-01-01' WHERE id = 2;`;
      expect(
        await ejecutar(
          script,
          `SELECT COUNT(${campo}) AS puestas, MIN(EXTRACT(YEAR FROM ${campo})) AS menor FROM a`,
        ),
      ).toEqual([{ PUESTAS: 2, MENOR: 2021 }]);
    }
  }, 60_000);

  test('lo que Oracle guarda se vuelve a importar igual', async () => {
    for (const [nombre, c] of [...plantillas, ['tienda', VALIDOS.tienda] as const]) {
      if (!c) throw new Error();
      const script = generarOracle(c);
      const filas = await ejecutar(
        script,
        `SELECT DBMS_METADATA.GET_DDL('TABLE', table_name) AS ddl FROM user_tables
           JOIN user_objects ON object_name = table_name AND object_type = 'TABLE' ORDER BY object_id`,
      );
      const { contenido, avisos } = importarSql(
        'oracle',
        filas.map((f) => `${f.DDL};`).join('\n'),
        diagramaVacio('oracle'),
      );
      expect(errores(contenido), nombre).toEqual([]);
      expect(avisos, nombre).toEqual([]);
      const resumen = (x: ContenidoDiagrama) => ({
        tablas: x.tablas.map((t) => ({
          nombre: t.nombre.toUpperCase(),
          campos: t.campos.map((f) => [
            f.nombre.toUpperCase(),
            f.tipo,
            // Lo que no se escribe, Oracle lo dice: TIMESTAMP(6).
            f.tipo.startsWith('TIMESTAMP') ? '' : f.parametros,
            f.valores,
            f.pk,
            f.nulo,
            f.unico,
            f.autoincremento,
          ]),
        })),
        relaciones: x.relaciones
          .map((r) => {
            const [de, a] = [r.origen, r.destino].map((id) => buscarTabla(x, id)?.nombre);
            return `${de} ${a} ${r.alBorrar}`.toUpperCase();
          })
          .sort(),
      });
      expect(resumen(contenido), nombre).toEqual(resumen(c));
    }
  }, 120_000);

  test('ningún nombre sin comillas es una palabra reservada', async () => {
    const palabras =
      'date number user level comment size mode start type name value estado año _x access'.split(
        ' ',
      );
    const c = palabras.reduce(
      (x, nombre) => conCampo({ nombre, tipo: 'DATE', postgres: actualizar }, x),
      conTablas(...palabras),
    );
    expect(await ejecutar(generarOracle(c), contar)).toEqual([{ N: palabras.length }]);
  }, 60_000);
});

test('las sentencias se cortan como en SQL*Plus', () => {
  expect(
    sentenciasOracle(
      'SET DEFINE OFF\n\nA\nb;\nC;\nCREATE OR REPLACE TRIGGER x\nBEGIN\n;\nEND;\n/\n',
    ),
  ).toEqual(['A\nb', 'C', 'CREATE OR REPLACE TRIGGER x\nBEGIN\n;\nEND;']);
});
