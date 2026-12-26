import { expect, test } from 'vitest';
import {
  type ContenidoDiagrama,
  cajasDe,
  contenidoDiagrama,
  describirTabla,
  diagramaVacio,
  ErrorOperacion,
  esquemaOperaciones,
  generarScript,
  type Motor,
  operar,
  resumirCambios,
  revisar,
  seTocan,
} from '../src/index.ts';

const hacer = (motor: Motor, c: ContenidoDiagrama, ...ops: unknown[]) =>
  contenidoDiagrama.parse(operar(motor, c, esquemaOperaciones().parse(ops)));
const falla = (motor: Motor, c: ContenidoDiagrama, ...ops: unknown[]) => {
  expect(() => hacer(motor, c, ...ops)).toThrow(ErrorOperacion);
};

const id = (tipo: string) => ({ nombre: 'id', tipo, pk: true });
const base = (motor: Motor, entero: string, texto: string) =>
  hacer(
    motor,
    diagramaVacio(motor),
    {
      hacer: 'crear_tabla',
      tabla: 'cliente',
      comentario: 'Quien compra',
      campos: [id(entero), { nombre: 'nombre', tipo: texto }],
    },
    {
      hacer: 'crear_tabla',
      tabla: 'pedido',
      campos: [id(entero), { nombre: 'cliente_id', tipo: entero, nulo: false }],
    },
    {
      hacer: 'relacionar',
      tabla: 'pedido',
      campos: ['cliente_id'],
      con: 'cliente',
      conCampos: ['id'],
    },
    { hacer: 'crear_indice', tabla: 'pedido', nombre: 'ix_cliente', campos: ['cliente_id'] },
  );

test.each([
  ['mysql', 'BIGINT', 'VARCHAR(100)'],
  ['mariadb', 'BIGINT', 'varchar(100)'],
  ['postgresql', 'bigint', 'text'],
  ['sqlserver', 'bigint', 'nvarchar(100)'],
  ['oracle', 'NUMBER(19)', 'VARCHAR2(100)'],
  ['sqlite', 'INTEGER', 'TEXT'],
] as const)('hace tablas, relaciones e índices en %s', (motor, entero, texto) => {
  const c = base(motor, entero, texto);
  expect(revisar(motor, c).filter((p) => p.nivel === 'error')).toEqual([]);
  expect(generarScript(motor, c)).toMatch(/FOREIGN KEY|REFERENCES/);
  const [cliente, pedido] = c.tablas.map((t) => describirTabla(c, t));
  expect(cliente).toMatchObject({
    tabla: 'cliente',
    comentario: 'Quien compra',
    laUsan: ['pedido'],
  });
  expect(cliente?.campos?.[0]).toMatchObject({ nombre: 'id', pk: true });
  expect(pedido?.relaciones).toMatchObject([
    { campos: ['cliente_id'], con: 'cliente', conCampos: ['id'] },
  ]);
  // Lo que se describe se puede volver a escribir igual.
  const otra = hacer(motor, diagramaVacio(motor), {
    hacer: 'crear_tabla',
    tabla: 'cliente',
    comentario: 'Quien compra',
    campos: cliente?.campos,
  });
  const [copia] = otra.tablas;
  expect(copia && describirTabla(otra, copia).campos).toEqual(cliente?.campos);
});

test('lee los tipos como se escriben', () => {
  const c = hacer('postgresql', diagramaVacio('postgresql'), {
    hacer: 'crear_tabla',
    tabla: 'cosa',
    campos: [
      id('bigint'),
      { nombre: 'precio', tipo: 'numeric(10, 2)' },
      { nombre: 'etiquetas', tipo: 'text[]' },
      { nombre: 'estado', tipo: "enum('nuevo', 'd''oh')" },
    ],
  });
  const campos = c.tablas[0]?.campos ?? [];
  expect(campos[1]).toMatchObject({ tipo: 'numeric', parametros: '10,2' });
  expect(campos[2]?.postgres?.lista).toBe(true);
  expect(campos[3]).toMatchObject({ tipo: 'enum', valores: ['nuevo', "d'oh"] });
  const cambiado = hacer('postgresql', c, {
    hacer: 'cambiar_campo',
    tabla: 'cosa',
    campo: 'etiquetas',
    cambios: { comentario: 'Separadas' },
  });
  expect(cambiado.tablas[0]?.campos[2]?.postgres?.lista).toBe(true);
  falla('postgresql', c, {
    hacer: 'agregar_campo',
    tabla: 'cosa',
    campo: { nombre: 'x', tipo: 'inventado' },
  });
});

