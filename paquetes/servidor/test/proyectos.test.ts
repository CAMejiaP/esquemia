import { crearTabla, diagramaVacio } from '@esquemia/nucleo';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { crearEntorno, type Entorno } from './ayuda.ts';

let e: Entorno;
beforeEach(() => {
  e = crearEntorno();
});
afterEach(() => e.cerrar());

test('crear, listar, cambiar y borrar proyectos y diagramas', async () => {
  const ana = await e.registrar('Ana', 'ana@x.com');
  const { id } = (await ana('POST', '/api/proyectos', { nombre: ' Tienda ' })).datos;
  const url = `/api/proyectos/${id}`;
  const mysql = await ana('POST', `${url}/diagramas`, { nombre: 'Ventas', motor: 'mysql' });
  expect(mysql.estado).toBe(201);
  await new Promise((listo) => setTimeout(listo, 5));
  await ana('POST', `${url}/diagramas`, { nombre: 'Eventos', motor: 'mongodb' });
  expect((await ana('GET', '/api/proyectos')).datos).toMatchObject([
    {
      nombre: 'Tienda',
      diagramas: [
        { nombre: 'Eventos', motor: 'mongodb' },
        { nombre: 'Ventas', motor: 'mysql' },
      ],
    },
  ]);

  await ana('PUT', url, { nombre: 'Tienda 2', descripcion: 'Nueva' });
  await ana('PUT', `/api/diagramas/${mysql.datos.id}`, { nombre: 'Pedidos', motor: 'mongodb' });
  const { datos } = await ana('GET', url);
  expect(datos).toMatchObject({ nombre: 'Tienda 2', descripcion: 'Nueva' });
  // El motor no cambia aunque se pida.
  expect(datos.diagramas.find((d: { id: number }) => d.id === mysql.datos.id)).toMatchObject({
    nombre: 'Pedidos',
    motor: 'mysql',
  });

  await ana('DELETE', `/api/diagramas/${mysql.datos.id}`);
  expect((await ana('GET', url)).datos.diagramas).toHaveLength(1);
  await ana('DELETE', url);
  expect((await ana('GET', url)).estado).toBe(404);
  expect(await e.base.selectFrom('diagrama').select('id').execute()).toEqual([]);
});

test('cada diagrama muestra su dibujo, si tiene tablas', async () => {
  const ana = await e.registrar('Ana', 'ana@x.com');
  const { id } = (await ana('POST', '/api/proyectos', { nombre: 'Tienda' })).datos;
  const url = `/api/proyectos/${id}`;
  const blog = { nombre: 'Blog', motor: 'mysql', plantilla: 'blog' };
  await ana('POST', `${url}/diagramas`, blog);
  await new Promise((listo) => setTimeout(listo, 5));
  await ana('POST', `${url}/diagramas`, { nombre: 'Otro vacío', motor: 'mysql' });

  const [vacio, diagrama] = (await ana('GET', url)).datos.diagramas;
  expect(vacio).toMatchObject({ nombre: 'Otro vacío', tablas: 0, miniatura: null });
  expect(diagrama.contenido).toBeUndefined();
  expect(diagrama.miniatura.tablas).toHaveLength(diagrama.tablas);
  expect(diagrama.miniatura.lineas.length).toBeGreaterThan(0);
});

test('un diagrama de PostgreSQL recuerda su motor al guardarse', async () => {
  const ana = await e.registrar('Ana', 'ana@x.com');
  const { id } = (await ana('POST', '/api/proyectos', { nombre: 'Tienda' })).datos;
  const nuevo = { nombre: 'Ventas', motor: 'postgresql' };
  const creado = await ana('POST', `/api/proyectos/${id}/diagramas`, nuevo);
  expect(creado.estado).toBe(201);
  const url = `/api/diagramas/${creado.datos.id}`;
  const { revision, contenido } = (await ana('GET', url)).datos;
  expect(contenido).toEqual({ motor: 'postgresql', tablas: [], relaciones: [] });
  expect((await ana('PUT', `${url}/contenido`, { revision, contenido })).estado).toBe(200);
  expect((await ana('GET', url)).datos).toMatchObject({ motor: 'postgresql', contenido });
});

