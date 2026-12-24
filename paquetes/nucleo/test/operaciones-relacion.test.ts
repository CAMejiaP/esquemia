import { expect, test } from 'vitest';
import {
  agregarCampo,
  areaDe,
  buscarTabla,
  type ContenidoDiagrama,
  cajaTabla,
  cambiarCampoDestino,
  cambiarCampoFk,
  cambiarTabla,
  cambiarTipoRelacion,
  conectarCampos,
  crearArea,
  crearColeccion,
  crearTabla,
  diagramaVacio,
  esObligatoria,
  invertirRelacion,
  marcarObligatoria,
  puedeCambiarTipo,
  puedeInvertirse,
  relacionar,
  revisar,
  seTocan,
  sitioEnArea,
  tablasPuente,
  tipoRelacion,
} from '../src/index.ts';

const dos = (crear: typeof crearTabla) =>
  ['cliente', 'pedido'].reduce(
    (c, nombre, i) => cambiarTabla(crear(c, i * 400, 0, nombre), nombre, { nombre }),
    diagramaVacio() as ContenidoDiagrama,
  );
const mysql = () => dos(crearTabla);
const mongo = () => dos(crearColeccion);
const campos = (c: ContenidoDiagrama, tabla: string) =>
  buscarTabla(c, tabla)?.campos.map((x) => x.nombre);
const campo = (c: ContenidoDiagrama, tabla: string, nombre: string) => {
  const x = buscarTabla(c, tabla)?.campos.find((y) => y.nombre === nombre);
  if (!x) throw new Error(`Falta ${tabla}.${nombre}`);
  return x;
};
const ultima = (c: ContenidoDiagrama) => {
  const r = c.relaciones.at(-1);
  if (!r) throw new Error('No hay relaciones');
  return r;
};
const sinErrores = (c: ContenidoDiagrama, motor: 'mysql' | 'mongodb' = 'mysql') =>
  expect(revisar(motor, c).filter((p) => p.nivel === 'error')).toEqual([]);

test('cambia entre uno a muchos, uno a uno y muchos a muchos', () => {
  let c = relacionar(mysql(), 'uno-muchos', 'cliente', 'pedido');
  const { id } = ultima(c);
  expect(tipoRelacion(c, ultima(c))).toBe('uno-muchos');
  c = cambiarTipoRelacion(c, id, 'uno-uno');
  expect(tipoRelacion(c, ultima(c))).toBe('uno-uno');
  c = cambiarTipoRelacion(c, id, 'uno-muchos');
  expect(campo(c, 'pedido', 'cliente_id').unico).toBe(false);

  c = cambiarTipoRelacion(c, id, 'muchos-muchos');
  expect(c.tablas.map((t) => t.nombre)).toEqual(['cliente', 'pedido', 'cliente_pedido']);
  expect(campos(c, 'pedido')).toEqual(['id']);
  expect(c.relaciones.map((r) => tipoRelacion(c, r))).toEqual(['muchos-muchos', 'muchos-muchos']);
  expect(tablasPuente(c).size).toBe(1);
  expect(puedeCambiarTipo(c, ultima(c), 'uno-uno')).toBe(false);
  expect(puedeInvertirse(c, ultima(c))).toBe(false);
  expect(invertirRelacion(c, ultima(c).id)).toBe(c);
  sinErrores(c);
});

test('invertir pasa la clave foránea a la otra tabla y conserva lo demás', () => {
  let c = relacionar(mysql(), 'uno-uno', 'cliente', 'pedido');
  const { id } = ultima(c);
  c = invertirRelacion(marcarObligatoria(c, id, false), id);
  expect(ultima(c)).toMatchObject({ id, origen: 'cliente', destino: 'pedido' });
  expect(campos(c, 'pedido')).toEqual(['id']);
  expect(campos(c, 'cliente')).toEqual(['id', 'pedido_id']);
  expect(tipoRelacion(c, ultima(c))).toBe('uno-uno');
  expect(esObligatoria(c, ultima(c))).toBe(false);
  sinErrores(c);
});

test('un campo con nombre propio no se borra al invertir', () => {
  let c = agregarCampo(mysql(), 'pedido', { nombre: 'comprador' });
  c = relacionar(c, 'uno-muchos', 'cliente', 'pedido');
  const r = ultima(c);
  c = cambiarCampoFk(c, r.id, r.pares[0]?.origen ?? '', campo(c, 'pedido', 'comprador').id);
  // El que se había creado solo ya no hace falta, y el elegido toma el tipo de la clave.
  expect(campos(c, 'pedido')).toEqual(['id', 'comprador']);
  expect(campo(c, 'pedido', 'comprador')).toMatchObject({ tipo: 'INT', sinSigno: true });
  expect(campos(invertirRelacion(c, r.id), 'pedido')).toEqual(['id', 'comprador']);
  c = cambiarCampoFk(c, r.id, campo(c, 'pedido', 'comprador').id, null);
  expect(campos(c, 'pedido')).toEqual(['id', 'comprador', 'cliente_id']);
  expect(ultima(c).pares[0]?.origen).toBe(campo(c, 'pedido', 'cliente_id').id);
  sinErrores(c);
});

