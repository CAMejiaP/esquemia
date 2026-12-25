import { describe, expect, test } from 'vitest';
import {
  agregarCampo,
  type Campo,
  type ContenidoDiagrama,
  cajaTabla,
  cambiarAcciones,
  cambiarBase,
  cambiarTabla,
  cascadasQueChocan,
  contenidoDiagrama,
  crearTabla,
  diagramaVacio,
  generarSqlserver,
  importarSql,
  nombreSqlserver,
  relacionarTablas,
  revisarSqlserver,
  seTocan,
  sinCascadasQueChocan,
} from '../src/index.ts';
import { casosInvalidos, casosValidos, type Datos, taller } from './casos-comunes.ts';
import { plantillasDe } from './plantillas-prueba.ts';
import { servidorSqlserver } from './servidor-sqlserver.ts';

const { conTablas, cambiar, conCampo, conIndice, conCheck, haciaUnico } = taller('sqlserver');
const texto: Partial<Campo> = { tipo: 'nvarchar', parametros: '255' };
const actualizar = { lista: false, actualizar: true };
const donde = (condicion: string) => ({ metodo: 'btree' as const, donde: condicion });

const DATOS: Datos = {
  texto,
  entero: { tipo: 'int' },
  decimal: { tipo: 'decimal', parametros: '12,2' },
  lista: 'enum',
  largo: 128,
  condicion: "LEN(x) > 3 AND x NOT LIKE '%)%' AND SUBSTRING(x, 1, 1) <> N'z'",
  defectos: [
    [{ tipo: 'bigint' }, '-9223372036854775808'],
    [{ tipo: 'tinyint' }, '255'],
    [{ tipo: 'float' }, '1.5e3'],
    [{ tipo: 'real' }, '-3.4e38'],
    [{ tipo: 'decimal', parametros: '5,2' }, '-999.99'],
    [{ tipo: 'money' }, '922337203685476.99'],
    [{ tipo: 'bit' }, 'true'],
    [texto, "l'eña \\ 1"],
    [texto, 'uno \\\ndos $(tres) \\'],
    [texto, "'null'"],
    [texto, "''"],
    [{ tipo: 'nvarchar', parametros: '2' }, '😀'],
    [texto, '(LOWER(CONVERT(varchar(36), NEWID())))'],
    [{ tipo: 'char', parametros: '6' }, 'activo'],
    [{ tipo: 'enum', valores: ['a', "b'c"] }, "b'c"],
    [{ tipo: 'date' }, '2024-02-29'],
    [{ tipo: 'date' }, 'CURRENT_DATE'],
    [{ tipo: 'time', parametros: '0' }, '08:30'],
    [{ tipo: 'time' }, 'GETDATE()'],
    [{ tipo: 'datetime2', parametros: '3' }, '2026-01-31 08:30'],
    [{ tipo: 'datetime2' }, 'now()'],
    [{ tipo: 'datetime' }, '2026-01-31 08:30:00.123456'],
    [{ tipo: 'datetime' }, '1753-01-01'],
    [{ tipo: 'datetimeoffset' }, 'CURRENT_TIMESTAMP'],
    [{ tipo: 'uniqueidentifier' }, 'NEWID()'],
    [{ tipo: 'uniqueidentifier' }, '(NEWSEQUENTIALID())'],
    [{ tipo: 'uniqueidentifier' }, '9f1c0a52-6e0c-4d55-9f43-2c2f3f7f8a10'],
    [{ tipo: 'json' }, '{"a": "b\'c"}'],
    [{ tipo: 'varbinary', parametros: '2' }, '0x1f2e'],
    [{ tipo: 'xml' }, "(N'<a/>')"],
    [{ tipo: 'int' }, 'NULL'],
  ],
};

/** Tres tablas en las que borrar en `a` llega a `c` por dos caminos. */
const dosCaminos = () => {
  let c = conTablas('a', 'b', 'c');
  for (const [uno, otra] of [
    ['t0', 't1'],
    ['t0', 't2'],
    ['t1', 't2'],
  ] as const) {
    c = relacionarTablas(c, 'uno-muchos', uno, otra);
    c = cambiarAcciones(c, c.relaciones.at(-1)?.id ?? '', { alBorrar: 'CASCADE' });
  }
  return c;
};
const enCirculo = () => {
  let c = relacionarTablas(conTablas('a'), 'uno-muchos', 't0', 't0');
  c = cambiarAcciones(c, c.relaciones[0]?.id ?? '', { alBorrar: 'SET NULL' });
  return c;
};

