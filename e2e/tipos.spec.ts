import { expect, type Page, test } from '@playwright/test';
import { instalar, menu } from './ayuda.ts';

test.beforeAll(instalar);

let visitas = 0;

test.use({ colorScheme: 'dark', viewport: { width: 1360, height: 860 } });

async function abrir(page: Page, correo: string, motor = 'PostgreSQL') {
  await page.setExtraHTTPHeaders({ 'x-forwarded-for': `10.4.0.${++visitas}` });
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
  await page.getByRole('button', { name: 'Crear diagrama' }).click();
  await expect(page.getByRole('heading', { name: 'Ventas', exact: true })).toBeVisible();
}

async function importar(page: Page, sql: string, esLaBase = false) {
  await menu(page, 'Importar un script SQL');
  await page.getByRole('textbox', { name: 'Script SQL' }).fill(sql);
  if (esLaBase) await page.getByRole('checkbox', { name: /Es la base que ya tengo/ }).check();
  await page.getByRole('dialog').getByRole('button', { name: 'Importar', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

const estructura = (page: Page) => page.getByRole('complementary', { name: 'Estructura' });
const fila = (page: Page, nombre: string) =>
  estructura(page)
    .locator('.fila-tabla')
    .filter({ has: page.locator('code', { hasText: new RegExp(`^${nombre}$`) }) });
const nodo = (page: Page, nombre: string) =>
  page.locator('.react-flow__node').filter({
    has: page.locator('.nodo-titulo', { hasText: new RegExp(`^${nombre}$`) }),
  });
const script = (page: Page) => page.locator('.salida pre');
const crearTipo = async (page: Page, clase: RegExp) => {
  await estructura(page).getByRole('button', { name: 'Nuevo tipo' }).click();
  await estructura(page).getByRole('button', { name: clase }).click();
  await expect(estructura(page).getByLabel('Nombre del tipo')).toBeFocused();
};
const foto = async (page: Page, nombre: string) => {
  if (process.env.CAPTURAS)
    await page.screenshot({ path: `${process.env.CAPTURAS}/tipos-${nombre}.png` });
};

test('un tipo se crea una vez, lo usan varios campos y el script lo escribe', async ({ page }) => {
  const fallos: string[] = [];
  page.on('pageerror', (e) => fallos.push(e.message));
  await abrir(page, 'tipos@x.com');
  await importar(
    page,
    'CREATE TABLE cliente (id integer PRIMARY KEY, correo text); CREATE TABLE pedido (id integer PRIMARY KEY, estado text);',
  );
  const panel = estructura(page);

  await crearTipo(page, /^Lista de valores/);
  await page.keyboard.type('estado_pedido');
  await panel.getByLabel('Valores permitidos, uno por línea').fill('nuevo\npagado');
  await crearTipo(page, /^Tipo con regla/);
  await page.keyboard.type('correo_valido');
  await panel.getByLabel('Regla que debe cumplir').fill("VALUE LIKE '%@%'");
  await crearTipo(page, /^Grupo de campos/);
  await page.keyboard.type('direccion');
  await panel.getByLabel('Nombre del campo').fill('estado_envio');
  await panel.getByLabel('Tipo de estado_envio').selectOption({ label: 'estado_pedido' });

  // Se elige como cualquier otro tipo, y la tabla lo dice por su nombre.
  await fila(page, 'pedido').click();
  await panel
    .getByLabel('Tipo de estado', { exact: true })
    .selectOption({ label: 'estado_pedido' });
  await fila(page, 'cliente').click();
  await panel
    .getByLabel('Tipo de correo', { exact: true })
    .selectOption({ label: 'correo_valido' });
  await expect(nodo(page, 'cliente')).toContainText('correo_valido');

  // Desde el tipo se ve quién lo usa. Mientras alguien lo use, no se borra.
  await fila(page, 'estado_pedido').click();
  await expect(panel.getByText('Lo usan (2)')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Borrar tipo' })).toBeDisabled();
  await foto(page, 'lista');

  await page.getByRole('button', { name: 'Script', exact: true }).click();
  for (const parte of [
    "CREATE TYPE estado_pedido AS ENUM ('nuevo', 'pagado');",
    'CREATE DOMAIN correo_valido AS text',
    'CREATE TYPE direccion AS (',
    'estado estado_pedido',
    'correo correo_valido',
  ])
    await expect(script(page)).toContainText(parte);
  await expect(page.locator('.react-flow__node')).toHaveCount(2);
  expect(fallos).toEqual([]);
});

test('una tabla hereda de otra, y lo heredado se cambia en la madre', async ({ page }) => {
  await abrir(page, 'hereda@x.com');
  await importar(
    page,
    `CREATE TABLE persona (id integer PRIMARY KEY, nombre text NOT NULL);
     CREATE TABLE empleado (puesto text);
     CREATE TABLE tarea (id integer PRIMARY KEY, empleado_id integer DEFAULT 1);`,
  );
  const panel = estructura(page);
  await fila(page, 'empleado').click();
  await panel.getByLabel('Hereda de').selectOption({ label: 'persona' });
  await expect(panel.getByRole('heading', { name: 'Campos que recibe de persona' })).toBeVisible();
  await expect(nodo(page, 'empleado').locator('[data-heredado]')).toHaveCount(2);
  await expect(page.locator('.herencias path[stroke-dasharray]')).toHaveCount(1);
  await foto(page, 'hereda');

  // La madre no puede heredar de su hija.
  await fila(page, 'persona').click();
  await expect(panel.getByLabel('Hereda de').locator('option')).toHaveText(['Ninguna', 'tarea']);
  await panel.getByLabel('Nombre del campo').last().fill('nombre_completo');
  await expect(nodo(page, 'empleado')).toContainText('nombre_completo');

  await page.getByRole('button', { name: 'Script', exact: true }).click();
  await expect(script(page)).toContainText('INHERITS (persona)');

  await fila(page, 'empleado').click();
  await panel.getByRole('button', { name: 'Dejar de heredar de persona' }).click();
  await expect(nodo(page, 'empleado').locator('[data-heredado]')).toHaveCount(0);
  await expect(script(page)).not.toContainText('INHERITS');
});

test('los cambios de una base con tipos, herencia y extensiones se ensayan', async ({ page }) => {
  test.setTimeout(120_000);
  const fallos: string[] = [];
  page.on('pageerror', (e) => fallos.push(e.message));
  page.on('console', (m) => m.type() === 'error' && fallos.push(m.text()));
  await abrir(page, 'ensaya-tipos@x.com');
  await importar(
    page,
    `CREATE EXTENSION IF NOT EXISTS citext;
     CREATE EXTENSION IF NOT EXISTS vector;
     CREATE TYPE estado AS ENUM ('nuevo', 'pagado');
     CREATE TABLE persona (id integer PRIMARY KEY, correo citext, huella vector(3), estado estado);
     CREATE TABLE cliente (limite integer, PRIMARY KEY (id)) INHERITS (persona);`,
    true,
  );
  const panel = estructura(page);
  await fila(page, 'estado').click();
  await panel.getByLabel('Valores permitidos, uno por línea').fill('nuevo\npagado\nenviado');
  await fila(page, 'persona').click();
  await panel.getByRole('button', { name: 'Agregar campo' }).click();
  await page.keyboard.type('telefono');
  await page.keyboard.press('Tab');
  await page.getByRole('button', { name: 'Script', exact: true }).click();
  await page.getByRole('radio', { name: 'Solo los cambios' }).check();
  await expect(script(page)).toContainText("ADD VALUE IF NOT EXISTS 'enviado'");
  await page.getByRole('button', { name: 'Ensayar', exact: true }).click();
  await expect(page.locator('.ensayo')).toContainText('Funciona', {
    timeout: 90_000,
  });
  await foto(page, 'ensayo');
  expect(fallos).toEqual([]);

  // En un teléfono nada se sale de la pantalla.
  await page.setViewportSize({ width: 390, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('los demás motores no tienen tipos propios ni herencia', async ({ page }) => {
  await abrir(page, 'sin-tipos@x.com', 'MySQL');
  await importar(page, 'CREATE TABLE a (id INT PRIMARY KEY); CREATE TABLE b (id INT PRIMARY KEY);');
  await fila(page, 'a').click();
  await expect(estructura(page).getByRole('button', { name: 'Nuevo tipo' })).toHaveCount(0);
  await expect(estructura(page).getByText('Hereda de')).toHaveCount(0);
});
