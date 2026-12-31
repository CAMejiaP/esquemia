import { expect, type Page, test } from '@playwright/test';
import { PUERTO_DEMO } from '../playwright.config.ts';

const DEMO = `http://localhost:${PUERTO_DEMO}/app/`;

/** Se pueden dejar fuera al compilar: ver paquetes/web/aparte/LEEME.md. */
const CON_MYSQL = process.env.MYSQL_EN_NAVEGADOR !== 'no';

const abrir = async (page: Page, motor: string) => {
  await page.goto(DEMO);
  await page.getByRole('link', { name: 'Proyecto de ejemplo' }).click();
  await page.getByRole('link', { name: `Tienda en ${motor}` }).click();
};

const escribir = async (page: Page, nombre: string, sql: string) => {
  await page.getByRole('button', { name: 'Nuevo procedimiento' }).click();
  const dialogo = page.getByRole('dialog');
  await dialogo.getByLabel('Nombre').fill(nombre);
  await dialogo.getByRole('button', { name: 'Crear' }).click();
  await page.getByRole('textbox', { name: 'Código' }).press('Control+a');
  await page.keyboard.insertText(sql);
};

const panel = (page: Page) => page.getByRole('region', { name: 'Ensayo', exact: true });

test('al elegir el motor se dice si el código se ejecuta o solo se revisa', async ({ page }) => {
  await page.goto(DEMO);
  await page.getByRole('link', { name: 'Proyecto de ejemplo' }).click();
  await page.getByRole('button', { name: 'Nuevo diagrama' }).click();
  const dialogo = page.getByRole('dialog');
  for (const motor of ['MySQL', 'MariaDB']) {
    const dice = CON_MYSQL ? 'Se ejecuta' : 'No se ejecuta aquí';
    await expect(dialogo.getByRole('radio', { name: `${motor} ${dice}` })).toBeAttached();
  }
  for (const motor of ['PostgreSQL', 'SQLite']) {
    await expect(dialogo.getByRole('radio', { name: `${motor} Se ejecuta` })).toBeAttached();
  }
  for (const motor of ['SQL Server', 'Oracle', 'MongoDB®']) {
    await expect(dialogo.getByRole('radio', { name: `${motor} Solo se revisa` })).toBeAttached();
  }
  await dialogo.getByText('SQL Server').click();
  await expect(dialogo.getByText(/no se ejecuta: antes de usarlo, pruébalo/)).toBeVisible();
});

for (const motor of [...(CON_MYSQL ? ['MySQL', 'MariaDB'] : []), 'PostgreSQL']) {
  test(`${motor} ejecuta el script completo en el navegador, y dice qué falla`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errores: string[] = [];
    page.on('pageerror', (e) => errores.push(e.message));
    await abrir(page, motor);
    await page.getByRole('button', { name: 'Script', exact: true }).click();
    await page.getByRole('button', { name: 'Ensayar', exact: true }).click();
    await expect(panel(page).getByRole('heading', { name: 'El script funciona' })).toBeVisible({
      timeout: 60_000,
    });
    await expect(panel(page).getByText('Quedó igual')).toBeVisible();

    // Los tres dejan crear este código, y falla al usarlo.
    await escribir(
      page,
      'malo',
      motor === 'PostgreSQL'
        ? 'CREATE PROCEDURE malo() LANGUAGE plpgsql AS $$\nBEGIN\n  PERFORM totall FROM pedido;\nEND;\n$$'
        : 'CREATE PROCEDURE malo()\nBEGIN\n  SELECT totall FROM pedido;\nEND',
    );
    await expect(panel(page).getByText(/El script cambió/)).toBeVisible();
    await page.getByRole('button', { name: 'Ensayar otra vez' }).click();
    await expect(panel(page).getByRole('alert')).toContainText('totall no existe', {
      timeout: 60_000,
    });
    await expect(panel(page).getByRole('button', { name: 'Abrir malo' })).toBeVisible();
    expect(errores).toEqual([]);
  });
}

test('sin MySQL ni MariaDB, no se reparten y se dice qué hacer', async ({ page, request }) => {
  test.skip(CON_MYSQL, 'Se compila con MYSQL_EN_NAVEGADOR=no');
  await abrir(page, 'MySQL');
  await page.getByRole('button', { name: 'Script', exact: true }).click();
  await page.getByRole('button', { name: 'Ensayar', exact: true }).click();
  await expect(panel(page).getByText(/MySQL no corre en un navegador/)).toBeVisible();
  await escribir(page, 'uno', 'CREATE PROCEDURE uno()\nBEGIN\n  SELECT 1;\nEND');
  await page.getByRole('button', { name: 'Probar', exact: true }).click();
  const probar = page.getByRole('region', { name: 'Probar', exact: true });
  await expect(probar.getByText(/MySQL no corre en un navegador/)).toBeVisible();
  for (const x of ['mysql-wasm-0.4.0/dist/mysqld.wasm', 'mariadb-wasm-0.1.2/mariadb.wasm']) {
    const r = await request.get(`${DEMO}motores/${x}`);
    expect(r.headers()['content-type'] ?? '').not.toContain('wasm');
  }
});

test('SQL Server se revisa sin ejecutarlo, y se dice', async ({ page }) => {
  await abrir(page, 'SQL Server');
  await escribir(
    page,
    'malo',
    'CREATE PROCEDURE malo AS\nBEGIN\n  SELECT totall FROM pedido;\nEND',
  );
  await expect(page.getByText('Línea 3: totall no existe')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Nombres y tipos: 1 por corregir')).toBeVisible();

  await page.getByRole('button', { name: 'Script', exact: true }).click();
  await page.getByRole('button', { name: 'Revisar', exact: true }).click();
  await expect(panel(page).getByText('Revisado, no ejecutado.')).toBeVisible();
  await expect(panel(page).getByRole('button', { name: 'malo, línea 3' })).toBeVisible();

  await page.getByRole('button', { name: 'Cambiar por total' }).click();
  await page.getByRole('button', { name: 'Revisar', exact: true }).click();
  await expect(panel(page).getByText('No se encontraron errores')).toBeVisible();
  await expect(panel(page).getByText('Lo que solo se sabe al ejecutar')).toBeVisible();
});
