import { describe, expect, test } from 'vitest';
import {
  agregarCampo,
  borrarCampo,
  borrarNodos,
  borrarRelacion,
  type ContenidoDiagrama,
  cambiarCampo,
  cambiarTabla,
  comparar,
  contenidoDiagrama,
  crearTabla,
  diagramaVacio,
  diferencias,
  emparejar,
  type FotoBase,
  fotoDe,
  generarScript,
  type Motor,
  sinCambios,
  traer,
  traerTodo,
} from '../src/index.ts';
import { plantillasDe } from './plantillas-prueba.ts';

const MOTORES = ['mysql', 'mariadb', 'postgresql', 'sqlite', 'sqlserver', 'oracle'] as const;

/** Como si la base se hubiera creado con ese diagrama. */
const leer = (
  motor: Motor,
  c: ContenidoDiagrama,
  diagrama: ContenidoDiagrama,
  anterior: FotoBase | null = null,
) => {
  const script = generarScript(motor, { ...c, base: undefined } as ContenidoDiagrama);
  return fotoDe(motor, { script, base: 'b', esquema: '' }, 'prueba', diagrama, anterior);
};
const tablaDe = (c: ContenidoDiagrama, nombre: string) => {
  const t = c.tablas.find((x) => x.nombre === nombre);
  if (!t) throw new Error(nombre);
  return t;
};
const campoDe = (c: ContenidoDiagrama, tabla: string, nombre: string) => {
  const x = tablaDe(c, tabla).campos.find((x) => x.nombre === nombre);
  if (!x) throw new Error(nombre);
  return x;
};
const tienda = () => {
  const [, c] = plantillasDe('mysql').find(([n]) => n === 'Tienda en línea') ?? [];
  if (!c) throw new Error('Tienda en línea');
  return c;
};

test('un diagrama vacío toma la intercalación de la base', () => {
  const base = (intercalacion: 'utf8mb4_es_0900_ai_ci' | 'utf8mb4_bin') => ({
    crear: false,
    nombre: '',
    intercalacion,
  });
  const vacio = diagramaVacio('mysql');
  const script = generarScript('mysql', { ...tienda(), base: base('utf8mb4_es_0900_ai_ci') });
  const foto = fotoDe('mysql', { script, base: 'b', esquema: '' }, 'prueba', vacio);
  const nuevo = traerTodo('mysql', foto, vacio).contenido;
  expect(nuevo.base).toEqual(base('utf8mb4_es_0900_ai_ci'));
  // El que ya tiene tablas conserva la suya.
  const propio = { ...tienda(), base: base('utf8mb4_bin') };
  expect(traerTodo('mysql', foto, propio).contenido.base).toEqual(base('utf8mb4_bin'));
});

describe.each(MOTORES)('traer todo lo de una base de %s', (motor) => {
  const casos = plantillasDe(motor);
  test.each(casos)('a un diagrama vacío: %s', (_, c) => {
    const vacio = diagramaVacio(motor);
    const foto = leer(motor, c, vacio);
    const { contenido, nuevas } = traerTodo(motor, foto, vacio);
    expect(nuevas).toHaveLength(c.tablas.length);
    expect(contenidoDiagrama.safeParse(contenido).error).toBeUndefined();
    expect(sinCambios(comparar(motor, foto, contenido))).toBe(true);
    expect(diferencias(motor, foto, contenido)).toEqual([]);
  });

  test.each(casos)('a otro distinto lo deja igual a la base: %s', (_, c) => {
    // Le falta una tabla, y a las otras les faltan, les sobran y les cambian cosas.
    let otro = borrarNodos(c, [c.tablas.at(-1)?.id ?? '']);
    for (const t of otro.tablas) {
      const [suelto] = t.campos.filter((x) => !x.pk);
      const [, segundo] = t.campos.filter((x) => !x.pk);
      if (suelto) otro = borrarCampo(otro, t.id, suelto.id);
      if (segundo) otro = cambiarCampo(otro, t.id, segundo.id, { nulo: !segundo.nulo });
      otro = agregarCampo(otro, t.id, { nombre: 'de_mas' });
      otro = cambiarTabla(otro, t.id, { comentario: 'otro', indices: [], restricciones: [] });
    }
    otro = crearTabla(otro, 0, 0);
    const [relacion] = otro.relaciones;
    if (relacion) otro = borrarRelacion(otro, relacion.id);
    const foto = leer(motor, c, otro);
    expect(diferencias(motor, foto, otro).length).toBeGreaterThan(3);
    const { contenido } = traerTodo(motor, foto, otro);
    expect(contenidoDiagrama.safeParse(contenido).error).toBeUndefined();
    expect(diferencias(motor, foto, contenido)).toEqual([]);
  });
});

test('trae solo lo elegido, y con lo que le hace falta', () => {
  const c = tienda();
  const pedido = tablaDe(c, 'pedido');
  const sinPedido = borrarNodos(c, [pedido.id]);
  const foto = leer('mysql', c, sinPedido);
  const lista = diferencias('mysql', foto, sinPedido);
  const suya = lista.find((d) => d.clase === 'tabla');
  expect(suya).toMatchObject({ estado: 'base', nombre: 'pedido', sugerida: true });
  const { contenido, nuevas } = traer('mysql', foto, sinPedido, [suya?.id ?? '']);
  expect(nuevas).toHaveLength(1);
  // Llegan las relaciones que salen de ella, y no lo demás.
  const quedan = diferencias('mysql', foto, contenido).map((d) => d.clase);
  expect(quedan).not.toContain('tabla');
  expect(contenido.relaciones.some((r) => r.origen === nuevas[0])).toBe(true);
  // Sin elegir nada no cambia nada.
  expect(traer('mysql', foto, sinPedido, []).contenido).toEqual(sinPedido);
});

