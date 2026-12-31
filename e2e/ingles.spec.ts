import { expect, type Page, test } from '@playwright/test';
import { instalar } from './ayuda.ts';
import { crearTienda } from './ayuda-sqlite.ts';
import { enIngles } from './ingles.ts';

test.beforeAll(instalar);

test.use({ actionTimeout: 6000, locale: 'en-US', viewport: { width: 1440, height: 900 } });

/** Crea un objeto de cada clase, lo abre y lo prueba. */
async function objetosEnIngles(page: Page, motor: string) {
  const dialogo = page.getByRole('dialog');
  // Uno por cada clase que tiene el motor, junto a su grupo de la izquierda.
  const nuevos = page
    .getByRole('complementary', { name: 'Structure' })
    .getByRole('button', { name: /^New (view|function|procedure|trigger)$/ });
  const cuantas = await nuevos.count();
  expect(cuantas).toBeGreaterThan(0);
  for (let i = 0; i < cuantas; i++) {
    await nuevos.nth(i).click();
    await enIngles(page);
    await dialogo.getByRole('button', { name: 'Create' }).click();
    const parametro = page.getByRole('button', { name: 'Add parameter' });
    await expect(page.getByRole('textbox', { name: 'Code' })).toBeVisible();
    if (await parametro.isVisible()) await parametro.click();
    await enIngles(page);
    await page.getByRole('button', { name: 'Try it', exact: true }).click();
    const panel = page.getByRole('region', { name: 'Try it', exact: true });
    if (!['SQL Server', 'Oracle', 'MongoDB'].includes(motor)) {
      await panel.getByRole('button', { name: 'Run' }).click();
      await expect(panel).toContainText('It worked', { timeout: 30_000 });
    } else await expect(panel).toContainText('How to turn it on');
    await enIngles(page);
    await page.getByRole('button', { name: 'Details' }).click();
    await enIngles(page);
    await page.getByRole('button', { name: 'Diagram', exact: true }).click();
  }
}

test('todo se puede hacer en inglés, y el idioma se cambia a mano', async ({ page }) => {
  test.setTimeout(240_000);
  /** Del menú ⋯, que también está en inglés. */
  const mas = async (opcion: string) => {
    await page.getByRole('button', { name: 'More options' }).click();
    await enIngles(page);
    await page.locator('.menu-lista').getByText(opcion, { exact: true }).click();
  };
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
    await page.getByRole('button', { name: 'No warnings' }).click();
    await enIngles(page);
    await page.getByRole('button', { name: 'Changes' }).click();
    await expect(page.getByText('Current')).toBeVisible();
    await enIngles(page);
    await page.getByRole('button', { name: 'Changes' }).click();
    await enIngles(page);
    await producto.click({ position: { x: 60, y: 12 } });
    const panel = page.getByRole('complementary', { name: 'Structure' });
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
    await mas('Version history');
    await expect(page.getByRole('dialog').getByText('Current')).toBeVisible();
    await enIngles(page);
    await page.getByRole('button', { name: 'Close' }).last().click();
    await mas('Export');
    await enIngles(page);
    await page.keyboard.press('Escape');
    await mas('Generate documentation');
    await page.getByText(/^\d+ of \d+ descriptions/).click();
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
    await objetosEnIngles(page, motor);
    await page.getByRole('button', { name: 'Real database' }).click();
    await expect(page.getByRole('dialog')).toContainText('Esquemia only looks');
    if (motor === 'SQLite') {
      await page.getByLabel('Database file').setInputFiles(crearTienda(true));
      await expect(page.getByRole('dialog')).toContainText('In the database and not in the');
    }
    await enIngles(page);
    await page.keyboard.press('Escape');
    if (motor !== 'MongoDB') {
      await mas('Import an SQL script');
      await enIngles(page);
      await page.keyboard.press('Escape');
    }
    await page.getByRole('link', { name: 'Store', exact: true }).click();
  }
  // Los estilos del editor, que ya se cargaron, no tocan los de esta página.
  await expect(page.getByRole('heading', { name: 'Store' })).toBeVisible();
  // Todo el ancho, menos el sitio de la barra de desplazamiento.
  const ancho = (await page.locator('body').boundingBox())?.width;
  expect(ancho).toBeGreaterThan(1420);
  expect((await page.locator('header').boundingBox())?.width).toBe(ancho);
  await enIngles(page);
  await page.getByRole('button', { name: 'Go to another project' }).click();
  await expect(page.getByRole('searchbox', { name: 'Search projects' })).toBeFocused();
  await enIngles(page);
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Databases' }).click();
  await expect(page.getByText('This project has no databases')).toBeVisible();
  await enIngles(page);
  await page.getByRole('button', { name: 'Share' }).click();
  await enIngles(page);
  await page.keyboard.press('Escape');
  await page.getByRole('banner').getByRole('button', { name: 'Ana' }).click();
  await enIngles(page);
  await page.getByRole('link', { name: 'Your account' }).click();
  await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();
  await enIngles(page);

  await page.getByRole('combobox', { name: 'Language' }).selectOption('es');
  await expect(page.getByRole('heading', { name: 'Tu cuenta' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tu cuenta' })).toBeVisible();
});

test('una propuesta se hace, se revisa y se aprueba en inglés', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/registro');
  await page.getByLabel('Name').fill('Zoe');
  await page.getByLabel('Email').fill('proposals@x.com');
  await page.getByLabel('Password').fill('a long password');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('button', { name: 'New project' }).click();
  await page.getByLabel('Name').fill('Store');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('button', { name: 'New diagram' }).click();
  await page.getByLabel('Name').fill('sales');
  await page.getByRole('radio', { name: 'MongoDB' }).check();
  await page.getByRole('button', { name: 'Create diagram' }).click();

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByText('Change approval', { exact: true }).click();
  await enIngles(page);
  await page.getByRole('button', { name: 'Require approval' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.getByRole('button', { name: 'New collection' }).first().click();
  await expect(page.getByText('The original did not change')).toBeVisible();
  await enIngles(page);
  await page.getByRole('button', { name: 'Got it' }).click();
  await page.getByRole('button', { name: /^Changes/ }).click();
  await enIngles(page);
  await page.getByRole('button', { name: 'Request review' }).click();
  await enIngles(page);
  await page.getByRole('dialog').getByLabel('Title').fill('First collection');
  await page.getByRole('dialog').getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('heading', { name: 'Awaiting approval' })).toBeVisible();
  await enIngles(page);
  await page.getByRole('link', { name: 'View the proposal' }).click();
  await expect(page.getByRole('heading', { name: 'First collection' })).toBeVisible();
  await enIngles(page);
  await page.getByLabel('Comment', { exact: true }).fill('Looks good');
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(page.getByText('Looks good')).toBeVisible();
  await enIngles(page);
  await page.getByRole('tab', { name: 'Script' }).click();
  await expect(page.getByText('NOT APPROVED')).toBeVisible();
  await enIngles(page);
  await page.getByRole('button', { name: 'Rehearse', exact: true }).click();
  await expect(page.locator('.ensayo')).toContainText('separate MongoDB');
  await enIngles(page);
  await page.getByRole('button', { name: 'Approve' }).click();
  await enIngles(page);
  await page.getByRole('link', { name: 'See the script' }).click();
  await enIngles(page);
  await page.getByRole('link', { name: 'Store' }).click();
  await enIngles(page);
  await page.getByText('Finished', { exact: true }).click();
  await expect(page.getByText('First collection')).toBeVisible();
  await enIngles(page);
});
