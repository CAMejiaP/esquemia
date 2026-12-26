import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { instalar, menu, panelCambios, verCambios } from './ayuda.ts';

test.beforeAll(instalar);

const CLAVE = 'una clave larga';

// Desde una sola dirección no se crean tantas cuentas.
test.use({
  colorScheme: 'dark',
  extraHTTPHeaders: { 'x-forwarded-for': '10.2.0.1' },
  viewport: { width: 1280, height: 605 },
});

async function registrar(page: Page, nombre: string, correo: string) {
  await page.goto('/registro');
  await page.getByLabel('Nombre').fill(nombre);
  await page.getByLabel('Correo').fill(correo);
  await page.getByLabel('Contraseña').fill(CLAVE);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByRole('heading', { name: 'Proyectos', exact: true })).toBeVisible();
}

const foto = (page: Page, nombre: string) =>
  process.env.CAPTURAS
    ? page.screenshot({ path: `${process.env.CAPTURAS}/${nombre}.png` })
    : undefined;

// En un teléfono nada sale por la derecha: la página no se mueve de lado.
async function cabeEnTelefono(page: Page, ultimo: string) {
  const antes = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  const boton = page.getByRole('button', { name: ultimo, exact: true });
  await boton.scrollIntoViewIfNeeded();
  await expect(boton).toBeInViewport({ ratio: 1 });
  if (antes) await page.setViewportSize(antes);
}

const guardado = (page: Page) => expect(page.getByRole('status').first()).toHaveText(/^Guardado/);
/** El aviso del primer cambio. Después, todo está en el panel de cambios. */
const aviso = (page: Page) => page.locator('.pista-suelta');

