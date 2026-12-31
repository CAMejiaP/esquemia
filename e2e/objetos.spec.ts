import { expect, type Page, test } from '@playwright/test';
import { instalar, menu } from './ayuda.ts';

test.beforeAll(instalar);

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
const editor = (page: Page, nombre: string) =>
  page.getByRole('region', {
    name: new RegExp(`^(Vista|Función|Procedimiento|Trigger) ${nombre}$`),
  });
const estructura = (page: Page) => page.getByRole('complementary', { name: 'Estructura' });
const datos = (page: Page) => page.getByRole('complementary', { name: 'Detalles' });
const verDetalles = (page: Page) => page.getByRole('button', { name: 'Detalles' }).click();
const codigoDe = (page: Page) => page.getByRole('textbox', { name: 'Código' });
const volver = (page: Page) => page.getByRole('button', { name: 'Diagrama', exact: true }).click();
const crear = async (page: Page, clase: string, nombre: string) => {
  await page.getByRole('button', { name: new RegExp(`^Nuev[ao] ${clase}$`, 'i') }).click();
  await dialogo(page).getByLabel('Nombre').fill(nombre);
  await dialogo(page).getByRole('button', { name: 'Crear' }).click();
  await expect(codigoDe(page)).toBeFocused();
};
const script = async (page: Page) => {
  await page.getByRole('button', { name: 'Script', exact: true }).click();
  return page.locator('.salida pre');
};

test('una vista se arma eligiendo tablas y campos, y se termina a mano', async ({ page }) => {
  await abrir(page, 'vistas@x.com', 'MySQL');
  await crear(page, 'Vista', 'resumen');
  const codigo = codigoDe(page);
  await datos(page).getByLabel('Lee de la tabla').selectOption('cliente');
  await datos(page)
    .getByLabel('Juntar con otra tabla')
    .selectOption({ label: 'pedido (cliente_id)' });
  await expect(codigo).toContainText('LEFT JOIN `pedido`');
  const abierta = editor(page, 'resumen');
  await abierta
    .getByRole('group', { name: 'pedido' })
    .getByRole('checkbox', { name: 'total' })
    .check();
  await abierta.getByLabel('Qué muestra de total').selectOption('Sumar');
  await expect(codigo).toContainText('SUM(`pedido`.`total`) AS `total_total`');
  await expect(codigo).toContainText('GROUP BY');

  // No sale en el diagrama: está a la izquierda.
  await volver(page);
  await expect(page.locator('.react-flow__node')).toHaveCount(8);
  await expect(page.getByRole('group', { name: /^Vista/ })).toHaveCount(0);
  await estructura(page).getByRole('button', { name: 'resumen', exact: true }).click();

  // Escribir en la consulta la suelta, y sus tablas se siguen cambiando al lado.
  await codigo.press('Control+End');
  await page.keyboard.type('; DROP TABLE cliente');
  await expect(abierta).toContainText('tiene otra sentencia');
  for (let i = 0; i < '; DROP TABLE cliente'.length; i++) await page.keyboard.press('Backspace');
  await expect(abierta).not.toContainText('tiene otra sentencia');
  await expect(abierta.getByRole('checkbox')).toHaveCount(0);
  await datos(page).getByRole('button', { name: 'Quitar pedido' }).click();
  await expect(codigo).not.toContainText('LEFT JOIN');
  await datos(page).getByLabel('Nombre', { exact: true }).fill('por_cliente');
  await expect(codigo).toContainText('CREATE VIEW `por_cliente`');
  await volver(page);
  await expect(await script(page)).toContainText('CREATE VIEW `por_cliente` AS');
});

test('los parámetros se ponen y se quitan al lado del código', async ({ page }) => {
  await abrir(page, 'parametros@x.com', 'PostgreSQL');
  await crear(page, 'Función', 'gastado');
  const codigo = codigoDe(page);
  await datos(page).getByRole('button', { name: 'Agregar parámetro' }).click();
  const nombre = datos(page).getByLabel('Nombre del parámetro');
  await expect(nombre).toBeFocused();
  await page.keyboard.type('p_cliente');
  await datos(page).getByLabel('Tipo del parámetro').fill('integer');
  await datos(page).getByLabel('Devuelve').fill('numeric(12,2)');
  await expect(codigo).toContainText('gastado(p_cliente integer)');
  await expect(codigo).toContainText('RETURNS numeric(12,2)');

  // Lo que todavía no es un tipo no llega al código.
  await datos(page).getByLabel('Tipo del parámetro').fill('integer) RETURNS (');
  await expect(datos(page).getByLabel('Tipo del parámetro')).toHaveAttribute('aria-invalid');
  await expect(codigo).toContainText('gastado(p_cliente integer)');
  await nombre.focus();
  await expect(datos(page).getByLabel('Tipo del parámetro')).toHaveValue('integer');

  // Y al revés: lo que se escribe en el código se ve en los datos.
  await codigo.press('Control+a');
  await page.keyboard.insertText(
    'CREATE FUNCTION gastado(p_cliente integer, p_desde date) RETURNS numeric\nLANGUAGE plpgsql AS $$\nBEGIN\n  RETURN (SELECT SUM(total) FROM pedido WHERE cliente_id = p_cliente);\nEND\n$$',
  );
  await expect(nombre).toHaveCount(2);
  await expect(nombre.nth(1)).toHaveValue('p_desde');
  await datos(page).getByRole('button', { name: 'Quitar el parámetro p_desde' }).click();
  await expect(codigo).toContainText('gastado(p_cliente integer) RETURNS');
  // Con otro nombre, también cambia donde se usa.
  await nombre.fill('p_quien');
  await nombre.press('Enter');
  await expect(codigo).toContainText('WHERE cliente_id = p_quien)');
});

