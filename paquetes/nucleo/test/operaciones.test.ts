import { expect, test } from 'vitest';
import {
  agregarCampo,
  agregarFechas,
  borrarCampo,
  borrarNodos,
  borrarRelacion,
  buscarTabla,
  type ContenidoDiagrama,
  cambiarAcciones,
  cambiarAdorno,
  cambiarCampo,
  cambiarTabla,
  contenidoDiagrama,
  crearArea,
  crearNota,
  crearTabla,
  diagramaVacio,
  esObligatoria,
  esUnica,
  marcarObligatoria,
  marcarUnica,
  moverCampo,
  moverNodos,
  type Relacion,
  relacionarCampos,
  relacionarTablas,
  type Tabla,
} from '../src/index.ts';

const conTablas = (...nombres: string[]) =>
  nombres.reduce<ContenidoDiagrama>(
    (c, n, i) => cambiarTabla(crearTabla(c, i * 300, 0, n), n, { nombre: n }),
    diagramaVacio(),
  );
const tabla = (c: ContenidoDiagrama, id: string) => buscarTabla(c, id) as Tabla;
const campo = (c: ContenidoDiagrama, t: string, nombre: string) => {
  const encontrado = tabla(c, t).campos.find((x) => x.nombre === nombre);
  if (!encontrado) throw new Error(`Falta ${t}.${nombre}`);
  return encontrado;
};
const ultima = (c: ContenidoDiagrama) => c.relaciones.at(-1) as Relacion;

test('una tabla nace con id y sin repetir nombre', () => {
  let c = crearTabla(diagramaVacio(), 0, 0);
  c = crearTabla(c, 0, 0);
  expect(c.tablas.map((t) => t.nombre)).toEqual(['tabla', 'tabla_2']);
  expect(c.tablas[0]?.campos).toMatchObject([
    { nombre: 'id', tipo: 'INT', pk: true, sinSigno: true, autoincremento: true, nulo: false },
  ]);
});

test('uno a muchos crea la clave foránea con el tipo de la primaria', () => {
  const c = relacionarTablas(conTablas('rol', 'usuario'), 'uno-muchos', 'rol', 'usuario');
  expect(campo(c, 'usuario', 'rol_id')).toMatchObject({
    tipo: 'INT',
    sinSigno: true,
    nulo: false,
    pk: false,
    autoincremento: false,
  });
  expect(ultima(c)).toMatchObject({ origen: 'usuario', destino: 'rol' });
  expect(esUnica(c, ultima(c))).toBe(false);
  expect(contenidoDiagrama.safeParse(c).success).toBe(true);
});

test('dos relaciones entre las mismas tablas no chocan de nombre', () => {
  let c = relacionarTablas(conTablas('usuario', 'mensaje'), 'uno-muchos', 'usuario', 'mensaje');
  c = relacionarTablas(c, 'uno-muchos', 'usuario', 'mensaje');
  expect(tabla(c, 'mensaje').campos.map((x) => x.nombre)).toEqual([
    'id',
    'usuario_id',
    'usuario_id_2',
  ]);
});

test('uno a uno se puede alternar con uno a muchos', () => {
  let c = relacionarTablas(conTablas('usuario', 'perfil'), 'uno-uno', 'usuario', 'perfil');
  expect(esUnica(c, ultima(c))).toBe(true);
  c = marcarUnica(c, ultima(c).id, false);
  expect(esUnica(c, ultima(c))).toBe(false);
});

test('muchos a muchos crea la tabla intermedia', () => {
  const c = relacionarTablas(conTablas('alumno', 'curso'), 'muchos-muchos', 'alumno', 'curso');
  const intermedia = c.tablas[2] as Tabla;
  expect(intermedia.nombre).toBe('alumno_curso');
  expect(intermedia.campos).toMatchObject([
    { nombre: 'alumno_id', pk: true },
    { nombre: 'curso_id', pk: true },
  ]);
  expect(c.relaciones).toMatchObject([{ alBorrar: 'CASCADE' }, { alBorrar: 'CASCADE' }]);
  expect(c.relaciones.map((r) => esUnica(c, r))).toEqual([false, false]);
});

