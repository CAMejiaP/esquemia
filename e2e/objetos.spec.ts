import { expect, type Page, test } from '@playwright/test';

let visitas = 0;

async function abrir(page: Page, correo: string, motor: string) {
  await page.setExtraHTTPHeaders({ 'x-forwarded-for': `10.0.7.${++visitas}` });
  await page.goto('/registro');
  await page.getByLabel('Nombre').fill('Luis');
  await page.getByLabel('Correo').fill(correo);
  await page.getByLabel('Contraseña').fill('una clave larga');
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await page.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await page.getByLabel('Nombre').fill('Tienda');
  await page.getByRole('button', { name: 'Crear proyecto' }).click();
  await page.getByRole('button', { name: 'Nuevo diagrama' }).click();
  await page.getByLabel('Nombre').fill('Ventas');
  await page.getByRole('radio', { name: motor }).check();
  await page.getByRole('radio', { name: 'Tienda' }).check();
  await page.getByRole('button', { name: 'Crear diagrama' }).click();
}
const dialogo = (page: Page) => page.getByRole('dialog');
const vista = (page: Page, nombre: string) =>
  page.getByRole('group', { name: `Vista ${nombre}`, exact: true });
const script = async (page: Page) => {
  await page.getByRole('button', { name: 'Script', exact: true }).click();
  return page.locator('.salida pre');
};

test('una vista se arma eligiendo tablas y campos, y se termina a mano', async ({ page }) => {
  await abrir(page, 'vistas@x.com', 'MySQL');
  await page.getByRole('button', { name: 'Nuevo objeto' }).click();
  await dialogo(page).getByLabel('Nombre').fill('resumen');
  await dialogo(page).getByLabel('Lee de la tabla').selectOption('cliente');
  await dialogo(page).getByRole('button', { name: 'Crear' }).click();

  const consulta = dialogo(page).locator('pre');
  await dialogo(page)
    .getByLabel('Juntar con otra tabla')
    .selectOption({ label: 'pedido (cliente_id)' });
  await expect(consulta).toContainText('LEFT JOIN `pedido`');
  await dialogo(page)
    .getByRole('group', { name: 'pedido' })
    .getByRole('checkbox', { name: 'total' })
    .check();
  await dialogo(page).getByLabel('Qué muestra de total').selectOption('Sumar');
  await expect(consulta).toContainText('SUM(`pedido`.`total`) AS `total_total`');
  await expect(consulta).toContainText('GROUP BY');
  await page.keyboard.press('Escape');
  await expect(vista(page, 'resumen')).toContainText('total_total');

  await vista(page, 'resumen').dblclick();
  await dialogo(page).getByRole('button', { name: 'Escribirla a mano' }).click();
  const codigo = dialogo(page).getByRole('textbox', { name: 'Código' });
  await expect(codigo).toContainText('LEFT JOIN');
  await codigo.press('Control+End');
  await page.keyboard.type('; DROP TABLE cliente');
  await expect(dialogo(page)).toContainText('tiene otra sentencia');
  for (let i = 0; i < '; DROP TABLE cliente'.length; i++) await page.keyboard.press('Backspace');
  await expect(dialogo(page)).not.toContainText('tiene otra sentencia');
  await dialogo(page).getByLabel('Nombre').fill('por_cliente');
  await expect(codigo).toContainText('CREATE VIEW `por_cliente`');
  await dialogo(page).getByRole('button', { name: 'Cerrar' }).click();
  await expect(vista(page, 'por_cliente')).toContainText('Escrita a mano');
  await expect(await script(page)).toContainText('CREATE VIEW `por_cliente` AS');
});

