import { expect, test } from '@playwright/test';
import { opcionesDe } from './ayuda.ts';

const CLAVE = 'una clave larga';

test('una clave de MCP se crea, se usa, se ve y se borra', async ({ page }) => {
  const fallos: string[] = [];
  page.on('pageerror', (e) => fallos.push(e.message));
  // La cuenta administradora: si esta prueba corre sola, la crea.
  await page.goto('/');
  const datos = { correo: 'luis@x.com', contrasena: CLAVE };
  const entrar = await page.request.post('/api/sesion', { data: datos });
  if (!entrar.ok()) await page.request.post('/api/cuenta', { data: { nombre: 'Luis', ...datos } });
  const crear = async (nombre: string): Promise<number> =>
    (await (await page.request.post('/api/proyectos', { data: { nombre } })).json()).id;
  const proyecto = await crear('Conectado');
  await crear('Reservado');
  const diagrama = await page.request.post(`/api/proyectos/${proyecto}/diagramas`, {
    data: { nombre: 'Ventas', motor: 'mysql', plantilla: 'tienda' },
  });
  const { id } = await diagrama.json();

  // Está apagado hasta que quien administra lo enciende.
  await page.goto('/perfil');
  await expect(page.getByRole('heading', { name: 'Sesiones' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Conexiones MCP' })).toHaveCount(0);
  await page.goto('/administracion');
  const permitir = page.getByRole('checkbox', { name: /Permitir conexiones MCP/ });
  await expect(permitir).not.toBeChecked();
  await permitir.click();
  await expect(permitir).toBeChecked();

  // El dueño cierra un proyecto, y ya no se puede elegir.
  await page.goto('/');
  await opcionesDe(page, 'Opciones de Reservado', 'Editar proyecto');
  const dialogo = page.getByRole('dialog');
  await dialogo.getByRole('checkbox', { name: /Permitir conexiones MCP/ }).uncheck();
  await dialogo.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialogo).toHaveCount(0);

  await page.goto('/perfil');
  await page.getByRole('button', { name: 'Crear clave' }).click();
  await dialogo.getByLabel('Nombre').fill('Portátil');
  await dialogo.getByRole('radio', { name: /Leer y proponer/ }).check();
  await expect(dialogo.getByRole('checkbox', { name: /Reservado/ })).toBeDisabled();
  await dialogo.getByRole('button', { name: 'Crear clave' }).click();
  await expect(dialogo.getByRole('alert')).toContainText('Elige al menos un proyecto');
  await dialogo.getByRole('checkbox', { name: 'Conectado' }).check();
  await dialogo.getByRole('button', { name: 'Crear clave' }).click();
  await expect(dialogo).toContainText('no se vuelve a mostrar');
  const [direccion, clave] = await dialogo.locator('.para-copiar code').allTextContents();
  expect(clave).toMatch(/^esq_/);
  await dialogo.getByRole('button', { name: 'Listo' }).click();
  const fila = page.getByRole('listitem').filter({ hasText: 'Portátil' });
  await expect(fila).toContainText('Lee y propone · Conectado');
  await expect(fila).toContainText('Sin usar');

  // Lo que manda cualquier programa que hable MCP.
  const pedir = (name: string, args: object) =>
    page.request.post(direccion ?? '', {
      headers: {
        authorization: `Bearer ${clave}`,
        accept: 'application/json, text/event-stream',
      },
      data: {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: args },
      },
    });
  const campos = [{ nombre: 'id', tipo: 'BIGINT', pk: true }];
  const hecho = await pedir('proponer', {
    diagrama: id,
    titulo: 'Agregar cupones',
    operaciones: [{ hacer: 'crear_tabla', tabla: 'cupon', campos }],
  });
  expect(hecho.status()).toBe(200);

  await page.goto(`/proyectos/${proyecto}?ver=propuestas`);
  await expect(page.getByRole('listitem').filter({ hasText: 'cupones' })).toContainText('por MCP');
  await page.getByRole('link', { name: 'Agregar cupones' }).click();
  await expect(page.getByText('Llegó por MCP, con la clave «Portátil»')).toBeVisible();
  await expect(page.locator('.nodo-titulo', { hasText: 'cupon' })).toBeVisible();

  await page.goto('/perfil');
  await expect(fila).toContainText('Último uso: ahora mismo');
  await page.getByRole('button', { name: 'Borrar la clave Portátil' }).click();
  await dialogo.getByRole('button', { name: 'Borrar clave' }).click();
  await expect(fila).toHaveCount(0);
  expect((await pedir('listar_diagramas', {})).status()).toBe(401);
  expect(fallos).toEqual([]);
});