test('una tabla se relaciona consigo misma', () => {
  let c = relacionarTablas(conTablas('empleado'), 'uno-muchos', 'empleado', 'empleado');
  expect(campo(c, 'empleado', 'empleado_id')).toMatchObject({ pk: false });
  c = relacionarTablas(conTablas('persona'), 'muchos-muchos', 'persona', 'persona');
  expect(c.tablas[1]?.campos.map((x) => x.nombre)).toEqual(['persona_id', 'persona_id_2']);
});

test('relacionar con una tabla de clave compuesta lleva todos sus campos', () => {
  let c = relacionarTablas(conTablas('a', 'b', 'nota'), 'muchos-muchos', 'a', 'b');
  const intermedia = c.tablas[3]?.id as string;
  c = relacionarTablas(c, 'uno-uno', intermedia, 'nota');
  expect(ultima(c).pares).toHaveLength(2);
  expect(tabla(c, 'nota').indices).toMatchObject([{ unico: true }]);
  expect(esUnica(c, ultima(c))).toBe(true);
  c = marcarUnica(c, ultima(c).id, false);
  expect(tabla(c, 'nota').indices).toEqual([]);
});

test('cambiar el tipo de una clave llega a todas las foráneas, también en cadena', () => {
  let c = relacionarTablas(conTablas('a', 'b', 'c'), 'muchos-muchos', 'a', 'b');
  const intermedia = c.tablas[3]?.id as string;
  c = relacionarTablas(c, 'uno-muchos', intermedia, 'c');
  c = cambiarCampo(c, 'a', campo(c, 'a', 'id').id, { tipo: 'BIGINT' });
  expect(campo(c, intermedia, 'a_id').tipo).toBe('BIGINT');
  expect(campo(c, 'c', 'a_b_a_id')).toMatchObject({ tipo: 'BIGINT', sinSigno: true });
  expect(campo(c, 'c', 'a_b_b_id').tipo).toBe('INT');
});

test('el tipo quita los atributos que no admite', () => {
  let c = conTablas('a');
  const { id } = campo(c, 'a', 'id');
  c = cambiarCampo(c, 'a', id, { tipo: 'VARCHAR' });
  expect(campo(c, 'a', 'id')).toMatchObject({
    parametros: '255',
    sinSigno: false,
    autoincremento: false,
    pk: true,
  });
  c = cambiarCampo(c, 'a', id, { nulo: true });
  expect(campo(c, 'a', 'id')).toMatchObject({ nulo: true, pk: false });
});

test('solo un campo por tabla es autoincremental', () => {
  let c = agregarCampo(conTablas('a'), 'a', { nombre: 'n', tipo: 'INT', parametros: '' });
  c = cambiarCampo(c, 'a', campo(c, 'a', 'n').id, { autoincremento: true });
  expect(campo(c, 'a', 'id').autoincremento).toBe(false);
  expect(campo(c, 'a', 'n')).toMatchObject({ autoincremento: true, nulo: false });
});

test('SET NULL vuelve opcional la relación, y hacerla obligatoria lo quita', () => {
  let c = relacionarTablas(conTablas('a', 'b'), 'uno-muchos', 'a', 'b');
  c = cambiarAcciones(c, ultima(c).id, { alBorrar: 'SET NULL' });
  expect(ultima(c).alBorrar).toBe('SET NULL');
  expect(esObligatoria(c, ultima(c))).toBe(false);
  c = marcarObligatoria(c, ultima(c).id, true);
  expect(ultima(c).alBorrar).toBe('RESTRICT');
});

test('relacionar dos campos usa como destino el que es clave', () => {
  let c = agregarCampo(conTablas('a', 'b'), 'b', { nombre: 'a_ref' });
  const a = { tabla: 'a', campo: campo(c, 'a', 'id').id };
  const b = { tabla: 'b', campo: campo(c, 'b', 'a_ref').id };
  // Da igual desde cuál se arrastre.
  c = relacionarCampos(c, a, b) as ContenidoDiagrama;
  expect(ultima(c)).toMatchObject({ origen: 'b', destino: 'a' });
  expect(campo(c, 'b', 'a_ref')).toMatchObject({ tipo: 'INT', parametros: '', sinSigno: true });
  expect(relacionarCampos(c, b, a)).toBeNull();

  c = agregarCampo(c, 'a', { nombre: 'x' });
  const x = { tabla: 'a', campo: campo(c, 'a', 'x').id };
  c = agregarCampo(c, 'b', { nombre: 'y' });
  expect(relacionarCampos(c, x, { tabla: 'b', campo: campo(c, 'b', 'y').id })).toBeNull();
});