test('las sugerencias salen de las tablas de la consulta y del motor', async ({ page }) => {
  await abrir(page, 'sugerencias@x.com', 'PostgreSQL');
  await crear(page, 'Procedimiento', 'cobrar');
  const codigo = codigoDe(page);
  const lista = page.getByRole('listbox');
  /** Lo primero que se ofrece, y lo acepta. Recién abierta, la lista no hace caso todavía. */
  const aceptar = async (primera: string, tecla: string) => {
    await expect(lista.getByRole('option').first()).toContainText(primera);
    await page.waitForTimeout(150);
    await page.keyboard.press(tecla);
  };
  // Dentro del cuerpo entre $$, y antes de la primera letra.
  await page.keyboard.type('UPDATE ');
  await expect(lista.getByRole('option').first()).toBeVisible();
  await page.keyboard.type('ped');
  await aceptar('pedido', 'Tab');
  await page.keyboard.type(' SET ');
  await expect(lista).toContainText('direccion_envio');
  // Solo los campos de esa tabla.
  await expect(lista).not.toContainText('existencias');
  await page.keyboard.type('esta');
  await aceptar('estado', 'Enter');
  await expect(codigo).toContainText('UPDATE pedido SET estado');
  await page.keyboard.type(' = NULL WHE');
  await aceptar('WHERE', 'Tab');
  await page.keyboard.type(' ');
  await expect(lista).toBeVisible();
  // Escape cierra la lista, y no el editor. Un campo de la izquierda se escribe donde está el cursor.
  await page.keyboard.press('Escape');
  await expect(lista).toHaveCount(0);
  await estructura(page)
    .getByRole('button', { name: /^cliente_id/ })
    .click();
  await expect(codigo).toContainText('WHERE cliente_id');
  // Con una palabra completa, Enter es un salto de línea.
  await page.keyboard.type(' = 1;');
  await page.keyboard.press('Enter');
  await page.keyboard.type('END');
  await page.keyboard.press('Enter');
  await page.keyboard.type('-- fin');
  await expect(codigo).toContainText(/END\s*-- fin/);
});

test('un trigger nace escrito, y su tabla y sus eventos se cambian al lado', async ({ page }) => {
  await abrir(page, 'triggers@x.com', 'PostgreSQL');
  await crear(page, 'Trigger', 'al_vender');
  const codigo = codigoDe(page);
  await datos(page).getByLabel('Vigila la tabla').selectOption('pedido');
  await expect(codigo).toContainText('AFTER INSERT ON pedido');
  await datos(page).getByLabel('Se ejecuta').selectOption('BEFORE');
  await datos(page)
    .getByRole('checkbox', { name: /DELETE/ })
    .check();
  await expect(codigo).toContainText('BEFORE INSERT OR DELETE ON pedido');
  await expect(codigo).toContainText('RETURN COALESCE(NEW, OLD)');
  await codigo.press('Control+Home');
  await page.keyboard.insertText('-- Mío\n');
  await volver(page);
  await expect(page.getByRole('status')).toHaveText('Guardado');
  await page.reload();
  await estructura(page).getByRole('button', { name: 'al_vender', exact: true }).click();
  await expect(codigo).toContainText('-- Mío');
  await verDetalles(page);
  await datos(page).getByRole('button', { name: 'Borrar trigger' }).click();
  await expect(codigo).toHaveCount(0);
  await expect(await script(page)).not.toContainText('INSERT OR DELETE');
});