test('una relación llega con la tabla a la que apunta', () => {
  const c = tienda();
  const cliente = tablaDe(c, 'cliente');
  const sin = borrarNodos(c, [cliente.id]);
  const foto = leer('mysql', c, sin);
  const relacion = diferencias('mysql', foto, sin).find((d) => d.clase === 'relacion');
  expect(relacion?.nombre).toMatch(/cliente_id → cliente \(id\)/);
  const { contenido } = traer('mysql', foto, sin, [relacion?.id ?? '']);
  expect(contenido.tablas.map((t) => t.nombre)).toContain('cliente');
  expect(diferencias('mysql', foto, contenido).filter((d) => d.id === relacion?.id)).toEqual([]);
});

test('dice qué cambia en cada elemento', () => {
  const c = tienda();
  const producto = tablaDe(c, 'producto');
  const precio = campoDe(c, 'producto', 'precio');
  const foto = leer('mysql', c, c);
  let d = cambiarCampo(c, producto.id, precio.id, { parametros: '14,4', comentario: 'Con IVA' });
  d = cambiarTabla(d, producto.id, { nombre: 'articulo' });
  expect(diferencias('mysql', foto, d)).toMatchObject([
    {
      clase: 'tabla',
      estado: 'distinta',
      nombre: 'articulo',
      cambios: [{ que: 'nombre', base: 'producto', diagrama: 'articulo' }],
    },
    {
      clase: 'campo',
      de: 'articulo',
      nombre: 'precio',
      cambios: [
        { que: 'tipo', base: 'DECIMAL(12, 2)', diagrama: 'DECIMAL(14, 4)' },
        { que: 'comentario', base: '', diagrama: 'Con IVA' },
      ],
    },
  ]);
});

test('después de la primera lectura sabe quién cambió cada cosa', () => {
  const c = tienda();
  const primera = leer('mysql', c, c);
  const nombre = campoDe(c, 'cliente', 'nombre');
  const precio = campoDe(c, 'producto', 'precio');
  const cliente = tablaDe(c, 'cliente').id;
  const producto = tablaDe(c, 'producto').id;
  // En el diagrama cambia el nombre de un campo; en la base, otro campo y uno nuevo.
  let diagrama = cambiarCampo(c, cliente, nombre.id, { nombre: 'nombre_completo' });
  diagrama = cambiarCampo(diagrama, producto, precio.id, { comentario: 'mío' });
  let base = cambiarCampo(c, producto, precio.id, { comentario: 'suyo' });
  base = agregarCampo(base, cliente, { nombre: 'apodo', tipo: 'VARCHAR', parametros: '30' });
  const foto = leer('mysql', base, diagrama, primera);
  const porNombre = Object.fromEntries(
    diferencias('mysql', foto, diagrama, primera).map((d) => [d.nombre, d]),
  );
  expect(porNombre.apodo).toMatchObject({ estado: 'base', sugerida: true, choca: false });
  // Renombrar en el diagrama no se confunde con quitar un campo y poner otro.
  expect(porNombre.nombre_completo).toMatchObject({
    estado: 'distinta',
    sugerida: false,
    choca: false,
  });
  expect(porNombre.precio).toMatchObject({ estado: 'distinta', sugerida: false, choca: true });
  expect(Object.keys(porNombre)).toHaveLength(3);

  // Lo que alguien borró en la base y en el diagrama seguía igual se propone borrar.
  const sinNombre = borrarCampo(c, cliente, nombre.id);
  const otra = leer('mysql', sinNombre, c, primera);
  const [borrado] = diferencias('mysql', otra, c, primera);
  expect(borrado).toMatchObject({ estado: 'diagrama', nombre: 'nombre', sugerida: true });
  const { contenido } = traer('mysql', otra, c, [borrado?.id ?? '']);
  expect(tablaDe(contenido, 'cliente').campos.map((x) => x.nombre)).not.toContain('nombre');
});

test('se puede decir que dos cosas son la misma con otro nombre', () => {
  const c = tienda();
  const nombre = campoDe(c, 'cliente', 'nombre');
  const d = cambiarCampo(c, tablaDe(c, 'cliente').id, nombre.id, { nombre: 'nombre_completo' });
  const foto = leer('mysql', c, d);
  const [uno, otro] = diferencias('mysql', foto, d);
  expect([uno?.estado, otro?.estado].sort()).toEqual(['base', 'diagrama']);
  const enBase = [uno, otro].find((x) => x?.estado === 'base')?.id.split(':')[1] ?? '';
  const junta = emparejar('mysql', foto, d, { enBase, enDiagrama: nombre.id });
  expect(diferencias('mysql', junta, d)).toMatchObject([
    { estado: 'distinta', cambios: [{ que: 'nombre', base: 'nombre' }] },
  ]);
});

test('una tabla con otro nombre se empareja con todo lo que tiene', () => {
  const c = tienda();
  const id = tablaDe(c, 'cliente').id;
  // Alguien la llamó de otra forma en la base, y en el diagrama también, y nadie la leyó antes.
  const d = cambiarTabla(c, id, { nombre: 'persona' });
  const foto = leer('mysql', c, d);
  const enBase = foto.contenido.tablas.find((t) => t.nombre === 'cliente')?.id ?? '';
  expect(enBase).not.toBe(id);
  const junta = emparejar('mysql', foto, d, { enBase, enDiagrama: id });
  expect(diferencias('mysql', junta, d)).toMatchObject([
    { clase: 'tabla', estado: 'distinta', cambios: [{ que: 'nombre' }] },
  ]);
});