test('exige nombre y un motor conocido', async () => {
  const ana = await e.registrar('Ana', 'ana@x.com');
  expect((await ana('POST', '/api/proyectos', { nombre: ' ' })).datos.campo).toBe('nombre');
  const { id } = (await ana('POST', '/api/proyectos', { nombre: 'Tienda' })).datos;
  const r = await ana('POST', `/api/proyectos/${id}/diagramas`, { nombre: 'X', motor: 'oracle' });
  expect(r).toMatchObject({ estado: 400, datos: { campo: 'motor', error: 'Elige un motor.' } });
});

test('nadie alcanza los proyectos de otra cuenta', async () => {
  const ana = await e.registrar('Ana', 'ana@x.com');
  const beto = await e.registrar('Beto', 'beto@x.com');
  const { id } = (await ana('POST', '/api/proyectos', { nombre: 'Tienda' })).datos;
  const url = `/api/proyectos/${id}`;
  const diagrama = (await ana('POST', `${url}/diagramas`, { nombre: 'D', motor: 'mysql' })).datos;

  expect((await beto('GET', '/api/proyectos')).datos).toEqual([]);
  const intentos = [
    beto('GET', url),
    beto('PUT', url, { nombre: 'Mío' }),
    beto('DELETE', url),
    beto('POST', `${url}/diagramas`, { nombre: 'X', motor: 'mysql' }),
    beto('PUT', `/api/diagramas/${diagrama.id}`, { nombre: 'Mío' }),
    beto('DELETE', `/api/diagramas/${diagrama.id}`),
    beto('GET', `/api/diagramas/${diagrama.id}`),
    beto('PUT', `/api/diagramas/${diagrama.id}/contenido`, {
      revision: 1,
      contenido: diagramaVacio(),
    }),
  ];
  for (const r of await Promise.all(intentos)) expect(r.estado).toBe(404);
  expect((await ana('GET', url)).datos).toMatchObject({
    nombre: 'Tienda',
    diagramas: [{ nombre: 'D' }],
  });
});

test('guardar un diagrama no pisa los cambios de otra pestaña', async () => {
  const ana = await e.registrar('Ana', 'ana@x.com');
  const proyecto = (await ana('POST', '/api/proyectos', { nombre: 'Tienda' })).datos;
  const nuevo = { nombre: 'Ventas', motor: 'mysql' };
  const { id } = (await ana('POST', `/api/proyectos/${proyecto.id}/diagramas`, nuevo)).datos;
  const url = `/api/diagramas/${id}`;
  expect((await ana('GET', url)).datos).toEqual({
    id,
    ...nuevo,
    proyecto: { id: proyecto.id, nombre: 'Tienda' },
    rol: 'dueno',
    revision: 1,
    contenido: diagramaVacio(),
  });

  const contenido = crearTabla(diagramaVacio(), 10, 20);
  const guardar = (revision: number, c: unknown = contenido) =>
    ana('PUT', `${url}/contenido`, { revision, contenido: c });
  expect((await guardar(1)).datos).toEqual({ revision: 2 });
  expect((await guardar(1, diagramaVacio())).estado).toBe(409);
  expect((await guardar(2, { tablas: 'x' })).estado).toBe(400);
  expect((await ana('GET', url)).datos).toMatchObject({ revision: 2, contenido });
});

test('un diagrama puede empezar desde una plantilla', async () => {
  const ana = await e.registrar('Ana', 'ana@x.com');
  const proyecto = (await ana('POST', '/api/proyectos', { nombre: 'Tienda' })).datos;
  const crear = (plantilla: string) =>
    ana('POST', `/api/proyectos/${proyecto.id}/diagramas`, {
      nombre: 'Ventas',
      motor: 'mysql',
      plantilla,
    });
  const { id } = (await crear('tienda')).datos;
  const { contenido } = (await ana('GET', `/api/diagramas/${id}`)).datos;
  expect(contenido.tablas.map((t: { nombre: string }) => t.nombre)).toContain('producto');
  expect((await crear('no-existe')).estado).toBe(400);
});