test('borrar una tabla o un campo quita sus relaciones', () => {
  const c = relacionarTablas(conTablas('a', 'b'), 'uno-muchos', 'a', 'b');
  expect(borrarNodos(c, ['a']).relaciones).toEqual([]);
  expect(tabla(borrarNodos(c, ['a']), 'b').campos).toHaveLength(2);
  expect(borrarCampo(c, 'b', campo(c, 'b', 'a_id').id).relaciones).toEqual([]);
});

test('al borrar una de dos relaciones, el campo toma el tipo de la que queda', () => {
  let c = relacionarTablas(conTablas('a', 'b', 'c'), 'uno-muchos', 'a', 'b');
  c = cambiarCampo(c, 'c', campo(c, 'c', 'id').id, { tipo: 'BIGINT' });
  const r = c.relaciones[0] as Relacion;
  const origen = r.pares[0]?.origen ?? '';
  const otra = {
    ...r,
    id: 'otra',
    destino: 'c',
    pares: [{ origen, destino: campo(c, 'c', 'id').id }],
  };
  const quedan = borrarRelacion({ ...c, relaciones: [r, otra] }, r.id);
  expect(quedan.tablas[1]?.campos.find((x) => x.id === origen)?.tipo).toBe('BIGINT');
});

test('ordenar campos y agregar fechas', () => {
  let c = agregarFechas(conTablas('a'), 'a');
  const nombres = () => tabla(c, 'a').campos.map((x) => x.nombre);
  expect(nombres()).toEqual(['id', 'fecha_creacion', 'fecha_modificacion']);
  c = moverCampo(c, 'a', campo(c, 'a', 'fecha_creacion').id, 1);
  expect(nombres()).toEqual(['id', 'fecha_modificacion', 'fecha_creacion']);
  c = moverCampo(c, 'a', campo(c, 'a', 'id').id, -1);
  expect(nombres()[0]).toBe('id');
});

test('las operaciones no modifican el diagrama que reciben', () => {
  const c = conTablas('a', 'b');
  const antes = structuredClone(c);
  relacionarTablas(c, 'muchos-muchos', 'a', 'b');
  cambiarCampo(c, 'a', campo(c, 'a', 'id').id, { tipo: 'BIGINT' });
  borrarNodos(c, ['a']);
  expect(c).toEqual(antes);
});

test('rechaza referencias rotas e ids repetidos', () => {
  const c = relacionarTablas(conTablas('a', 'b'), 'uno-muchos', 'a', 'b');
  const sinTabla = { ...c, tablas: c.tablas.slice(1) };
  expect(contenidoDiagrama.safeParse(sinTabla).success).toBe(false);
  const repetida = { ...c, tablas: [...c.tablas, c.tablas[0]] };
  expect(contenidoDiagrama.safeParse(repetida).success).toBe(false);
});

test('áreas y notas se mueven, cambian y borran como las tablas', () => {
  let c = crearNota(conTablas('a'), 0, 0, 'n');
  c = crearArea(c, { x: 0, y: 0, ancho: 100, alto: 100 }, 'z');
  c = cambiarAdorno(cambiarAdorno(c, 'n', { texto: 'hola' }), 'z', { nombre: 'Ventas', ancho: 50 });
  c = moverNodos(c, { a: { x: 1, y: 2 }, n: { x: 3, y: 4 }, z: { x: 5, y: 6 } });
  expect(contenidoDiagrama.safeParse(c).success).toBe(true);
  expect(c).toMatchObject({
    tablas: [{ x: 1, y: 2 }],
    notas: [{ x: 3, y: 4, texto: 'hola' }],
    areas: [{ x: 5, y: 6, nombre: 'Ventas', ancho: 50, alto: 100 }],
  });
  expect(borrarNodos(c, ['a', 'n', 'z'])).toEqual({
    tablas: [],
    relaciones: [],
    areas: [],
    notas: [],
  });
});

test('un cambio en una tabla no copia las demás', () => {
  const c = relacionarTablas(conTablas('a', 'b', 'c'), 'uno-muchos', 'a', 'b');
  const despues = cambiarTabla(c, 'a', { nombre: 'x' });
  expect(despues.tablas.map((t, i) => t === c.tablas[i])).toEqual([false, true, true]);
});
