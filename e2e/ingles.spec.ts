import { expect, test } from '@playwright/test';
import { crearTienda } from './ayuda-sqlite.ts';
import { enIngles } from './ingles.ts';

test.use({ actionTimeout: 6000, locale: 'en-US', viewport: { width: 1440, height: 900 } });

test('todo se puede hacer en inglés, y el idioma se cambia a mano', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/registro');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await enIngles(page);
  await page.getByLabel('Name').fill('Ana');
  await page.getByLabel('Email').fill('english@x.com');
  await page.getByLabel('Password').fill('short');
  await page.getByRole('button', { name: 'Create account' }).click();
  await enIngles(page);
  await page.getByLabel('Password').fill('a long password');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible();
  await enIngles(page);
  await page.getByRole('button', { name: 'New project' }).click();
  await enIngles(page);
  await page.getByLabel('Name').fill('Store');
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page.getByRole('heading', { name: 'Store' })).toBeVisible();
  await enIngles(page);

  for (const motor of [
    'MySQL',
    'MariaDB',
    'PostgreSQL',
    'SQL Server',
    'Oracle',
    'SQLite',
    'MongoDB',
  ]) {
    await page.getByRole('button', { name: 'New diagram' }).click();
    await page.getByRole('radio', { name: motor }).check();
    await enIngles(page);
    await page.getByRole('textbox', { name: 'Name' }).fill(`Sales ${motor}`);
    await page.getByRole('radio', { name: 'Online store' }).check();
    await page.getByRole('button', { name: 'Create diagram' }).click();
    const producto = page.getByRole('group', { name: /^(Table|Collection) product$/ });
    await expect(producto).toBeVisible();
    await expect(page.getByRole('button', { name: 'Problems (0)' })).toBeVisible();
    await enIngles(page);
    await producto.click({ position: { x: 60, y: 12 } });
    const panel = page.getByRole('complementary');
    await expect(panel.getByRole('textbox', { name: /^(Table|Collection)$/ })).toHaveValue(
      'product',
    );
    await panel
      .getByRole('button', { name: /^Attributes of/ })
      .last()
      .click();
    await enIngles(page);
    await page.getByRole('button', { name: 'Script' }).click();
    await expect(page.locator('pre').last()).toContainText('product');
    await page.locator('details').evaluateAll((todos) => {
      for (const d of todos) d.setAttribute('open', '');
    });
    await enIngles(page);
    await page.getByRole('button', { name: 'Close' }).last().click();
    await page.locator('.react-flow__pane').click({ position: { x: 5, y: 5 } });
    await page.locator('.relacion-tipo').first().dispatchEvent('click');
    await enIngles(page);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'History' }).click();
    await expect(page.getByText('Current')).toBeVisible();
    await enIngles(page);
    await page.getByRole('button', { name: 'Close' }).last().click();
    await page.getByRole('button', { name: 'Image' }).click();
    await enIngles(page);
    await page.keyboard.press('Escape');
    await page
      .getByRole('button', { name: motor === 'MongoDB' ? 'New collection' : 'New table' })
      .click();
    await page.getByRole('button', { name: 'New area' }).click();
    await page.getByRole('button', { name: 'New note' }).click();
    await page.getByRole('button', { name: 'Arrange' }).click();
    await page.keyboard.press('Control+z');
    await enIngles(page);
    await page.getByRole('button', { name: 'Real database' }).click();
    await expect(page.getByRole('dialog')).toContainText('Esquemia only looks');
    if (motor === 'SQLite') {
      await page.getByLabel('Database file').setInputFiles(crearTienda());
      await expect(page.getByRole('dialog')).toContainText('In the database and not in the');
      await page
        .getByRole('dialog')
        .locator('strong, code')
        .evaluateAll((todos) => {
          // Los nombres salen del archivo, que está en español.
          for (const x of todos) if (!x.closest('.diferencia-titulo')) x.textContent = '';
        });
    }
    await enIngles(page);
    await page.keyboard.press('Escape');
    if (motor !== 'MongoDB') {
      await page.getByRole('button', { name: 'Import' }).click();
      await enIngles(page);
      await page.keyboard.press('Escape');
    }
    await page.getByRole('link', { name: 'Store', exact: true }).click();
  }
  // Los estilos del editor, que ya se cargaron, no tocan los de esta página.
  await expect(page.getByRole('heading', { name: 'Store' })).toBeVisible();
  expect((await page.locator('header').boundingBox())?.width).toBe(1440);
  await enIngles(page);
  await page.getByRole('button', { name: 'Share' }).click();
  await enIngles(page);
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Ana' }).click();
  await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();
  await enIngles(page);

  await page.getByRole('combobox', { name: 'Language' }).first().selectOption('es');
  await expect(page.getByRole('heading', { name: 'Tu cuenta' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tu cuenta' })).toBeVisible();
});