test('compartir la clave primaria es uno a uno, y también se puede invertir', () => {
  let c = relacionar(mysql(), 'uno-muchos', 'cliente', 'pedido');
  const r = ultima(c);
  c = cambiarCampoFk(c, r.id, r.pares[0]?.origen ?? '', campo(c, 'pedido', 'id').id);
  expect(campos(c, 'pedido')).toEqual(['id']);
  expect(campo(c, 'pedido', 'id').autoincremento).toBe(false);
  expect(tipoRelacion(c, ultima(c))).toBe('uno-uno');
  expect(puedeCambiarTipo(c, ultima(c), 'uno-muchos')).toBe(false);
  c = invertirRelacion(c, r.id);
  expect(ultima(c)).toMatchObject({ origen: 'cliente', destino: 'pedido' });
  sinErrores(c);
});

test('el campo elegido como destino pasa a ser único si no era clave', () => {
  let c = agregarCampo(mysql(), 'cliente', { nombre: 'correo', parametros: '100' });
  c = relacionar(c, 'uno-muchos', 'cliente', 'pedido');
  const r = ultima(c);
  c = cambiarCampoDestino(c, r.id, r.pares[0]?.destino ?? '', campo(c, 'cliente', 'correo').id);
  expect(campo(c, 'cliente', 'correo').unico).toBe(true);
  expect(campo(c, 'pedido', 'cliente_id')).toMatchObject({ tipo: 'VARCHAR', parametros: '100' });
  sinErrores(c);
});

test('conectar dos campos cualquiera los relaciona, una sola vez', () => {
  let c = agregarCampo(mysql(), 'cliente', { nombre: 'correo' });
  c = agregarCampo(c, 'pedido', { nombre: 'correo' });
  const desde = { tabla: 'cliente', campo: campo(c, 'cliente', 'correo').id };
  const hasta = { tabla: 'pedido', campo: campo(c, 'pedido', 'correo').id };
  const con = conectarCampos(c, desde, hasta);
  if (!con) throw new Error('No se conectaron');
  expect(ultima(con)).toMatchObject({ origen: 'pedido', destino: 'cliente' });
  expect(campo(con, 'cliente', 'correo').unico).toBe(true);
  expect(conectarCampos(con, desde, hasta)).toBeNull();
  expect(conectarCampos(con, hasta, desde)).toBeNull();
  sinErrores(con);
});

test('MongoDB: cambiar el tipo cambia entre una referencia y una lista', () => {
  let c = relacionar(mongo(), 'uno-muchos', 'cliente', 'pedido');
  const { id } = ultima(c);
  expect(campos(c, 'pedido')).toEqual(['_id', 'cliente_id']);
  c = cambiarTipoRelacion(c, id, 'muchos-muchos');
  expect(campo(c, 'pedido', 'cliente_ids').mongo).toMatchObject({ lista: true, sinRepetir: true });
  expect(tipoRelacion(c, ultima(c))).toBe('muchos-muchos');
  c = cambiarTipoRelacion(c, id, 'uno-uno');
  expect(campo(c, 'pedido', 'cliente_id')).toMatchObject({ unico: true, mongo: { lista: false } });
  c = invertirRelacion(c, id);
  expect(campos(c, 'pedido')).toEqual(['_id']);
  expect(campos(c, 'cliente')).toEqual(['_id', 'pedido_id']);
  expect(tipoRelacion(c, ultima(c))).toBe('uno-uno');
  sinErrores(c, 'mongodb');
});

test('una tabla está en el área más pequeña que la contiene, y otra cabe a su lado', () => {
  let c = crearArea(
    crearTabla(diagramaVacio(), 60, 60, 't'),
    { x: 0, y: 0, ancho: 900, alto: 600 },
    'g',
  );
  c = crearArea(c, { x: 20, y: 20, ancho: 320, alto: 160 }, 'chica');
  const caja = cajaTabla(c.tablas[0] as (typeof c.tablas)[0]);
  expect(areaDe(c.areas ?? [], caja)?.id).toBe('chica');
  for (const area of c.areas ?? []) {
    const { x, y, alto } = sitioEnArea(area, [caja], 62);
    const nueva = { x, y, ancho: 240, alto: 62 };
    expect(seTocan(nueva, caja)).toBe(false);
    expect(areaDe([{ ...area, alto }], nueva)).toBeDefined();
    expect(y + 62).toBeLessThan(area.y + alto);
  }
});
