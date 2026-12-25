import { crearTabla, diagramaVacio, diferencia } from '@esquemia/nucleo';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { CLAVE, crearEntorno, type Entorno } from './ayuda.ts';

let e: Entorno;
beforeEach(() => {
  e = crearEntorno();
});
afterEach(() => e.cerrar());

/** Ana es dueña de un proyecto con un diagrama; Beto y Caro tienen cuenta. */
async function preparar(entorno = e) {
  const ana = await entorno.registrar('Ana', 'ana@x.com');
  const beto = await entorno.registrar('Beto', 'beto@x.com');
  const caro = await entorno.registrar('Caro', 'caro@x.com');
  const { id } = (await ana('POST', '/api/proyectos', { nombre: 'Tienda' })).datos;
  const url = `/api/proyectos/${id}`;
  const diagrama = (await ana('POST', `${url}/diagramas`, { nombre: 'Ventas', motor: 'mysql' }))
    .datos.id;
  const compartir = async (correo: string, rol: string) =>
    ana('POST', `${url}/miembros`, { correo, rol });
  return { ana, beto, caro, id, url, diagrama: `/api/diagramas/${diagrama}`, compartir };
}

test('cada rol puede hacer lo suyo y nada más', async () => {
  const { ana, beto, caro, id, url, diagrama, compartir } = await preparar();
  const editor = (await compartir('Beto@x.com', 'editor')).datos.id;
  const lector = (await compartir('caro@x.com', 'lector')).datos.id;

  const nuevo = { nombre: 'Otro', motor: 'mysql' };
  const vacio = diagramaVacio();
  const cambio = { desde: 1, envio: 'x', parche: diferencia(vacio, crearTabla(vacio, 1, 2)) };
  const intentos: [
    'GET' | 'PUT' | 'POST' | 'DELETE' | 'PATCH',
    string,
    object | undefined,
    number,
    number,
  ][] = [
    ['GET', url, undefined, 200, 200],
    ['GET', diagrama, undefined, 200, 200],
    ['POST', `${url}/diagramas`, nuevo, 201, 403],
    ['PUT', diagrama, { nombre: 'Pedidos' }, 204, 403],
    ['POST', `${diagrama}/cambios`, cambio, 200, 403],
    ['DELETE', diagrama, undefined, 403, 403],
    ['PUT', url, { nombre: 'Mío' }, 403, 403],
    ['DELETE', url, undefined, 403, 403],
    ['GET', `${url}/miembros`, undefined, 403, 403],
    ['POST', `${url}/miembros`, { correo: 'ana@x.com', rol: 'editor' }, 403, 403],
    ['PATCH', `${url}/miembros/${editor}`, { rol: 'editor' }, 403, 403],
    ['PATCH', `${url}/miembros/${lector}`, { rol: 'editor' }, 403, 403],
  ];
  for (const [metodo, ruta, datos, conEditor, conLector] of intentos) {
    expect((await beto(metodo, ruta, datos)).estado, `editor ${metodo} ${ruta}`).toBe(conEditor);
    expect((await caro(metodo, ruta, datos)).estado, `lector ${metodo} ${ruta}`).toBe(conLector);
  }
  expect((await beto('DELETE', `${url}/miembros/${lector}`)).estado).toBe(403);

  const comun = { id, nombre: 'Tienda', dueno: 'Ana', miembros: 2 };
  expect((await ana('GET', '/api/proyectos')).datos).toMatchObject([{ ...comun, rol: 'dueno' }]);
  expect((await beto('GET', '/api/proyectos')).datos).toMatchObject([{ ...comun, rol: 'editor' }]);
  expect((await caro('GET', '/api/proyectos')).datos).toMatchObject([{ ...comun, rol: 'lector' }]);
  expect((await caro('GET', diagrama)).datos.rol).toBe('lector');
});