test('proponer, corregir, aprobar y proteger un diagrama', async ({ page: cesar, browser }) => {
  test.setTimeout(90_000);
  const fallos: string[] = [];
  const otro = await browser.newContext({ locale: 'es', viewport: { width: 1280, height: 605 } });
  const ana = await otro.newPage();
  for (const p of [cesar, ana]) p.on('pageerror', (e) => fallos.push(e.message));
  await registrar(ana, 'Ana', 'ana-propone@x.com');
  await registrar(cesar, 'César', 'cesar-aprueba@x.com');

  await cesar.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await cesar.getByLabel('Nombre').fill('Ferretería');
  await cesar.getByRole('button', { name: 'Crear proyecto' }).click();
  await cesar.getByRole('button', { name: 'Compartir' }).click();
  await cesar.getByLabel('Correo de su cuenta').fill('ana-propone@x.com');
  await cesar.getByRole('dialog').getByRole('button', { name: 'Compartir' }).click();
  await expect(cesar.getByLabel('Qué puede hacer Ana')).toHaveValue('editor');
  await cesar.getByLabel('Qué puede hacer Ana').selectOption('Editor, y aprueba');
  await cesar.getByLabel('Qué puede hacer Ana').selectOption('Editor');
  await foto(cesar, 'compartir');
  await cesar.setViewportSize({ width: 390, height: 800 });
  const correo = cesar.getByRole('dialog').getByText('ana-propone@x.com');
  expect((await correo.boundingBox())?.height).toBeLessThan(30);
  await cesar.setViewportSize({ width: 1280, height: 605 });
  await cesar.keyboard.press('Escape');
  await cesar.getByRole('button', { name: 'Nuevo diagrama' }).click();
  await cesar.getByLabel('Nombre').fill('ventas');
  await cesar.getByRole('radio', { name: 'PostgreSQL' }).check();
  await cesar.getByRole('radio', { name: /Tienda en línea/ }).check();
  await cesar.getByRole('button', { name: 'Crear diagrama' }).click();
  await expect(cesar.getByRole('heading', { name: 'ventas', exact: true })).toBeVisible();
  const direccion = cesar.url();
  await cabeEnTelefono(cesar, 'Script');

  // César pide aprobación: ni él lo cambia directamente.
  await menu(cesar, 'Aprobación de cambios');
  await foto(cesar, 'proteger');
  await cesar.getByRole('dialog').getByRole('button', { name: 'Pedir aprobación' }).click();
  await expect(cesar.getByRole('dialog')).toHaveCount(0);

  await ana.goto(direccion);
  // El primer cambio sigue ahí mismo, en una copia. Lo que escribe mientras se crea no se pierde.
  await ana.locator('.nodo-titulo', { hasText: 'cliente' }).click();
  const nombre = ana.getByLabel('Tabla', { exact: true });
  await nombre.press('End');
  await nombre.pressSequentially('_de_la_tienda', { delay: 60 });
  await expect(nombre).toBeFocused();
  await expect(nombre).toHaveValue('cliente_de_la_tienda');
  await expect(aviso(ana)).toContainText('El original no cambió');
  expect(ana.url()).toBe(direccion);
  await foto(ana, 'aviso');
  // Si se deshace, no queda ninguna propuesta; al rehacer, empieza otra.
  await aviso(ana).getByRole('button', { name: 'Deshacer' }).click();
  await expect(aviso(ana)).toHaveCount(0);
  const abiertas = async () => {
    const proyectos = await (await ana.request.get('/api/proyectos')).json();
    return proyectos[0].propuestas.abiertas;
  };
  await expect.poll(abiertas).toBe(0);
  await ana.getByRole('button', { name: 'Rehacer' }).click();
  await aviso(ana).getByRole('button', { name: 'Entendido' }).click();
  await verCambios(ana);
  const suya = panelCambios(ana);
  await expect(suya).toContainText('Solo tú la ves');
  await expect(suya.locator('.panel-cambios li')).toHaveCount(1);
  await ana.getByRole('button', { name: 'Nueva tabla' }).click();
  await expect(suya.locator('.panel-cambios li')).toHaveCount(2);

  // Los demás siguen viendo el original, y ella también lo puede ver.
  await cesar.reload();
  await expect(cesar.locator('.nodo-titulo', { hasText: /^cliente$/ })).toBeVisible();
  await expect(cesar.locator('.nodo-titulo', { hasText: 'de_la_tienda' })).toHaveCount(0);
  await expect(cesar.getByRole('banner').getByRole('button', { name: 'Cambios' })).toHaveText(
    'Cambios',
  );
  await ana.getByText('Original', { exact: true }).click();
  await expect(ana.locator('.nodo-titulo', { hasText: /^cliente$/ })).toBeVisible();
  await expect(ana.getByRole('button', { name: 'Nueva tabla' })).toHaveCount(0);
  await foto(ana, 'original');
  await ana.getByText('Con los cambios', { exact: true }).click();
  await expect(ana.locator('.nodo-titulo', { hasText: 'de_la_tienda' })).toBeVisible();
  // Al volver a abrir el diagrama sigue donde estaba.
  await guardado(ana);
  await ana.goto(direccion);
  await verCambios(ana);
  await expect(suya.locator('.panel-cambios li')).toHaveCount(2);

  // En la copia trabaja como siempre.
  await ana.locator('.nodo', { hasText: 'categoria' }).first().click();
  await ana.keyboard.press('Delete');
  await guardado(ana);
  await expect(suya.locator('.panel-cambios li')).toHaveCount(4);
  await expect(ana.locator('.nodo[data-marca="quita"]', { hasText: 'categoria' })).toBeVisible();
  await foto(ana, 'copia');
  await cabeEnTelefono(ana, 'Enviar a aprobación');
  await ana.getByRole('button', { name: 'Script', exact: true }).click();
  await expect(ana.locator('.salida pre')).toContainText('SIN APROBAR');
  await ana.locator('.salida').getByRole('button', { name: 'Cerrar', exact: true }).click();

  await ana.getByRole('button', { name: 'Enviar a aprobación' }).click();
  await expect(ana.getByLabel('César')).toBeChecked();
  await ana.getByLabel('Título').fill('Quitar las categorías');
  await ana.getByLabel('Por qué').fill('Nadie las usa.');
  await foto(ana, 'pedir');
  await ana.getByRole('button', { name: 'Enviar', exact: true }).click();
  await expect(suya).toContainText('En aprobación');
  await expect(suya).toContainText('César');
  await foto(ana, 'enviada');
  // La puede retirar, y volver a enviar.
  await suya.getByRole('button', { name: 'Retirar' }).click();
  await expect(suya).toContainText('Solo tú la ves');
  await ana.getByRole('button', { name: 'Enviar a aprobación' }).click();
  await ana.getByRole('button', { name: 'Enviar', exact: true }).click();
  await expect(suya).toContainText('En aprobación');

  await cesar.goto('/');
  await expect(cesar.getByRole('link', { name: 'Te tocan 1' })).toBeVisible();
  await foto(cesar, 'proyectos');
  await cesar.getByRole('link', { name: 'Te tocan 1' }).click();
  await expect(cesar.getByRole('link', { name: 'Quitar las categorías' })).toBeVisible();
  await foto(cesar, 'lista');
  await cesar.getByRole('link', { name: 'Quitar las categorías' }).click();
  await expect(cesar.getByText('En revisión')).toBeVisible();
  await expect(cesar.locator('.nodo[data-marca="quita"]', { hasText: 'categoria' })).toBeVisible();
  await foto(cesar, 'revisar');
  const quitada = cesar.getByRole('button', { name: /^categoria Se quita/ });
  await quitada.click();
  await cesar.getByLabel('Comentario', { exact: true }).fill('¿Y los reportes?');
  await cesar.getByRole('button', { name: 'Comentar', exact: true }).click();
  await expect(quitada).toContainText('1');
  await foto(cesar, 'comentar');
  await cesar.getByRole('tab', { name: 'Script' }).click();
  await expect(cesar.locator('.revision pre')).toContainText('SIN APROBAR');
  await expect(cesar.locator('.revision pre')).toContainText('DROP TABLE');
  // Quien aprueba lo ensaya sin tocar la base, y queda dicho.
  await expect(cesar.getByText('Nadie ha ensayado este script')).toBeVisible();
  await cesar.getByRole('button', { name: 'Ensayar', exact: true }).click();
  await expect(cesar.locator('.ensayo')).toContainText('Funciona, y se puede deshacer', {
    timeout: 30_000,
  });
  await expect(cesar.getByText(/^Ensayado por César/)).toBeVisible();
  const vuelta = cesar.waitForEvent('download');
  await cesar.getByRole('button', { name: 'Descargar el que los deshace' }).click();
  expect(readFileSync(await (await vuelta).path(), 'utf8')).toContain('Cambios para');
  await foto(cesar, 'script');
  await cabeEnTelefono(cesar, 'Ensayar otra vez');
  await cesar.getByRole('button', { name: 'Pedir cambios' }).click();
  await expect(cesar.getByRole('alert')).toContainText('Escribe qué hay que corregir');
  await cesar.getByLabel('Comentario', { exact: true }).fill('Ponle nombre a la tabla nueva.');
  await cesar.getByRole('button', { name: 'Pedir cambios' }).click();
  await expect(cesar.getByText('Por corregir')).toBeVisible();

  await ana.goto('/');
  await ana.getByRole('link', { name: 'Te tocan 1' }).click();
  await ana.getByRole('link', { name: 'Quitar las categorías' }).click();
  await ana.getByRole('tab', { name: /Comentarios/ }).click();
  await expect(ana.getByText('Ponle nombre')).toBeVisible();
  await foto(ana, 'comentarios');
  await ana.getByRole('link', { name: 'Corregir' }).click();
  await expect(suya).toContainText('César pidió: Ponle nombre a la tabla nueva.');
  await ana.getByRole('button', { name: 'Volver a enviar' }).click();
  await ana.getByRole('button', { name: 'Enviar', exact: true }).click();
  await expect(suya).toContainText('En aprobación');

  await cesar.reload();
  await cesar.getByRole('button', { name: 'Aprobar' }).click();
  await expect(cesar.getByText('ya está en el diagrama')).toBeVisible();
  await expect(cesar.locator('.nodo-titulo', { hasText: 'categoria' })).toHaveCount(0);
  await foto(cesar, 'aprobada');
  // Quien la hizo lo ve sin recargar, ya en el original.
  await expect(ana.getByText('César aprobó «Quitar las categorías»')).toBeVisible();
  await expect(suya).toHaveCount(0);
  await expect(ana.locator('.nodo-titulo', { hasText: 'de_la_tienda' })).toBeVisible();
  await cesar.getByRole('link', { name: 'Ver el script' }).click();
  await expect(cesar.locator('.revision pre')).toContainText('DROP TABLE');
  await expect(cesar.locator('.revision pre')).not.toContainText('SIN APROBAR');
  await foto(cesar, 'script-aprobado');

  // La copia ya no se edita: lleva a la propuesta.
  await ana.goto(cesar.url().replace('propuestas', 'diagramas').replace(/\?.*/, ''));
  await expect(ana.getByRole('heading', { name: 'Quitar las categorías' })).toBeVisible();
  expect(fallos).toEqual([]);
  await otro.close();
});

