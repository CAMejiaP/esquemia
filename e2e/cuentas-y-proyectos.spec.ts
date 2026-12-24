import { expect, type Page, test } from '@playwright/test';

const CLAVE = 'una clave larga';

async function registrar(page: Page, nombre: string, correo: string) {
  await page.goto('/registro');
  await page.getByLabel('Nombre').fill(nombre);
  await page.getByLabel('Correo').fill(correo);
  await page.getByLabel('Contraseña').fill(CLAVE);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByRole('heading', { name: 'Proyectos', exact: true })).toBeVisible();
}

test('de instalar a tener un diagrama, y recuperar la contraseña', async ({ page, browser }) => {
  // Una instalación nueva lleva a crear la cuenta administradora.
  await page.goto('/');
  await expect(page.getByText('será la administradora')).toBeVisible();
  await page.getByLabel('Nombre').fill('Luis');
  await page.getByLabel('Correo').fill('luis');
  await page.getByLabel('Contraseña').fill(CLAVE);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByLabel('Correo')).toHaveAccessibleDescription(/correo válido/);
  await expect(page.getByLabel('Correo')).toBeFocused();
  await page.getByLabel('Correo').fill('luis@x.com');
  await page.getByRole('button', { name: 'Crear cuenta' }).click();

  await page.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await page.getByLabel('Nombre').fill('Tienda');
  await page.getByRole('button', { name: 'Crear proyecto' }).click();
  await expect(page.getByRole('heading', { name: 'Tienda' })).toBeVisible();

  await page.getByRole('button', { name: 'Nuevo diagrama' }).click();
  await page.getByLabel('Nombre').fill('Eventos');
  await page.getByRole('radio', { name: 'MongoDB' }).check();
  await page.getByRole('button', { name: 'Crear diagrama' }).click();
  await page.getByRole('link', { name: 'Tienda', exact: true }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Eventos' })).toContainText('MongoDB');

  await page.reload();
  await expect(page.getByText('Eventos')).toBeVisible();
  const direccion = page.url();

  // Otra persona, en otro navegador, no lo ve.
  const otro = await browser.newContext();
  const ana = await otro.newPage();
  await registrar(ana, 'Luis', 'ana@x.com');
  await expect(ana.getByText('Todavía no tienes proyectos')).toBeVisible();
  await expect(ana.getByRole('link', { name: 'Administración' })).toHaveCount(0);
  await ana.goto(direccion);
  await expect(ana.getByRole('alert')).toContainText('No encontrado');

  // La administración le entrega un enlace para cambiar la contraseña.
  await page.getByRole('link', { name: 'Administración' }).click();
  const fila = page.getByRole('row').filter({ hasText: 'ana@x.com' });
  await fila.getByRole('button', { name: 'Enlace de contraseña' }).click();
  const enlace = await page.getByRole('textbox', { name: 'Enlace' }).inputValue();
  await ana.goto(enlace);
  await ana.getByLabel('Contraseña nueva').fill('otra clave larga');
  await ana.getByRole('button', { name: 'Cambiar contraseña' }).click();
  await ana.getByRole('link', { name: 'Entrar con la nueva' }).click();
  await ana.getByLabel('Correo').fill('ana@x.com');
  await ana.getByLabel('Contraseña').fill(CLAVE);
  await ana.getByRole('button', { name: 'Entrar' }).click();
  await expect(ana.getByRole('alert')).toContainText('no son correctos');
  await ana.getByLabel('Contraseña').fill('otra clave larga');
  await ana.getByRole('button', { name: 'Entrar' }).click();
  await expect(ana.getByRole('heading', { name: 'Proyectos', exact: true })).toBeVisible();

  // Borrar la cuenta la deja fuera.
  await ana.getByRole('link', { name: 'Luis' }).click();
  await ana.getByRole('button', { name: 'Borrar mi cuenta' }).click();
  await ana.getByLabel('Tu contraseña').last().fill('otra clave larga');
  await ana.getByRole('dialog').getByRole('button', { name: 'Borrar mi cuenta' }).click();
  await expect(ana.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  await otro.close();
});