test('lo que usa una tabla sigue sus nombres, y avisa si se borra', async ({ page }) => {
  await abrir(page, 'avisos@x.com', 'PostgreSQL');
  await menu(page, 'Importar un script SQL');
  await dialogo(page)
    .getByLabel('Script SQL')
    .fill('CREATE VIEW caros AS\nSELECT p.nombre\nFROM producto p\nWHERE p.precio > 100;');
  await expect(dialogo(page).getByRole('status')).toHaveText('1 vista');
  await dialogo(page).getByRole('button', { name: 'Importar', exact: true }).click();

  const panel = estructura(page);
  await panel.getByRole('button', { name: /^producto/ }).click();
  await panel.getByRole('button', { name: /^Atributos de precio/ }).click();
  // El quinto de la plantilla.
  await panel.getByLabel('Nombre del campo').nth(4).fill('valor');
  await page.keyboard.press('Tab');
  await panel.getByRole('button', { name: /caros Vista/ }).click();
  const codigo = codigoDe(page);
  await expect(codigo).toContainText('p.valor > 100');
  // La tabla que usa la consulta se abre sola a la izquierda.
  await expect(panel.getByRole('button', { name: /^producto/ })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await volver(page);

  await panel.getByRole('button', { name: /^producto/ }).click();
  await panel.getByRole('button', { name: /^Atributos de valor/ }).click();
  await panel.getByRole('button', { name: 'Borrar campo' }).click();
  await expect(page.getByRole('alert')).toContainText('producto.valor todavía se usa en caros');
  await page.getByRole('button', { name: /^\d+ (error|aviso)/ }).click();
  const problema = page.getByRole('listitem').filter({ hasText: 'producto no tiene valor' });
  await expect(problema).toContainText('en la línea 4');
  await problema.getByRole('button', { name: /no tiene valor/ }).click();
  await expect(codigo).toBeFocused();
  await page.keyboard.press('Shift+End');
  await page.keyboard.insertText('WHERE p.nombre IS NOT NULL');
  await expect(editor(page, 'caros')).not.toContainText('no tiene valor');
});

test('en MongoDB solo hay vistas, y se escriben con sus pasos', async ({ page }) => {
  await abrir(page, 'vistas-mongo@x.com', 'MongoDB');
  await page.getByRole('button', { name: 'Nueva vista' }).click();
  await dialogo(page).getByLabel('Nombre').fill('resumen');
  await dialogo(page).getByRole('button', { name: 'Crear' }).click();
  const codigo = codigoDe(page);
  await expect(codigo).toContainText('$project');
  await codigo.press('Control+a');
  await page.keyboard.insertText('[{ $match: process.exit() }]');
  await expect(editor(page, 'resumen')).toContainText('solo van datos, no código');
  await codigo.press('Control+a');
  await page.keyboard.insertText('[{ $match: { activo: true } }]');
  await datos(page).getByLabel('Lee de la colección').selectOption('producto');
  await volver(page);
  await expect(await script(page)).toContainText('db.createView("resumen", "producto"');
});

const importar = async (page: Page, sql: string) => {
  await menu(page, 'Importar un script SQL');
  await dialogo(page).getByLabel('Script SQL').fill(sql);
  await dialogo(page).getByRole('button', { name: 'Importar', exact: true }).click();
};
const probar = async (page: Page) => {
  await page.getByRole('button', { name: 'Probar', exact: true }).click();
  return page.getByRole('region', { name: 'Probar', exact: true });
};

test('un error dice qué pasó, en qué línea y cómo se arregla', async ({ page }) => {
  await abrir(page, 'errores@x.com', 'SQLite');
  await importar(
    page,
    'CREATE VIEW caros AS\nSELECT p.nombre\nFROM producto p\nWHERE p.presio > 15;',
  );
  await estructura(page).getByRole('button', { name: 'caros', exact: true }).click();
  const panel = await probar(page);
  await panel.getByRole('button', { name: 'Ejecutar' }).click();
  const fallo = panel.getByRole('alert');
  await expect(fallo).toContainText('producto no tiene el campo presio', { timeout: 30_000 });
  await expect(fallo).toContainText('línea 4');
  await expect(fallo).toContainText('SQLite dijo: no such column: p.presio');
  await expect(page.locator('.codigo-mala')).toHaveCount(1);
  await fallo.getByRole('button', { name: 'Cambiar por precio' }).click();
  await expect(codigoDe(page)).toContainText('p.precio > 15');
  await expect(page.locator('.codigo-mala')).toHaveCount(0);
  await panel.getByRole('button', { name: 'Ejecutar' }).click();
  await expect(panel).toContainText('Funcionó', { timeout: 30_000 });
});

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
  const panel = await probar(page);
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
  await volver(page);
  await expect(page.getByRole('status')).toHaveText('Guardado');
  await page.reload();
  await estructura(page).getByRole('button', { name: 'subir', exact: true }).click();
  await probar(page);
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
  await estructura(page).getByRole('button', { name: 'caros', exact: true }).click();
  const panel = await probar(page);
  await panel.getByRole('button', { name: 'Ejecutar' }).click();
  await expect(panel).toContainText('Funcionó', { timeout: 30_000 });
  await expect(panel.getByRole('row')).toContainText(['nombre', 'producto 2', 'producto 3']);
});