test('dos cambios sobre lo mismo: quien propone elige', async ({ page }) => {
  const fallos: string[] = [];
  page.on('pageerror', (e) => fallos.push(e.message));
  await registrar(page, 'Luisa', 'luisa-choca@x.com');
  const pedir = async (metodo: 'post' | 'get', ruta: string, data?: object) =>
    (await page.request[metodo](`/api${ruta}`, { ...(data && { data }) })).json();
  const { id: proyecto } = await pedir('post', '/proyectos', { nombre: 'Clínica' });
  const { id } = await pedir('post', `/proyectos/${proyecto}/diagramas`, {
    nombre: 'citas',
    motor: 'mysql',
    plantilla: 'blog',
  });
  await page.goto(`/diagramas/${id}`);
  await verCambios(page);
  await page.getByRole('button', { name: 'Proponer un cambio' }).click();
  await expect(page).not.toHaveURL(new RegExp(`/${id}$`));
  await expect(panelCambios(page)).toContainText('Todavía no cambia nada.');
  const copia = page.url();
  const renombrar = async (nombre: string) => {
    await page.locator('.nodo-titulo', { hasText: 'usuario' }).click();
    await page.getByLabel('Tabla', { exact: true }).fill(nombre);
    await expect(page.locator('.nodo-titulo', { hasText: nombre })).toBeVisible();
    await guardado(page);
  };
  await renombrar('autores');
  // Mientras tanto, el diagrama cambia en lo mismo.
  await page.getByRole('link', { name: 'Volver al diagrama' }).click();
  await renombrar('personas');

  await page.goto(copia);
  await page.getByRole('button', { name: 'Tu propuesta choca con el original' }).click();
  await cabeEnTelefono(page, 'Pedir revisión');
  await expect(page.getByRole('button', { name: 'Aplicar al diagrama' })).toBeDisabled();
  await page.getByRole('link', { name: 'Resolverlo' }).click();
  await expect(page.getByRole('heading', { name: 'Choca con el diagrama' })).toBeVisible();
  const listo = page.getByRole('button', { name: 'Listo' });
  await expect(listo).toBeDisabled();
  await foto(page, 'choca');
  await page.getByRole('radio', { name: /Propuesta/ }).check();
  await listo.click();
  await expect(page.getByRole('heading', { name: 'Choca con el diagrama' })).toHaveCount(0);
  await expect(page.locator('.revision-cambios')).toContainText('autores');
  await page.setViewportSize({ width: 390, height: 800 });
  await foto(page, 'telefono');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.setViewportSize({ width: 1280, height: 605 });

  await menu(page, 'Cerrar propuesta');
  await page.getByRole('dialog').getByRole('button', { name: 'Cerrar propuesta' }).click();
  // Nunca se envió: no queda ni entre las terminadas.
  await expect(page).toHaveURL(new RegExp(`/proyectos/${proyecto}\\?ver=propuestas`));
  await expect(page.getByText('Este proyecto no tiene propuestas')).toBeVisible();
  expect(fallos).toEqual([]);
});