test('cambia y quita por el nombre', () => {
  const antes = base('mysql', 'BIGINT', 'VARCHAR(100)');
  const c = hacer(
    'mysql',
    antes,
    { hacer: 'cambiar_tabla', tabla: 'CLIENTE', nombre: 'persona' },
    {
      hacer: 'cambiar_campo',
      tabla: 'persona',
      campo: 'nombre',
      cambios: { nombre: 'alias', nulo: true },
    },
    { hacer: 'quitar_relacion', tabla: 'pedido', campos: ['cliente_id'] },
    { hacer: 'quitar_indice', tabla: 'pedido', nombre: 'ix_cliente' },
    { hacer: 'quitar_campo', tabla: 'pedido', campo: 'cliente_id' },
    {
      hacer: 'poner_objeto',
      clase: 'vista',
      nombre: 'v_persona',
      codigo: 'CREATE VIEW v_persona AS SELECT id FROM persona',
    },
  );
  expect(c.tablas.map((t) => t.nombre)).toEqual(['persona', 'pedido']);
  expect(c.tablas[0]?.id).toBe(antes.tablas[0]?.id);
  expect(c.tablas[0]?.campos[1]).toMatchObject({ nombre: 'alias', nulo: true, parametros: '100' });
  expect(c.relaciones).toEqual([]);
  expect(c.objetos).toHaveLength(1);
  expect(resumirCambios('mysql', antes, c).map((x) => x.nombre)).toContain('v_persona');
  const vacio = hacer(
    'mysql',
    c,
    { hacer: 'quitar_objeto', nombre: 'v_persona' },
    { hacer: 'quitar_tabla', tabla: 'pedido' },
  );
  expect(vacio.objetos).toEqual([]);
  expect(vacio.tablas).toHaveLength(1);
});

test('una tabla nueva no cambia el código de las vistas que ya estaban', () => {
  const codigo = 'CREATE VIEW v AS SELECT id FROM tabla';
  const con = hacer('mysql', base('mysql', 'BIGINT', 'VARCHAR(100)'), {
    hacer: 'poner_objeto',
    clase: 'vista',
    nombre: 'v',
    codigo,
  });
  const c = hacer('mysql', con, { hacer: 'crear_tabla', tabla: 'otra', campos: [id('BIGINT')] });
  expect(c.objetos?.[0]?.sql).toBe(codigo);
});

test('no acepta lo que no tiene sentido, y dice en cuál operación', () => {
  const c = base('mysql', 'BIGINT', 'VARCHAR(100)');
  const relacion = { hacer: 'relacionar', tabla: 'pedido', con: 'cliente' };
  falla('mysql', c, { hacer: 'crear_tabla', tabla: 'Cliente', campos: [id('BIGINT')] });
  falla('mysql', c, { hacer: 'cambiar_tabla', tabla: 'pedido', nombre: 'cliente' });
  falla('mysql', c, { ...relacion, campos: ['cliente_id'], conCampos: ['id'] });
  falla('mysql', c, { ...relacion, campos: ['id'], conCampos: ['id', 'nombre'] });
  falla('mysql', c, { ...relacion, con: 'pedido', campos: ['id'], conCampos: ['id'] });
  falla('mysql', c, {
    hacer: 'cambiar_campo',
    tabla: 'pedido',
    campo: 'cliente_id',
    cambios: { nombre: 'ID' },
  });
  falla('mysql', c, {
    hacer: 'poner_objeto',
    clase: 'vista',
    nombre: 'v',
    codigo: 'DROP TABLE cliente',
  });
  falla('sqlite', diagramaVacio('sqlite'), {
    hacer: 'poner_objeto',
    clase: 'procedimiento',
    nombre: 'p',
    codigo: 'CREATE PROCEDURE p() BEGIN END',
  });
  const bien = { hacer: 'cambiar_tabla', tabla: 'pedido', comentario: 'x' };
  expect(() => hacer('mysql', c, bien, { hacer: 'quitar_tabla', tabla: 'nada' })).toThrow(
    /Operación 2.*nada/,
  );
});

test('las tablas nuevas no tapan a ninguna', () => {
  const nuevas = Array.from({ length: 9 }, (_, i) => ({
    hacer: 'crear_tabla',
    tabla: `t${i}`,
    campos: Array.from({ length: i + 1 }, (_, n) => ({ nombre: `c${n}`, tipo: 'INT' })),
  }));
  const c = hacer('mysql', base('mysql', 'BIGINT', 'VARCHAR(100)'), ...nuevas);
  const cajas = cajasDe(c);
  for (const [i, a] of cajas.entries()) {
    expect(cajas.slice(i + 1).some((b) => seTocan(a, b))).toBe(false);
  }
});

test('en MongoDB hay objetos dentro de otros', () => {
  const c = hacer(
    'mongodb',
    diagramaVacio('mongodb'),
    {
      hacer: 'crear_tabla',
      tabla: 'pedidos',
      campos: [
        { nombre: '_id', tipo: 'objectId' },
        { nombre: 'envio', tipo: 'object' },
        { nombre: 'pais', tipo: 'string', dentroDe: 'envio' },
      ],
    },
    { hacer: 'crear_indice', tabla: 'pedidos', nombre: 'pais_1', campos: ['envio.pais'] },
    {
      hacer: 'poner_objeto',
      clase: 'vista',
      nombre: 'por_pais',
      coleccion: 'pedidos',
      codigo: '[{ $group: { _id: "$envio.pais" } }]',
    },
  );
  expect(c.tablas[0]?.campos.map((x) => x.nombre)).toEqual(['_id', 'envio', 'pais']);
  expect(revisar('mongodb', c).filter((p) => p.nivel === 'error')).toEqual([]);
  expect(generarScript('mongodb', c)).toContain('por_pais');
  falla('mongodb', c, {
    hacer: 'agregar_campo',
    tabla: 'pedidos',
    campo: { nombre: 'x', tipo: 'string', dentroDe: 'envio.pais' },
  });
  const sin = hacer('mongodb', c, { hacer: 'quitar_campo', tabla: 'pedidos', campo: 'envio' });
  expect(sin.tablas[0]?.campos).toHaveLength(1);
});