test('invitar, cambiar el rol, quitar y salirse', async () => {
  const { ana, beto, caro, url, diagrama, compartir } = await preparar();
  expect(await compartir('nadie@x.com', 'editor')).toMatchObject({
    estado: 404,
    datos: { campo: 'correo' },
  });
  expect((await compartir('ana@x.com', 'editor')).estado).toBe(400);
  expect((await compartir('beto@x.com', 'dueno')).estado).toBe(400);
  const { id: deBeto } = (await compartir('beto@x.com', 'lector')).datos;
  expect((await compartir('beto@x.com', 'editor')).estado).toBe(409);
  expect((await ana('GET', `${url}/miembros`)).datos).toEqual([
    { id: deBeto, nombre: 'Beto', correo: 'beto@x.com', rol: 'lector', aprueba: false },
  ]);

  expect((await ana('PATCH', `${url}/miembros/${deBeto}`, { rol: 'editor' })).estado).toBe(204);
  expect((await beto('PUT', diagrama, { nombre: 'X' })).estado).toBe(204);
  expect((await ana('DELETE', `${url}/miembros/${deBeto}`)).estado).toBe(204);
  expect((await beto('GET', diagrama)).estado).toBe(404);

  const { id: deCaro } = (await compartir('caro@x.com', 'lector')).datos;
  expect((await caro('DELETE', `${url}/miembros/${deCaro}`)).estado).toBe(204);
  expect((await caro('GET', url)).estado).toBe(404);
  expect((await ana('GET', `${url}/miembros`)).datos).toEqual([]);
});

test('no se comparte con un correo sin confirmar, y se avisa a quien recibe acceso', async () => {
  const otro = crearEntorno({ conCorreo: true });
  try {
    const ana = await otro.registrar('Ana', 'ana@x.com');
    await otro.registrar('Beto', 'beto@x.com');
    const { id } = (await ana('POST', '/api/proyectos', { nombre: 'Tienda' })).datos;
    const compartir = () =>
      ana('POST', `/api/proyectos/${id}/miembros`, { correo: 'beto@x.com', rol: 'editor' });
    expect((await compartir()).estado).toBe(404);
    await ana('POST', '/api/cuenta/confirmar', { token: otro.tokenPara('beto@x.com') });
    expect((await compartir()).estado).toBe(201);
    expect(otro.correos.at(-1)).toMatchObject({ para: 'beto@x.com' });
    expect(otro.correos.at(-1)?.texto).toContain(`http://esquemia.test/proyectos/${id}`);
  } finally {
    await otro.cerrar();
  }
});

test('al borrar la cuenta se decide qué pasa con cada proyecto compartido', async () => {
  const { ana, beto, caro, id, url, compartir } = await preparar();
  const { id: deCaro } = (await compartir('caro@x.com', 'lector')).datos;
  const { id: deBeto } = (await compartir('beto@x.com', 'editor')).datos;
  await ana('POST', '/api/proyectos', { nombre: 'Solo mío' });

  const { datos } = await ana('GET', '/api/cuenta/borrar');
  expect(datos).toMatchObject({
    compartidos: [{ id, miembros: [{ id: deBeto }, { id: deCaro }] }],
    ultimaCuenta: false,
    unicaAdministradora: true,
  });
  const borrar = (proyectos?: object[]) =>
    ana('POST', '/api/cuenta/borrar', { contrasena: CLAVE, ...(proyectos && { proyectos }) });
  expect((await borrar()).estado).toBe(409);
  expect((await borrar([{ id, pasarA: 9999 }])).estado).toBe(409);
  // Ana es la única administradora y no puede irse sin nombrar a otra.
  await ana('PATCH', `/api/administracion/cuentas/${deBeto}`, { nivel: 'administra' });
  expect((await borrar()).estado).toBe(409);
  expect((await ana('GET', url)).estado).toBe(200);

  expect((await borrar([{ id, pasarA: deBeto }])).estado).toBe(204);
  expect((await beto('GET', '/api/proyectos')).datos).toMatchObject([
    { id, rol: 'dueno', dueno: 'Beto', miembros: 1 },
  ]);
  expect((await caro('GET', url)).datos.rol).toBe('lector');

  const borrarBeto = { contrasena: CLAVE, proyectos: [{ id, pasarA: null }] };
  await beto('PATCH', `/api/administracion/cuentas/${deCaro}`, { nivel: 'administra' });
  expect((await beto('POST', '/api/cuenta/borrar', borrarBeto)).estado).toBe(204);
  expect((await caro('GET', '/api/proyectos')).datos).toEqual([]);
});