const VALIDOS: Record<string, ContenidoDiagrama> = {
  ...casosValidos('sqlserver', DATOS),
  'lista y JSON con comillas en su nombre': conCampo(
    { nombre: 'b"c]d', tipo: 'json' },
    conCampo({ nombre: 'd]e"f', tipo: 'enum', valores: ['a', "b'c"] }),
  ),
  'índice con filtro': conIndice(conCampo({ tipo: 'bit' }), ['x'], {
    unico: true,
    postgres: donde("x = 1 AND (id > 5 AND id IN (6, 7)) AND id <> CAST('8' AS int)"),
  }),
  'índice único de varios campos con y sin valor': conIndice(
    conCampo({ nombre: 'y', tipo: 'int' }, conCampo({ tipo: 'int' })),
    ['id', 'x', 'y'],
    { unico: true },
  ),
  'único opcional al que apunta otra tabla': haciaUnico({ tipo: 'int' }),
  'fecha que se actualiza sola': ['datetime2', 'datetimeoffset', 'date', 'datetime'].reduce(
    (c, tipo) => conCampo({ nombre: `f ${tipo}`, tipo, postgres: actualizar }, c),
    conTablas('a'),
  ),
  'el mismo índice en dos tablas': conIndice(
    conIndice(conTablas('a', 'b'), ['id'], { nombre: 'a' }),
    ['id'],
    { nombre: 'a' },
    't1',
  ),
  'dos caminos, ya sin chocar': sinCascadasQueChocan(dosCaminos()),
  'borrar por un camino y cambiar por otro': (() => {
    let c = relacionarTablas(conTablas('a', 'b'), 'uno-muchos', 't0', 't1');
    c = cambiarAcciones(c, c.relaciones[0]?.id ?? '', { alBorrar: 'CASCADE' });
    c = relacionarTablas(c, 'uno-muchos', 't0', 't1');
    return cambiarAcciones(c, c.relaciones[1]?.id ?? '', { alActualizar: 'CASCADE' });
  })(),
};

const INVALIDOS: Record<string, ContenidoDiagrama> = {
  ...casosInvalidos('sqlserver', DATOS),
  'nombre muy largo': conTablas('x'.repeat(129)),
  'texto sin límite único': conCampo({ tipo: 'nvarchar', unico: true }),
  'clave de largo fijo que no cabe': conCampo({ tipo: 'nchar', parametros: '900', unico: true }),
  'índice que compara dos valores': conIndice(conCampo({ tipo: 'int' }), ['x'], {
    postgres: donde('1 = 1'),
  }),
  'índice que filtra por una forma': conIndice(
    conCampo({ nombre: 'y z', tipo: 'geography' }, conCampo({ tipo: 'int' })),
    ['x'],
    { postgres: donde('[y z] IS NOT NULL') },
  ),
  'restricción que empieza con #': conCheck(conTablas('a'), 'id > 0', '#r'),
  'variable en una condición': conCheck(conTablas('a'), 'id > @x'),
  'fecha que se actualiza en una tabla llamada inserted': conCampo(
    { tipo: 'datetime2', postgres: { lista: false, actualizar: true } },
    conTablas('inserted'),
  ),
  'xml en un índice': conIndice(conCampo({ tipo: 'xml' }), ['x']),
  'dos caminos en cascada': dosCaminos(),
  'cascada hacia la misma tabla': enCirculo(),
  'restricción que se llama como una tabla': conCheck(conTablas('a', 'b'), 'id > 0', 'B'),
  'dos restricciones con el mismo nombre': conCheck(
    conCheck(conTablas('a', 'b'), 'id > 0', 'r'),
    'id > 0',
    'R',
    't1',
  ),
  'índice que compara dos campos': conIndice(conCampo({ tipo: 'int' }), ['x'], {
    postgres: donde('x > id'),
  }),
  'índice con OR': conIndice(conCampo({ tipo: 'int' }), ['x'], {
    postgres: donde('x > 1 OR x < 0'),
  }),
  'índice con una función': conIndice(conCampo({ tipo: 'datetime2' }), ['x'], {
    postgres: donde('x > GETDATE()'),
  }),
  'índice con NULL': conIndice(conCampo({ tipo: 'int' }), ['x'], { postgres: donde('x = NULL') }),
  'fila que no cabe': conCampo(
    { nombre: 'y', tipo: 'char', parametros: '5000' },
    conCampo({ tipo: 'char', parametros: '5000' }),
  ),
  'se actualiza sola sin clave': cambiar(
    conCampo({ tipo: 'datetime2', postgres: actualizar }),
    't0',
    'id',
    { pk: false },
  ),
  'decimal con demasiadas cifras': conCampo({ tipo: 'decimal', parametros: '39,2' }),
};