test('un trigger nace escrito, y se guarda lo que se escribe en él', async ({ page }) => {
  await abrir(page, 'triggers@x.com', 'PostgreSQL');
  await page.getByRole('button', { name: 'Nuevo objeto' }).click();
  await page.getByText('Trigger', { exact: true }).click();
  await dialogo(page).getByLabel('Vigila la tabla').selectOption('pedido');
  await dialogo(page).getByRole('button', { name: 'Crear' }).click();
  const codigo = dialogo(page).getByRole('textbox', { name: 'Código' });
  await expect(codigo).toContainText('AFTER INSERT ON pedido');
  await codigo.press('Control+Home');
  await page.keyboard.type('-- Mío\n');
  await dialogo(page).getByRole('button', { name: 'Cerrar' }).click();
  await expect(page.locator('.editor-estado')).toHaveText('Guardado');
  await page.reload();
  await page
    .getByRole('complementary', { name: 'Estructura' })
    .getByRole('button', { name: 'trigger', exact: true })
    .click();
  await expect(codigo).toContainText('-- Mío');
  await dialogo(page).getByRole('button', { name: 'Borrar trigger' }).click();
  await expect(await script(page)).not.toContainText('AFTER INSERT');
});

test('lo que usa una tabla sigue sus nombres, y avisa si se borra', async ({ page }) => {
  await abrir(page, 'avisos@x.com', 'PostgreSQL');
  await page.getByRole('button', { name: 'Importar', exact: true }).click();
  await dialogo(page)
    .getByLabel('Script SQL')
    .fill('CREATE VIEW caros AS\nSELECT p.nombre\nFROM producto p\nWHERE p.precio > 100;');
  await expect(dialogo(page).getByRole('status')).toHaveText('1 vista');
  await dialogo(page).getByRole('button', { name: 'Importar', exact: true }).click();

  const panel = page.getByRole('complementary', { name: 'Estructura' });
  await panel.getByRole('button', { name: /^producto/ }).click();
  await panel.getByRole('button', { name: /^Atributos de precio/ }).click();
  // El quinto de la plantilla.
  await panel.getByLabel('Nombre del campo').nth(4).fill('valor');
  await page.keyboard.press('Tab');
  await panel.getByRole('button', { name: /caros Vista/ }).click();
  const codigo = dialogo(page).getByRole('textbox', { name: 'Código' });
  await expect(codigo).toContainText('p.valor > 100');
  await expect(dialogo(page)).toContainText('Usa producto.');
  await page.keyboard.press('Escape');

  await panel.getByRole('button', { name: 'Borrar campo' }).click();
  await expect(page.getByRole('alert')).toContainText('producto.valor todavía se usa en caros');
  await page.getByRole('button', { name: /^Problemas/ }).click();
  const problema = page.getByRole('listitem').filter({ hasText: 'producto no tiene valor' });
  await expect(problema).toContainText('en la línea 4');
  await problema.getByRole('button', { name: 'Ir' }).click();
  await expect(codigo).toBeFocused();
  await page.keyboard.press('Shift+End');
  await page.keyboard.insertText('WHERE p.nombre IS NOT NULL');
  await expect(dialogo(page)).not.toContainText('no tiene valor');
});

test('en MongoDB solo hay vistas, y se escriben con sus pasos', async ({ page }) => {
  await abrir(page, 'vistas-mongo@x.com', 'MongoDB');
  await page.getByRole('button', { name: 'Nueva vista' }).click();
  await dialogo(page).getByLabel('Nombre').fill('resumen');
  await dialogo(page).getByRole('button', { name: 'Crear' }).click();
  await expect(dialogo(page).locator('pre')).toContainText('$project');
  await dialogo(page).getByRole('button', { name: 'Escribirla a mano' }).click();
  const codigo = dialogo(page).getByRole('textbox', { name: 'Código' });
  await codigo.press('Control+a');
  await page.keyboard.insertText('[{ $match: process.exit() }]');
  await expect(dialogo(page)).toContainText('solo van datos, no código');
  await codigo.press('Control+a');
  await page.keyboard.insertText('[{ $match: { activo: true } }]');
  await dialogo(page).getByRole('button', { name: 'Cerrar' }).click();
  await expect(await script(page)).toContainText('db.createView("resumen"');
});

const importar = async (page: Page, sql: string) => {
  await page.getByRole('button', { name: 'Importar', exact: true }).click();
  await dialogo(page).getByLabel('Script SQL').fill(sql);
  await dialogo(page).getByRole('button', { name: 'Importar', exact: true }).click();
};
const estructura = (page: Page) => page.getByRole('complementary', { name: 'Estructura' });