test('el dueño aplica lo suyo, y descartar deja el original igual', async ({ page }) => {
  const fallos: string[] = [];
  page.on('pageerror', (e) => fallos.push(e.message));
  await registrar(page, 'Mario', 'mario-aplica@x.com');
  const pedir = async (metodo: 'post' | 'put', ruta: string, data: object) => {
    const r = await page.request[metodo](`/api${ruta}`, { data });
    return r.status() === 204 ? null : r.json();
  };
  const { id: proyecto } = await pedir('post', '/proyectos', { nombre: 'Taller' });
  const { id } = await pedir('post', `/proyectos/${proyecto}/diagramas`, {
    nombre: 'ordenes',
    motor: 'mysql',
    plantilla: 'blog',
  });
  await pedir('put', `/diagramas/${id}/proteccion`, { protegido: true });
  await page.goto(`/diagramas/${id}`);
  const titulo = (nombre: string | RegExp) =>
    page.locator('.nodo-titulo', { hasText: nombre }).first();
  // Mover no es un cambio.
  const caja = await titulo('usuario').boundingBox();
  if (!caja) throw new Error('sin caja');
  await page.mouse.move(caja.x + 30, caja.y + 10);
  await page.mouse.down();
  await page.mouse.move(caja.x + 60, caja.y + 40, { steps: 4 });
  await page.mouse.up();
  await guardado(page);
  await expect(aviso(page)).toHaveCount(0);

  const renombrar = async (de: string, a: string) => {
    await titulo(de).click();
    await page.getByLabel('Tabla', { exact: true }).fill(a);
    await expect(titulo(a)).toBeVisible();
  };
  await renombrar('usuario', 'persona');
  await aviso(page).getByRole('button', { name: 'Entendido' }).click();
  await verCambios(page);
  await foto(page, 'aplicar');
  await panelCambios(page).getByRole('button', { name: 'Descartar' }).click();
  await foto(page, 'descartar');
  await page.getByRole('dialog').getByRole('button', { name: 'Descartar' }).click();
  await expect(titulo('usuario')).toBeVisible();
  await expect(panelCambios(page)).toContainText('Nada. Lo que cambies espera aquí');
  await expect(page.getByRole('button', { name: 'Deshacer' })).toBeDisabled();

  await renombrar('usuario', 'autor');
  await panelCambios(page).getByRole('button', { name: 'Aplicar al diagrama' }).click();
  await expect(page.getByText('ya está en el diagrama')).toBeVisible();
  await expect(panelCambios(page)).toContainText('Nada. Lo que cambies espera aquí');
  await foto(page, 'aplicada');
  await page.reload();
  await expect(titulo('autor')).toBeVisible();
  await page.goto(`/proyectos/${proyecto}?ver=propuestas`);
  await page.getByRole('radio', { name: 'Terminadas' }).check();
  await expect(page.getByRole('link', { name: 'Cambios de Mario' })).toBeVisible();
  expect(fallos).toEqual([]);
});