/** Lo que solo falla al guardar una fila. */
const DEFECTOS_MALOS: [Partial<Campo>, string][] = [
  [{ tipo: 'tinyint' }, '256'],
  [{ tipo: 'decimal', parametros: '4,2' }, '1000'],
  [{ tipo: 'decimal' }, '1'.repeat(19)],
  [{ tipo: 'money' }, '1'.repeat(16)],
  [{ tipo: 'real' }, '1e39'],
  [{ tipo: 'nvarchar', parametros: '1' }, '😀'],
  [{ tipo: 'varbinary', parametros: '1' }, '0x1f2e'],
  [{ tipo: 'datetime' }, '1752-12-31'],
  [{ tipo: 'bit' }, 'tal vez'],
  [{ tipo: 'uniqueidentifier' }, 'abc'],
];

const errores = (c: ContenidoDiagrama) => revisarSqlserver(c).filter((p) => p.nivel === 'error');
const plantillas = plantillasDe('sqlserver');

test('los únicos opcionales dejan repetir las filas sin valor', () => {
  let c = conCampo({ ...texto, unico: true }, conTablas('a', 'order'));
  c = relacionarTablas(c, 'uno-muchos', 't0', 't1');
  c = cambiar(c, 't0', 'x', { comentario: "l'eña" });
  expect(
    generarSqlserver(cambiarBase(c, { crear: true, nombre: 'mi base' })),
  ).toBe(`CREATE DATABASE [mi base];
GO

USE [mi base];
GO

SET QUOTED_IDENTIFIER ON;
GO

SET XACT_ABORT ON;
BEGIN TRANSACTION;

CREATE TABLE a (
  id bigint IDENTITY(1, 1) NOT NULL PRIMARY KEY,
  x nvarchar(255) NULL
);

CREATE TABLE [order] (
  id bigint IDENTITY(1, 1) NOT NULL PRIMARY KEY,
  a_id bigint NOT NULL
);

CREATE UNIQUE INDEX uq_a_x ON a (x) WHERE x IS NOT NULL;
CREATE INDEX ix_order_a_id ON [order] (a_id);

ALTER TABLE [order]
  ADD CONSTRAINT fk_order_a FOREIGN KEY (a_id) REFERENCES a (id)
  ON DELETE NO ACTION ON UPDATE NO ACTION;

EXEC sp_addextendedproperty N'MS_Description', N'l''eña',
  N'SCHEMA', N'dbo', N'TABLE', N'a', N'COLUMN', N'x';

COMMIT;
GO
`);
});

