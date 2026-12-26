import {
  crearId,
  crearTabla,
  diagramaVacio,
  diferencia,
  type Parche,
  PLANTILLAS,
} from '@esquemia/nucleo';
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
  const cambiar = (parche: Parche) =>
    ana('POST', `${url}/cambios`, { desde: revision, envio: crearId(), parche });
  const conTabla = crearTabla(contenido, 0, 0);
  expect((await cambiar(diferencia(contenido, conTabla))).estado).toBe(200);
  expect((await cambiar({ quitar: ['motor'] })).estado).toBe(422);
  expect((await ana('GET', url)).datos).toMatchObject({ motor: 'postgresql', contenido: conTabla });
});

test('exige nombre y un motor conocido', async () => {
  const ana = await e.registrar('Ana', 'ana@x.com');
  expect((await ana('POST', '/api/proyectos', { nombre: ' ' })).datos.campo).toBe('nombre');
  const { id } = (await ana('POST', '/api/proyectos', { nombre: 'Tienda' })).datos;
  const r = await ana('POST', `/api/proyectos/${id}/diagramas`, { nombre: 'X', motor: 'db2' });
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
    beto('GET', `/api/diagramas/${diagrama.id}/cambios?desde=1`),
    beto('POST', `/api/diagramas/${diagrama.id}/cambios`, { desde: 1, envio: 'x', parche: {} }),
  ];
  for (const r of await Promise.all(intentos)) expect(r.estado).toBe(404);
  expect((await ana('GET', url)).datos).toMatchObject({
    nombre: 'Tienda',
    diagramas: [{ nombre: 'D' }],
  });
});

test('los cambios se aplican sobre lo último guardado', async () => {
  const ana = await e.registrar('Ana', 'ana@x.com');
  const proyecto = (await ana('POST', '/api/proyectos', { nombre: 'Tienda' })).datos;
  const nuevo = { nombre: 'Ventas', motor: 'mysql' };
  const { id } = (await ana('POST', `/api/proyectos/${proyecto.id}/diagramas`, nuevo)).datos;
  const url = `/api/diagramas/${id}`;
  const vacio = diagramaVacio();
  expect((await ana('GET', url)).datos).toEqual({
    id,
    ...nuevo,
    proyecto: { id: proyecto.id, nombre: 'Tienda' },
    rol: 'dueno',
    revision: 1,
    contenido: vacio,
    protegido: false,
    deBase: false,
    miPropuesta: null,
    propuesta: null,
  });

  const enviar = (desde: number, envio: string, parche: unknown) =>
    ana('POST', `${url}/cambios`, { desde, envio, parche });
  const una = crearTabla(vacio, 10, 20, 'una');
  const otra = crearTabla(vacio, 300, 20, 'otra');
  const primero = diferencia(vacio, una);
  expect((await enviar(1, 'a', primero)).datos).toEqual({
    cambios: [{ revision: 2, envio: 'a', parche: primero }],
  });
  // Quien no conocía ese cambio agrega el suyo, y recibe todo.
  const { datos } = await enviar(1, 'b', diferencia(vacio, otra));
  expect(datos.revision).toBe(3);
  expect(datos.contenido.tablas.map((t: { id: string }) => t.id).sort()).toEqual(['otra', 'una']);
  expect((await ana('GET', url)).datos).toMatchObject({ revision: 3, contenido: datos.contenido });
  expect((await ana('GET', `${url}/cambios?desde=3`)).datos).toEqual({ cambios: [] });
  expect((await ana('GET', `${url}/cambios`)).datos.revision).toBe(3);

  expect((await enviar(3, 'c', { tablas: 'x' })).estado).toBe(400);
  const roto = { listas: { tablas: { poner: [{ valor: { id: 'x' }, tras: null }] } } };
  expect((await enviar(3, 'd', roto)).estado).toBeGreaterThanOrEqual(400);
  expect((await ana('GET', url)).datos.revision).toBe(3);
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

test('un diagrama puede empezar desde un archivo, si es de su motor', async () => {
  const ana = await e.registrar('Ana', 'ana@x.com');
  const proyecto = (await ana('POST', '/api/proyectos', { nombre: 'Tienda' })).datos;
  const crear = (motor: string, contenido: object) =>
    ana('POST', `/api/proyectos/${proyecto.id}/diagramas`, { nombre: 'Copia', motor, contenido });
  const contenido = PLANTILLAS.find((p) => p.id === 'tienda')?.crear() ?? diagramaVacio();
  const url = `/api/diagramas/${(await crear('mysql', contenido)).datos.id}`;
  expect((await ana('GET', url)).datos.contenido).toEqual(contenido);
  expect((await ana('GET', `${url}/versiones`)).datos).toHaveLength(1);

  expect((await crear('postgresql', contenido)).estado).toBe(400);
  expect((await crear('mongodb', contenido)).estado).toBe(400);
  expect((await crear('mysql', { ...contenido, tablas: [] })).estado).toBe(400);
  // Un diagrama grande pasa de lo que cabe en las demás peticiones.
  const grande = { ...contenido, notas: Array.from({ length: 400 }, (_, i) => nota(`n${i}`)) };
  expect((await crear('mysql', grande)).estado).toBe(201);
  // A quien no entró ni se le lee, aunque lo que mande esté mal escrito.
  const deFuera = await e.app.inject({
    method: 'POST',
    url: `/api/proyectos/${proyecto.id}/diagramas`,
    headers: { 'content-type': 'application/json' },
    payload: '{',
  });
  expect(deFuera.statusCode).toBe(401);
});

const nota = (id: string) => ({
  id,
  texto: 'x'.repeat(5000),
  x: 0,
  y: 0,
  ancho: 100,
  alto: 100,
  color: 'gris',
});