test('sin un motor de pruebas encendido, dice qué falta', async ({ page }) => {
  await abrir(page, 'probar-oracle@x.com', 'Oracle');
  await importar(page, 'CREATE VIEW caros AS SELECT nombre FROM producto;');
  await estructura(page).getByRole('button', { name: 'caros', exact: true }).click();
  const panel = await probar(page);
  await expect(panel).toContainText('hace falta un Oracle aparte');
  await expect(panel.getByRole('link', { name: 'Cómo encenderlo' })).toHaveAttribute(
    'href',
    /instalacion\.md#probar-en-otros-motores$/,
  );
  await expect(panel.getByRole('button', { name: 'Ejecutar' })).toHaveCount(0);
});

test('en un diagrama con aprobación, lo escrito en el código sigue en la propuesta', async ({
  page,
}) => {
  const fallos: string[] = [];
  page.on('pageerror', (e) => fallos.push(e.message));
  await abrir(page, 'con-escudo@x.com', 'PostgreSQL');
  await crear(page, 'Función', 'gastado');
  await expect(page.getByRole('status').first()).toHaveText(/^Guardado/);
  await volver(page);
  await menu(page, 'Aprobación de cambios');
  await dialogo(page).getByRole('button', { name: 'Pedir aprobación' }).click();
  await expect(dialogo(page)).toBeHidden();

  await estructura(page).getByRole('button', { name: 'gastado' }).click();
  await expect(codigoDe(page)).toBeFocused();
  await page.keyboard.press('Control+End');
  const escrito = '-- uno dos tres cuatro cinco seis siete ocho nueve diez once doce';
  await page.keyboard.press('Enter');
  await page.keyboard.type(escrito, { delay: 25 });
  // La copia se hizo mientras se escribía: ni se cierra el editor ni se pierde una letra.
  await expect(page.getByRole('region', { name: 'Tu propuesta' })).toBeVisible();
  await expect(codigoDe(page)).toBeFocused();
  await expect(codigoDe(page)).toContainText(escrito);
  await datos(page).getByRole('button', { name: 'Agregar parámetro' }).click();
  await page.keyboard.type('p_cliente');
  await page.keyboard.press('Enter');
  await expect(codigoDe(page)).toContainText('gastado(p_cliente ');
  await expect(page.getByRole('status').first()).toHaveText('Guardado en tu copia');

  // El original se ve como estaba, sin poder tocarlo.
  await page.getByRole('button', { name: 'Entendido' }).click();
  await page.getByText('Original', { exact: true }).click();
  await expect(codigoDe(page)).not.toContainText('uno dos');
  await expect(codigoDe(page)).not.toContainText('p_cliente');
  await expect(datos(page).getByRole('button', { name: 'Agregar parámetro' })).toHaveCount(0);
  expect(fallos).toEqual([]);
});

test('los objetos se abren en pestañas, y el diagrama sigue siendo la primera', async ({
  page,
}) => {
  await abrir(page, 'pestanas@x.com', 'PostgreSQL');
  for (const nombre of ['uno', 'dos', 'tres']) await crear(page, 'Función', nombre);
  const pestanas = page.getByRole('navigation', { name: 'Abierto' }).getByRole('listitem');
  await expect(pestanas).toHaveText(['Diagrama', 'uno', 'dos', 'tres']);
  // Cerrar una que no se ve no mueve de sitio; cerrar la que se ve lleva a la de al lado.
  await page.getByRole('button', { name: 'Cerrar uno' }).click();
  await expect(editor(page, 'tres')).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar tres' }).click();
  await expect(editor(page, 'dos')).toBeVisible();
  await datos(page).getByRole('button', { name: 'Borrar función' }).click();
  await expect(pestanas).toHaveText(['Diagrama']);
  await expect(page.locator('.editor-lienzo')).toBeVisible();

  // El zoom está abajo, y «Ver todo» vuelve a encuadrar.
  const zoom = page.getByRole('group', { name: 'Zoom' });
  const todo = await zoom.getByRole('button', { name: 'Ver todo' }).textContent();
  await zoom.getByRole('button', { name: 'Acercar' }).click();
  await expect(zoom.getByRole('button', { name: 'Ver todo' })).not.toHaveText(todo ?? '');
  await zoom.getByRole('button', { name: 'Ver todo' }).click();
  await expect(zoom.getByRole('button', { name: 'Ver todo' })).toHaveText(todo ?? '');
});