test.each([...Object.entries(VALIDOS), ...plantillas])('sin errores: %s', (_, c) => {
  expect(errores(c)).toEqual([]);
  expect(contenidoDiagrama.safeParse(c).success).toBe(true);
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

test('avisa de una clave que puede pasar del máximo y de un único que no se puede repetir vacío', () => {
  const nivel = (c: ContenidoDiagrama) => revisarSqlserver(c).map((p) => p.nivel);
  expect(nivel(conCampo({ tipo: 'nvarchar', parametros: '851', unico: true }))).toEqual(['aviso']);
  expect(nivel(conCampo({ tipo: 'nvarchar', parametros: '850', unico: true }))).toEqual([]);
  expect(nivel(haciaUnico({ tipo: 'int' }))).toEqual(['aviso']);
});

test('un nombre no puede cortar el script y ejecutar otra cosa', () => {
  const c = conCampo({ nombre: 'x\nGO\nDROP TABLE b;\nGO\n', tipo: 'int' });
  expect(generarSqlserver(c)).not.toMatch(/^DROP/m);
  expect(errores(c).length).toBeGreaterThan(0);
  expect(errores(conCampo({ nombre: '$(x)', tipo: 'int' }))).toHaveLength(1);
  // En una condición, `$(x)` se escribe sin que sqlcmd lo tome por una variable.
  const script = generarSqlserver(conCheck(conCampo({ tipo: 'varchar' }), "x <> '$(x)'"));
  expect(script).toContain("x <> '$\\\n(x)'");
  const { contenido } = importarSql('sqlserver', script, diagramaVacio('sqlserver'));
  expect(contenido.tablas[0]?.restricciones[0]?.expresion).toBe("x <> '$(x)'");
});

test('una tabla temporal no es parte del diseño', () => {
  const [p] = errores(conTablas('#a'));
  expect(p?.arreglo?.aplicar(conTablas('#a')).tablas[0]?.nombre).toBe('a');
});

test('muchas tablas relacionadas se revisan rápido', () => {
  let c = conTablas(...Array.from({ length: 1000 }, (_, i) => `tabla_${i}`));
  const [molde] = relacionarTablas(c, 'uno-muchos', 't0', 't1').relaciones;
  if (!molde) throw new Error();
  c = {
    ...c,
    relaciones: Array.from({ length: 5000 }, (_, i) => ({
      ...molde,
      id: `r${i}`,
      origen: `t${(i * 7 + 1) % 1000}`,
      destino: `t${(i * 13) % 1000}`,
      alBorrar: 'CASCADE',
      alActualizar: 'CASCADE',
    })),
  };
  const inicio = performance.now();
  const chocan = cascadasQueChocan(c).length;
  expect(chocan).toBeGreaterThan(1000);
  expect(cascadasQueChocan(sinCascadasQueChocan(c))).toEqual([]);
  expect(performance.now() - inicio).toBeLessThan(2000);
});

test.each([...Object.entries(VALIDOS), ...plantillas])(
  'un script de Esquemia se importa y vuelve a salir igual: %s',
  (_, c) => {
    const script = generarSqlserver(c);
    const { contenido, avisos } = importarSql('sqlserver', script, diagramaVacio('sqlserver'));
    expect(generarSqlserver(contenido)).toBe(script.replace(' DEFAULT NULL', ''));
    expect(avisos).toEqual([]);
  },
);

test('lee lo que escribe SQL Server Management Studio', () => {
  const { contenido, avisos } = importarSql(
    'sqlserver',
    `USE [master]
GO
CREATE DATABASE [Ventas]
 CONTAINMENT = NONE
 ON  PRIMARY ( NAME = N'Ventas', FILENAME = N'C:\\datos\\Ventas.mdf' )
 COLLATE Modern_Spanish_CI_AS
GO
ALTER DATABASE [Ventas] SET RECOVERY FULL
GO
USE [Ventas]
GO
/****** Object:  Schema [rh] ******/
CREATE SCHEMA [rh]
GO
CREATE TYPE [dbo].[Correo] FROM [nvarchar](120) NULL
GO
SET ANSI_NULLS ON
GO
CREATE TABLE [rh].[Empleado](
	[Id] [int] IDENTITY(100,1) NOT NULL,
	[Correo] [dbo].[Correo] NOT NULL,
	[Estado] [nvarchar](6) COLLATE Modern_Spanish_CI_AS NOT NULL,
	[Datos] [nvarchar](max) NULL,
	[Nota] [ntext] NULL,
	[Letra] [char] NULL,
	[Sueldo]  AS ([Base]+[Extra]) PERSISTED,
	[Base] [smallmoney] NOT NULL,
	[Extra] [numeric](10, 2) NULL,
	[Alta] [datetime] NOT NULL,
	[Baja] [smalldatetime] NULL,
	[Guid] [uniqueidentifier] ROWGUIDCOL  NOT NULL,
	[JefeId] [int] NULL,
 CONSTRAINT [PK_Empleado] PRIMARY KEY CLUSTERED 
(
	[Id] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF) ON [PRIMARY],
 CONSTRAINT [UQ_Correo] UNIQUE NONCLUSTERED ([Correo] ASC),
 CONSTRAINT [UQ_Guid] UNIQUE NONCLUSTERED ([Guid] ASC, [Extra])
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
SET ANSI_PADDING ON
GO
CREATE NONCLUSTERED INDEX [IX_Alta] ON [rh].[Empleado] ([Alta] DESC) INCLUDE([Nota]) WHERE ([Baja] IS NULL) WITH (ONLINE = OFF) ON [PRIMARY]
GO
CREATE UNIQUE NONCLUSTERED INDEX [IX_Jefe] ON [rh].[Empleado] ([JefeId] ASC) WHERE ([JefeId] IS NOT NULL)
GO
ALTER TABLE [rh].[Empleado] ADD  CONSTRAINT [DF_Alta]  DEFAULT (getdate()) FOR [Alta]
GO
ALTER TABLE [rh].[Empleado] ADD  DEFAULT ((0.5)) FOR [Extra]
GO
ALTER TABLE [rh].[Empleado] ADD  DEFAULT (newid()) FOR [Guid]
GO
ALTER TABLE [rh].[Empleado]  WITH CHECK ADD  CONSTRAINT [FK_Jefe] FOREIGN KEY([JefeId])
REFERENCES [rh].[Empleado] ([Id])
GO
ALTER TABLE [rh].[Empleado] CHECK CONSTRAINT [FK_Jefe]
GO
ALTER TABLE [rh].[Empleado]  WITH NOCHECK ADD CHECK  (([Estado]='activo' OR [Estado]='baja'))
GO
ALTER TABLE [rh].[Empleado]  WITH CHECK ADD  CONSTRAINT [CK__Empleado__Datos__3B75D760] CHECK  ((isjson([Datos])=(1)))
GO
ALTER TABLE [rh].[Empleado]  WITH CHECK ADD CHECK  (([Base]>(0)))
GO
CREATE TABLE #paso (id int)
INSERT INTO #paso VALUES (1)
CREATE TABLE dbo.Otra (
  id bigint not null primary key nonclustered,
  codigo varchar null constraint uq_codigo unique,
  largo float(20), nombre sysname, lugar hierarchyid, medida variant)
ALTER TABLE dbo.Otra ADD uno int, dos nvarchar(10) not null constraint df_dos default N'x', constraint ck_uno check (uno > 0)
ALTER TABLE dbo.Otra ALTER COLUMN dos nvarchar(20) null
IF OBJECT_ID('dbo.v') IS NOT NULL DROP VIEW dbo.v
GO
CREATE OR ALTER VIEW dbo.v AS SELECT 1 AS uno
GO
CREATE PROC dbo.p AS BEGIN CREATE TABLE no (id int); SELECT 1; END
GO
CREATE TRIGGER dbo.tr ON dbo.Otra AFTER UPDATE AS BEGIN UPDATE dbo.Otra SET uno = 1; END
GO
EXEC sys.sp_addextendedproperty @name=N'MS_Description', @value=N'Quién trabaja aquí' , @level0type=N'SCHEMA',@level0name=N'rh', @level1type=N'TABLE',@level1name=N'Empleado'
GO
EXEC sys.sp_addextendedproperty @name=N'MS_Description', @value=N'Cuándo entró', @level0type=N'SCHEMA',@level0name=N'rh', @level1type=N'TABLE',@level1name=N'Empleado', @level2type=N'COLUMN',@level2name=N'Alta'
GO`,
    diagramaVacio('sqlserver'),
  );
  expect(contenido.base).toMatchObject({ crear: true, nombre: 'Ventas' });
  const [empleado, otra] = contenido.tablas;
  const tipos = (t = empleado) =>
    t?.campos.map((c) => `${c.nombre} ${c.tipo}${c.parametros && `(${c.parametros})`}`);
  expect(tipos()).toEqual([
    'Id int',
    'Correo nvarchar(120)',
    'Estado enum',
    'Datos json',
    'Nota nvarchar',
    'Letra char(1)',
    'Sueldo nvarchar(255)',
    'Base money',
    'Extra decimal(10,2)',
    'Alta datetime',
    'Baja datetime2(0)',
    'Guid uniqueidentifier',
    'JefeId int',
  ]);
  expect(empleado?.campos).toMatchObject([
    { pk: true, autoincremento: true },
    { unico: true, nulo: false },
    { valores: ['baja', 'activo'] },
    {},
    {},
    {},
    {},
    {},
    { porDefecto: '0.5' },
    { porDefecto: 'getdate()', comentario: 'Cuándo entró' },
    {},
    { porDefecto: 'newid()' },
    { unico: true },
  ]);
  expect(empleado?.comentario).toBe('Quién trabaja aquí');
  expect(empleado?.restricciones).toMatchObject([{ nombre: '', expresion: '[Base]>(0)' }]);
  expect(empleado?.indices).toMatchObject([
    { nombre: 'UQ_Guid', unico: true },
    { nombre: 'IX_Alta', unico: false, postgres: { donde: '[Baja] IS NULL' } },
  ]);
  expect(tipos(otra)).toEqual([
    'id bigint',
    'codigo varchar(1)',
    'largo real',
    'nombre nvarchar(128)',
    'lugar varbinary(892)',
    'medida nvarchar',
    'uno int',
    'dos nvarchar(20)',
  ]);
  expect(otra?.campos.at(-1)).toMatchObject({ nulo: true, porDefecto: 'x' });
  expect(otra?.restricciones).toMatchObject([{ nombre: 'ck_uno', expresion: 'uno > 0' }]);
  expect(contenido.relaciones).toMatchObject([
    { alBorrar: 'NO ACTION', alActualizar: 'NO ACTION' },
  ]);
  expect(errores(contenido)).toEqual([]);
  expect(avisos.map((a) => a.mensaje)).toEqual([
    'Empleado.Sueldo: es un campo calculado, y queda como uno normal.',
    'Empleado.Base: el tipo smallmoney no está en Esquemia, y queda como money.',
    'Empleado.Baja: el tipo smalldatetime no está en Esquemia, y queda como datetime2(0).',
    '#paso es una tabla temporal, y no se importa.',
    'Otra.lugar: el tipo hierarchyid no está en Esquemia, y queda como varbinary(892).',
    'Otra.medida: el tipo variant no está en Esquemia, y queda como nvarchar(max).',
    'Empleado: su numeración empieza en 1, y no en IDENTITY(100,1).',
    'Empleado: sus campos quedan sin COLLATE Modern_Spanish_CI_AS.',
    'Empleado: sus índices con DESC quedan en el orden normal.',
    'Empleado: sus índices no llevan los campos de INCLUDE.',
    'Empleado, Otra: sus campos únicos pasan a aceptar varias filas sin valor.',
    'Las tablas de todos los esquemas quedan juntas: rh.',
    'El diagrama solo guarda tablas. No se importa: 1 vista, 1 procedimiento, 1 disparador.',
  ]);
});

test('una tabla temporal con historial se importa sin él', () => {
  const { contenido, avisos } = importarSql(
    'sqlserver',
    `CREATE TABLE a (id int PRIMARY KEY,
      desde datetime2 GENERATED ALWAYS AS ROW START HIDDEN NOT NULL, hasta datetime2 GENERATED ALWAYS AS ROW END NOT NULL,
      PERIOD FOR SYSTEM_TIME (desde, hasta), INDEX ix_desde NONCLUSTERED (desde), INDEX uq UNIQUE (hasta))
    WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE = dbo.a_historia))`,
    diagramaVacio('sqlserver'),
  );
  expect(contenido.tablas[0]?.campos.map((c) => c.nombre)).toEqual(['id', 'desde', 'hasta']);
  expect(contenido.tablas[0]?.campos[2]?.unico).toBe(true);
  expect(contenido.tablas[0]?.indices).toMatchObject([{ nombre: 'ix_desde' }]);
  expect(avisos.map((a) => a.mensaje)).toEqual(['a: no se importa que guarde su historial.']);
});

test('un diagrama nuevo empieza con los tipos de SQL Server', () => {
  const c = agregarCampo(crearTabla(diagramaVacio('sqlserver'), 0, 0, 't0'), 't0');
  expect(c.tablas[0]?.campos).toMatchObject([
    { tipo: 'bigint', autoincremento: true, sinSigno: false },
    { tipo: 'nvarchar', parametros: '255' },
  ]);
});

test.each(plantillas)('la plantilla %s no tiene problemas ni tablas encimadas', (_, c) => {
  expect(revisarSqlserver(c)).toEqual([]);
  for (const a of c.tablas) {
    expect(c.tablas.filter((b) => a !== b && seTocan(cajaTabla(a), cajaTabla(b)))).toEqual([]);
  }
});

const direcciones = (process.env.SQLSERVER_URLS ?? '').split(',').filter(Boolean);

describe.skipIf(!direcciones.length).each(direcciones)('en %s', (direccion) => {
  const ejecutar = servidorSqlserver(direccion);
  const contar = 'SELECT COUNT(*) AS n FROM sys.tables';

  test.each([...Object.entries(VALIDOS), ...plantillas])(
    'crea: %s',
    async (_, c) => {
      expect(await ejecutar(generarSqlserver(c), contar)).toEqual([{ n: c.tablas.length }]);
    },
    30_000,
  );

  test.each(Object.entries(INVALIDOS))(
    'rechaza: %s',
    async (caso, c) => {
      // Esto solo falla al guardar una fila.
      const fila =
        caso === 'defecto de texto en un número' ? 'INSERT INTO a DEFAULT VALUES' : contar;
      await expect(ejecutar(generarSqlserver(c), fila)).rejects.toThrow();
    },
    30_000,
  );

  test('rechaza los valores por defecto que no caben', async () => {
    for (const [datos, porDefecto] of DEFECTOS_MALOS) {
      const script = generarSqlserver(conCampo({ ...datos, porDefecto }));
      await expect(ejecutar(script, 'INSERT INTO a DEFAULT VALUES'), porDefecto).rejects.toThrow();
    }
  }, 60_000);

  test('los valores por defecto y los comentarios quedan como se escribieron', async () => {
    let c = VALIDOS['valores por defecto'] as ContenidoDiagrama;
    c = cambiarTabla(c, 't0', { comentario: 'uno \\\r\ndos $(tres)\nGO\nfin' });
    const [fila] = await ejecutar(
      generarSqlserver(c),
      `INSERT INTO defectos DEFAULT VALUES;
       SELECT *, CAST(c19 AS nvarchar(40)) AS momento, (SELECT CAST(value AS nvarchar(200)) FROM sys.extended_properties) AS comentario
       FROM defectos`,
    );
    expect(fila).toMatchObject({
      c1: 255,
      c2: 1500,
      c4: -999.99,
      c6: true,
      c7: "l'eña \\ 1",
      c8: 'uno \\\ndos $(tres) \\',
      c9: 'null',
      c10: '',
      c11: '😀',
      c13: 'activo',
      c14: "b'c",
      momento: '2026-01-31 08:30:00.000',
      c27: '{"a": "b\'c"}',
      c28: Buffer.from([0x1f, 0x2e]),
      c30: null,
      comentario: 'uno \\\r\ndos $(tres)\nGO\nfin',
    });
  }, 30_000);

  test('la fecha de modificación se pone sola, y respeta la que se escriba', async () => {
    const c = conCampo(
      { tipo: 'datetime2', postgres: actualizar },
      conCampo({ nombre: 'y', tipo: 'int' }),
    );
    const [fila] = await ejecutar(
      generarSqlserver(c),
      `INSERT INTO a (y) VALUES (1), (2), (3);
       UPDATE a SET y = 5 WHERE id < 3;
       UPDATE a SET x = '2021-01-01' WHERE id = 2;
       SELECT COUNT(x) AS puestas, MIN(YEAR(x)) AS menor FROM a`,
    );
    expect(fila).toEqual({ puestas: 2, menor: 2021 });
  }, 30_000);

  test('un único opcional admite varias filas sin valor, pero no repite las demás', async () => {
    const script = generarSqlserver(conCampo({ tipo: 'int', unico: true }));
    const insertar = (valores: string) => `INSERT INTO a (x) VALUES ${valores}; SELECT 1 AS n`;
    expect(await ejecutar(script, insertar('(NULL), (NULL), (1)'))).toEqual([{ n: 1 }]);
    await expect(ejecutar(script, insertar('(1), (1)'))).rejects.toThrow(/duplicate/);
  }, 30_000);

  test('si algo falla, no queda nada a medias', async () => {
    const script = generarSqlserver(dosCaminos()).replaceAll('GO\n', '');
    const [resultado] = await ejecutar(
      `BEGIN TRY EXEC(N'${script.replaceAll("'", "''")}') END TRY BEGIN CATCH IF @@TRANCOUNT > 0 ROLLBACK END CATCH`,
      contar,
    );
    expect(resultado).toEqual({ n: 0 });
  }, 30_000);

  test('la base se crea con su nombre', async () => {
    const nombre = `esquemia ${crypto.randomUUID()}`;
    const c = cambiarBase(conTablas('a'), { crear: true, nombre });
    const [fila] = await ejecutar(
      generarSqlserver(c),
      `SELECT DB_NAME() AS base, OBJECT_ID('a') AS tabla; USE master; DROP DATABASE [${nombre}]`,
    );
    expect(fila).toEqual({ base: nombre, tabla: expect.any(Number) });
  }, 30_000);

  test('ningún nombre sin corchetes es una palabra reservada', async () => {
    const palabras = [...new Set(PALABRAS.split(/\s+/))];
    const tablas = palabras.map((p) => {
      const n = nombreSqlserver(p);
      return `CREATE TABLE ${n} (${n} int CHECK (${n} > 0)); CREATE INDEX i ON ${n} (${n}) WHERE ${n} > 1; INSERT INTO ${n} (${n}) VALUES (1);`;
    });
    expect(
      await ejecutar(`SET QUOTED_IDENTIFIER ON\nGO\n${tablas.join('\nGO\n')}`, contar),
    ).toEqual([{ n: palabras.length }]);
  }, 60_000);
});

/** Palabras de T-SQL que podrían confundirse con un nombre. */
const PALABRAS = `absolute action ada after all allocate and any are array as asc asensitive assertion
 at atomic avg before between bigint binary bit blob boolean both breadth by call cardinality cascade
 cast catalog char check class clob close collation column commit condition connect connection
 constraint cube current cursor cycle data database date day dec decimal default defaults deferrable
 delete depth deref desc describe deterministic dictionary disk distinct domain double drop dynamic
 each element end equals every exception exec exists exit external fetch file first float for free
 from full function general get global go grant group grouping host hour identity ignore immediate in
 include index inner inout input insert int integer intersect interval into is isolation iterate join
 key label language large last lateral leading less level like limit ln load local localtime locator
 map match max member merge method min minute mod modifies modify module month multiset name names
 national natural nclob new next no nocheck none normalize not null object of off offset old on only
 open operation option or order ordinality out output over overlay owner pad parameter parameters
 partial partition password path percent plan position postfix precision prefix preorder prepare
 preserve primary prior privileges proc procedure public range read reads real recursive ref
 references referencing relative release result return returns revoke right role rollback rollup
 routine row rowcount rows rule save savepoint schema scope scroll search second section select
 sensitive sequence session set sets similar size smallint some space specific sql start state
 statement static status structure sum system table temporary terminate than then time timestamp to
 top trailing tran transaction translate treat trigger trim true type uescape under union unique
 unknown unnest update usage use user using value values variable varying view when whenever where
 window with within without work write xml year zone usuario fecha estado nombre try_cast
 try_convert try_parse pivot unpivot tablesample errlvl raiserror readtext offsets
 credential key encryption cube semantickeyphrasetable abc año ñandú _x nvarchar datetime2 money text image json`;