test('sin conexión, en dos pestañas y en el teléfono no se pierde nada', async ({ page }) => {
  const fallos: string[] = [];
  page.on('pageerror', (e) => fallos.push(e.message));
  await registrar(page, 'Nora', 'nora-pestanas@x.com');
  const pedir = async (metodo: 'post' | 'put', ruta: string, data: object) => {
    const r = await page.request[metodo](`/api${ruta}`, { data });
    return r.status() === 204 ? null : r.json();
  };
  const { id: proyecto } = await pedir('post', '/proyectos', { nombre: 'Taller' });
  const { id } = await pedir('post', `/proyectos/${proyecto}/diagramas`, {
    nombre: 'ordenes',
    motor: 'mysql',
    plantilla: 'blog',
  });
  await pedir('put', `/diagramas/${id}/proteccion`, { protegido: true });
  const otra = await page.context().newPage();
  otra.on('pageerror', (e) => fallos.push(e.message));
  const titulo = (p: Page, nombre: string) =>
    p.locator('.nodo-titulo', { hasText: nombre }).first();
  const renombrar = async (p: Page, de: string, a: string) => {
    await titulo(p, de).click();
    await p.getByLabel('Tabla', { exact: true }).fill(a);
    await expect(titulo(p, a)).toBeVisible();
  };
  await page.goto(`/diagramas/${id}`);
  await otra.goto(`/diagramas/${id}`);

  // Se corta justo al crear la copia: lo escrito espera, y la copia se crea al volver.
  await page.route('**/propuestas', (r) => r.abort());
  await renombrar(page, 'usuario', 'persona');
  await expect(page.getByRole('status')).toContainText('Sin guardar');
  await titulo(page, 'persona').click();
  await page.getByLabel('Tabla', { exact: true }).fill('personas');
  await page.unroute('**/propuestas');
  await expect(aviso(page)).toContainText('El original no cambió', { timeout: 15_000 });
  await guardado(page);

  // La otra pestaña sigue en la misma copia, con lo de las dos.
  await renombrar(otra, 'etiqueta', 'tema');
  await expect(titulo(otra, 'personas')).toBeVisible();
  await expect(titulo(page, 'tema')).toBeVisible();
  await verCambios(otra);
  await expect(panelCambios(otra).locator('.panel-cambios li')).toHaveCount(2);

  // En el teléfono el panel cabe, y sus botones se alcanzan.
  await otra.setViewportSize({ width: 390, height: 800 });
  await foto(otra, 'telefono');
  for (const boton of await panelCambios(otra).getByRole('button').all()) {
    const caja = await boton.boundingBox();
    expect((caja?.x ?? -1) >= 0 && (caja?.x ?? 0) + (caja?.width ?? 0) <= 390).toBe(true);
  }

  // Se aplica en una, y la otra vuelve sola al original.
  await panelCambios(otra).getByRole('button', { name: 'Aplicar al diagrama' }).click();
  await expect(panelCambios(otra)).toContainText('Nada. Lo que cambies espera aquí');
  await expect(aviso(page)).toHaveCount(0);
  await expect(titulo(page, 'tema')).toBeVisible();
  await expect(titulo(page, 'personas')).toBeVisible();
  const r = await (await page.request.get(`/api/proyectos/${proyecto}/propuestas`)).json();
  expect(r).toHaveLength(1);
  expect(fallos).toEqual([]);
});