test('PostgreSQL se prueba en el navegador: resultado, cambios, error y ciclo sin fin', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await abrir(page, 'probar-pg@x.com', 'PostgreSQL');
  await importar(
    page,
    `CREATE PROCEDURE subir(cual bigint) LANGUAGE plpgsql AS $$
BEGIN
  UPDATE producto SET precio = precio * 2 WHERE id = cual;
  RAISE NOTICE 'listo';
END $$;`,
  );
  await estructura(page).getByRole('button', { name: 'subir', exact: true }).click();
  await dialogo(page).getByRole('button', { name: 'Probar' }).click();
  const panel = dialogo(page).getByRole('region', { name: 'Probar' });
  const llamada = panel.getByLabel('Qué se ejecuta');
  await expect(llamada).toHaveValue('CALL subir(1);');
  await panel.getByRole('button', { name: 'Ejecutar' }).click();
  await expect(panel).toContainText('Funcionó', { timeout: 30_000 });
  await expect(panel).toContainText('listo');
  await expect(panel.locator('[data-marca="cambiada"]')).toContainText('10.5');

  // Las filas se cambian, y la prueba se guarda con el diagrama.
  await panel.getByLabel('precio de la fila 1').fill('4');
  await llamada.fill('CALL subir(1);\nSELECT 1/0;');
  await llamada.press('Control+Enter');
  await expect(panel.getByRole('alert')).toContainText('division by zero', { timeout: 30_000 });
  await expect(panel.locator('[data-marca="cambiada"]')).toContainText('8');
  await dialogo(page).getByRole('button', { name: 'Cerrar' }).click();
  await expect(page.locator('.editor-estado')).toHaveText('Guardado');
  await page.reload();
  await estructura(page).getByRole('button', { name: 'subir', exact: true }).click();
  await dialogo(page).getByRole('button', { name: 'Probar' }).click();
  await expect(llamada).toHaveValue(/1\/0/);

  await llamada.fill('DO $$ BEGIN LOOP END LOOP; END $$;');
  await panel.getByRole('button', { name: 'Ejecutar' }).click();
  await expect(panel.getByRole('alert')).toContainText('Se cortó a los 10 segundos', {
    timeout: 45_000,
  });
  await panel.getByRole('button', { name: 'Volver a la sugerida' }).click();
  await expect(llamada).toHaveValue('CALL subir(1);');
});

test('SQLite se prueba en el navegador', async ({ page }) => {
  await abrir(page, 'probar-sqlite@x.com', 'SQLite');
  await importar(
    page,
    'CREATE VIEW caros AS SELECT nombre, precio FROM producto WHERE precio > 15;',
  );
  await vista(page, 'caros').dblclick();
  await dialogo(page).getByRole('button', { name: 'Probar' }).click();
  const panel = dialogo(page).getByRole('region', { name: 'Probar' });
  await panel.getByRole('button', { name: 'Ejecutar' }).click();
  await expect(panel).toContainText('Funcionó', { timeout: 30_000 });
  await expect(panel.getByRole('row')).toContainText(['nombre', 'producto 2', 'producto 3']);
});

test('sin un motor de pruebas encendido, dice qué falta', async ({ page }) => {
  await abrir(page, 'probar-mysql@x.com', 'MySQL');
  await importar(page, 'CREATE VIEW caros AS SELECT nombre FROM producto;');
  await vista(page, 'caros').dblclick();
  await dialogo(page).getByRole('button', { name: 'Probar' }).click();
  await expect(dialogo(page)).toContainText('hace falta un MySQL aparte');
  await expect(dialogo(page).getByRole('link', { name: 'Cómo encenderlo' })).toHaveAttribute(
    'href',
    /instalacion\.md#probar-en-otros-motores$/,
  );
  await expect(dialogo(page).getByRole('button', { name: 'Ejecutar' })).toHaveCount(0);
});
