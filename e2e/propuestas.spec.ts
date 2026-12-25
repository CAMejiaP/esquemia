import { expect, type Page, test } from '@playwright/test';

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
  await expect(page.getByRole('button', { name: ultimo, exact: true })).toBeInViewport({
    ratio: 1,
  });
  if (antes) await page.setViewportSize(antes);
}

const guardado = (page: Page) => expect(page.getByRole('status').first()).toHaveText('Guardado');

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
  await cesar.getByRole('button', { name: 'Aprobación de cambios' }).click();
  await foto(cesar, 'proteger');
  await cesar.getByRole('dialog').getByRole('button', { name: 'Pedir aprobación' }).click();
  await expect(cesar.getByRole('dialog')).toHaveCount(0);

  await ana.goto(direccion);
  await ana.getByRole('button', { name: 'Nueva tabla' }).click();
  const aviso = ana.getByRole('alert').filter({ hasText: 'se aprueban antes' });
  await expect(aviso).toBeVisible();
  await foto(ana, 'protegido');
  await ana.getByRole('button', { name: 'Proponer este cambio' }).click();
  await expect(ana.getByText('Trabajas en una copia')).toBeVisible();
  await expect(
    ana
      .locator('.nodo', { hasText: 'nueva_tabla' })
      .or(ana.locator('.nodo', { hasText: 'tabla' }))
      .first(),
  ).toBeVisible();

  // En la copia trabaja como siempre.
  await ana.locator('.nodo', { hasText: 'categoria' }).first().click();
  await ana.keyboard.press('Delete');
  await guardado(ana);
  await foto(ana, 'copia');
  await ana.getByRole('button', { name: 'Script', exact: true }).click();
  await expect(ana.locator('.salida pre')).toContainText('SIN APROBAR');
  await ana.getByRole('button', { name: 'Cerrar', exact: true }).click();

  await ana.getByRole('button', { name: 'Pedir revisión' }).click();
  await expect(ana.getByLabel('César')).toBeChecked();
  await ana.getByLabel('Título').fill('Quitar las categorías');
  await ana.getByLabel('Por qué').fill('Nadie las usa.');
  await foto(ana, 'pedir');
  await ana.getByRole('button', { name: 'Enviar' }).click();
  await expect(ana.getByRole('heading', { name: 'Quitar las categorías' })).toBeVisible();
  await expect(ana.getByRole('button', { name: 'Aprobar' })).toHaveCount(0);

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
  const quitada = cesar.getByRole('button', { name: /^categoria/ });
  await quitada.click();
  await cesar.getByLabel('Comentario').fill('¿Y los reportes?');
  await cesar.getByRole('button', { name: 'Comentar', exact: true }).click();
  await expect(quitada).toContainText('1');
  await foto(cesar, 'comentar');
  await cesar.getByRole('tab', { name: 'Script' }).click();
  await expect(cesar.locator('.revision pre')).toContainText('SIN APROBAR');
  await expect(cesar.locator('.revision pre')).toContainText('DROP TABLE');
  await foto(cesar, 'script');
  await cesar.getByRole('button', { name: 'Pedir cambios' }).click();
  await expect(cesar.getByRole('alert')).toContainText('Escribe qué hay que corregir');
  await cesar.getByLabel('Comentario').fill('Ponle nombre a la tabla nueva.');
  await cesar.getByRole('button', { name: 'Pedir cambios' }).click();
  await expect(cesar.getByText('Por corregir')).toBeVisible();

  await ana.goto('/');
  await ana.getByRole('link', { name: 'Te tocan 1' }).click();
  await ana.getByRole('link', { name: 'Quitar las categorías' }).click();
  await ana.getByRole('tab', { name: /Comentarios/ }).click();
  await expect(ana.getByText('Ponle nombre')).toBeVisible();
  await foto(ana, 'comentarios');
  await ana.getByRole('link', { name: 'Corregir' }).click();
  await ana.getByRole('button', { name: 'Pedir revisión' }).click();
  await ana.getByRole('button', { name: 'Enviar' }).click();
  await expect(ana.getByText('En revisión')).toBeVisible();

  await cesar.reload();
  await cesar.getByRole('button', { name: 'Aprobar' }).click();
  await expect(cesar.getByText('ya está en el diagrama')).toBeVisible();
  await expect(cesar.locator('.nodo-titulo', { hasText: 'categoria' })).toHaveCount(0);
  await foto(cesar, 'aprobada');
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
  await page.getByRole('button', { name: 'Proponer un cambio' }).click();
  await expect(page.getByText('Trabajas en una copia')).toBeVisible();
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
  await expect(page.getByRole('button', { name: 'Proponer un cambio' })).toBeVisible();
  await renombrar('personas');

  await page.goto(copia);
  await cabeEnTelefono(page, 'Pedir revisión');
  await page.getByRole('button', { name: 'Pedir revisión' }).click();
  await page.getByRole('link', { name: 'Ver lo que choca' }).click();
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

  await page.getByRole('button', { name: 'Cerrar propuesta' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cerrar propuesta' }).click();
  await expect(page.getByText('Cerrada')).toBeVisible();
  await page.goto(`/proyectos/${proyecto}?ver=propuestas`);
  await expect(page.getByText('No hay propuestas abiertas.')).toBeVisible();
  await page.getByRole('radio', { name: 'Terminadas' }).check();
  await expect(page.getByRole('link', { name: 'Propuesta sin título' })).toBeVisible();
  await foto(page, 'terminadas');
  expect(fallos).toEqual([]);
});
