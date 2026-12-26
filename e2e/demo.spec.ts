import { expect, type Page, test } from '@playwright/test';
import { PUERTO_DEMO } from '../playwright.config.ts';
import { crearTienda } from './ayuda-sqlite.ts';
import { enIngles } from './ingles.ts';

const DEMO = `http://localhost:${PUERTO_DEMO}/demo/`;
const guardado = (page: Page) =>
  expect(page.getByRole('status')).toHaveText('Guardado en este navegador');
const tabla = (page: Page, nombre: string) =>
  page.getByRole('group', { name: `Tabla ${nombre}`, exact: true });

test('la demo funciona sin servidor y guarda en el navegador', async ({ page }) => {
  const peticiones: string[] = [];
  const errores: string[] = [];
  page.on('request', (r) => peticiones.push(r.url()));
  page.on('pageerror', (e) => errores.push(e.message));
  await page.goto(DEMO);
  await expect(page.getByText('Versión de prueba.')).toBeVisible();

  // Trae la misma tienda en cada motor, y nada de lo que pide un servidor.
  await page.getByRole('link', { name: 'Proyecto de ejemplo' }).click();
  await expect(page.getByRole('link', { name: /^Tienda en/ })).toHaveText([
    'Tienda en MySQL',
    'Tienda en MariaDB',
    'Tienda en PostgreSQL',
    'Tienda en SQL Server',
    'Tienda en Oracle',
    'Tienda en SQLite',
    'Tienda en MongoDB',
  ]);
  await expect(page.getByRole('button', { name: 'Compartir' })).toHaveCount(0);
  await page.goto(`${DEMO}#/perfil`);
  await expect(page.getByRole('heading', { name: 'Proyectos', exact: true })).toBeVisible();

  await page.goto(`${DEMO}#/restablecer`);
  await expect(page.getByRole('heading', { name: 'Proyectos', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await page.getByRole('button', { name: 'Crear proyecto' }).click();
  await expect(page.getByLabel('Nombre')).toHaveAccessibleDescription(/Escribe un nombre/);
  await page.getByLabel('Nombre').fill('Escuela');
  await page.getByRole('button', { name: 'Crear proyecto' }).click();
  await page.getByRole('button', { name: 'Nuevo diagrama' }).click();
  await page.getByLabel('Nombre').fill('Cursos');
  await page.getByRole('button', { name: 'Crear diagrama' }).click();

  await page.getByRole('button', { name: 'Importar', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Script SQL' })
    .fill(
      'CREATE TABLE curso (id INT PRIMARY KEY); CREATE TABLE nota (id INT PRIMARY KEY, curso_id INT, FOREIGN KEY (curso_id) REFERENCES curso (id));',
    );
  await page.getByRole('dialog').getByRole('button', { name: 'Importar', exact: true }).click();
  await expect(tabla(page, 'nota')).toBeVisible();
  await guardado(page);

  await page.reload();
  await expect(tabla(page, 'curso')).toBeVisible();
  const descarga = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Script', exact: true }).click();
  await page.getByRole('button', { name: /Descargar/ }).click();
  expect((await descarga).suggestedFilename()).toMatch(/\.sql$/);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Documentar' }).click();
  const documento = page.waitForEvent('download');
  await page.getByRole('dialog').getByRole('button', { name: 'Descargar Markdown' }).click();
  expect((await documento).suggestedFilename()).toBe('Cursos.md');

  // Nada salió hacia un servidor de Esquemia ni de nadie más.
  expect(peticiones.filter((u) => !u.startsWith(DEMO) && !/^(blob|data):/.test(u))).toEqual([]);
  expect(peticiones.filter((u) => u.includes('/api/'))).toEqual([]);
  expect(errores).toEqual([]);
});

test('la demo tiene historial y se pone al día entre pestañas', async ({ page, context }) => {
  await page.goto(DEMO);
  await page.getByRole('link', { name: 'Proyecto de ejemplo' }).click();
  await page.getByRole('link', { name: 'Tienda en MySQL' }).click();
  await expect(tabla(page, 'producto')).toBeVisible();
  const otra = await context.newPage();
  await otra.goto(page.url());
  await expect(tabla(otra, 'producto')).toBeVisible();

  // Quitar casi todo deja a salvo lo que había.
  await page.getByRole('button', { name: 'Importar', exact: true }).click();
  const importar = page.getByRole('dialog');
  await importar.getByRole('textbox', { name: 'Script SQL' }).fill('CREATE TABLE sola (id INT);');
  await importar.getByRole('radio', { name: 'Reemplazar todo el diagrama' }).check();
  await importar.getByRole('button', { name: 'Importar', exact: true }).click();
  await expect(tabla(page, 'producto')).toHaveCount(0);
  await guardado(page);
  await otra.bringToFront();
  await otra.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(tabla(otra, 'producto')).toHaveCount(0);

  await page.bringToFront();
  await page.getByRole('button', { name: 'Historial' }).click();
  await expect(page.getByRole('list', { name: 'Versiones' }).getByRole('listitem')).toHaveCount(2);
  await page.getByRole('list', { name: 'Versiones' }).getByRole('button').last().click();
  await page.getByRole('button', { name: 'Volver a esta versión' }).click();
  await expect(tabla(page, 'producto')).toBeVisible();
  await guardado(page);

  await page.getByRole('link', { name: 'Proyecto de ejemplo' }).click();
  await page.getByRole('button', { name: 'Borrar proyecto' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Borrar proyecto' }).click();
  await expect(page.getByText('Todavía no tienes proyectos')).toBeVisible();
  // El ejemplo no vuelve a aparecer.
  await page.reload();
  await expect(page.getByText('Todavía no tienes proyectos')).toBeVisible();
});

test('la demo se usa en inglés', async ({ browser }) => {
  const contexto = await browser.newContext({ locale: 'en' });
  const page = await contexto.newPage();
  await page.goto(DEMO);
  await expect(page.getByText('Trial version.')).toBeVisible();
  await enIngles(page);
  await page.getByRole('link', { name: 'Sample project' }).click();
  await expect(page.getByRole('button', { name: 'New diagram' })).toBeVisible();
  await enIngles(page);
  await page.goto(DEMO);
  await page.getByRole('link', { name: 'Sample project' }).click();
  await page.getByRole('link', { name: 'Store in MySQL' }).click();
  await expect(page.getByRole('status')).toHaveText('Saved in this browser');
  await enIngles(page);
  await page.goto(DEMO);
  await page.getByRole('combobox', { name: 'Language' }).selectOption('es');
  await expect(page.getByText('Versión de prueba.')).toBeVisible();
  await contexto.close();
});

test('la demo dice qué pasa cuando el navegador no la deja guardar', async ({ page, context }) => {
  await page.goto(DEMO);
  await page.getByRole('link', { name: 'Proyecto de ejemplo' }).click();
  await page.getByRole('link', { name: 'Tienda en MySQL' }).click();
  await guardado(page);
  // Lo que hace un navegador lleno: cancela la transacción a la mitad.
  await page.evaluate(() => {
    const guardar = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...datos) {
      const { transaction } = this;
      const peticion = guardar.apply(this, datos);
      Object.defineProperty(transaction, 'error', {
        value: new DOMException('', 'QuotaExceededError'),
      });
      transaction.abort();
      return peticion;
    };
    Object.assign(window, {
      hacerEspacio: () => {
        IDBObjectStore.prototype.put = guardar;
      },
    });
  });
  await page.getByRole('button', { name: 'Nueva tabla' }).click();
  await expect(page.getByText(/No queda espacio en este navegador/)).toBeVisible();
  await page.evaluate(() => (window as unknown as { hacerEspacio(): void }).hacerEspacio());
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await guardado(page);
  await page.reload();
  await expect(page.locator('.nodo')).toHaveCount(7);

  const bloqueada = await context.newPage();
  await bloqueada.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { value: undefined });
  });
  await bloqueada.goto(DEMO);
  await expect(bloqueada.getByText(/no deja guardar datos/)).toBeVisible();
});

test('la demo lee un archivo de SQLite, y lo recuerda', async ({ page }) => {
  const peticiones: string[] = [];
  await page.goto(DEMO);
  await page.getByRole('link', { name: 'Proyecto de ejemplo' }).click();
  await page.getByRole('link', { name: 'Tienda en SQLite' }).click();
  page.on('request', (r) => peticiones.push(r.url()));
  await page.getByRole('button', { name: 'Base real' }).click();
  await page.getByLabel('Archivo de la base').setInputFiles(crearTienda());
  await expect(page.getByRole('dialog')).toContainText('Está en el diagrama y no en la base');
  await page.getByRole('button', { name: 'Dejar el diagrama como está' }).click();
  await page.getByRole('button', { name: 'Script', exact: true }).click();
  const script = page.locator('.salida pre');
  await expect(script).toContainText('Cambios para tienda.db');
  await page.reload();
  await page.getByRole('button', { name: 'Script', exact: true }).click();
  await page.getByRole('radio', { name: 'Solo los cambios' }).check();
  await expect(script).toContainText('Cambios para tienda.db');
  expect(peticiones.filter((u) => !u.startsWith(DEMO) && !/^(blob|data):/.test(u))).toEqual([]);

  // Sin servidor no hay a quién conectarse, y se dice qué hacer.
  await page.goto(DEMO);
  await page.getByRole('link', { name: 'Proyecto de ejemplo' }).click();
  await page.getByRole('link', { name: 'Tienda en MySQL' }).click();
  await page.getByRole('button', { name: 'Base real' }).click();
  await page.getByRole('button', { name: 'Importar un script' }).click();
  await expect(page.getByRole('checkbox', { name: /Es la base que ya tengo/ })).toBeVisible();
});

test('la demo conserva lo que se guardó con la versión anterior', async ({ page }) => {
  // Así la dejaba la 1.3, sin dónde guardar lo que se lee de una base.
  await page.route('**/vacia.html', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<title>x</title>' }),
  );
  await page.goto(`${DEMO}vacia.html`);
  await page.evaluate(
    () =>
      new Promise<void>((listo, mal) => {
        const peticion = indexedDB.open('esquemia-demo', 1);
        peticion.onerror = () => mal(peticion.error);
        peticion.onupgradeneeded = () => {
          const llave = { keyPath: 'id', autoIncrement: true };
          const base = peticion.result;
          base.createObjectStore('proyecto', llave).add({
            nombre: 'De antes',
            descripcion: '',
            fecha: '2026-12-20T00:00:00.000Z',
          });
          base.createObjectStore('diagrama', llave).createIndex('padre', 'proyecto');
          base.createObjectStore('version', llave).createIndex('padre', 'diagrama');
        };
        peticion.onsuccess = () => {
          peticion.result.close();
          listo();
        };
      }),
  );
  await page.goto(DEMO);
  await expect(page.getByRole('link', { name: 'De antes' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Proyecto de ejemplo' })).toHaveCount(0);
});

test('la demo prueba un trigger de PostgreSQL y uno de SQLite', async ({ page }) => {
  test.setTimeout(90_000);
  const casos = {
    PostgreSQL: `CREATE FUNCTION subir() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.precio := 99;
  RETURN NEW;
END $$;
CREATE TRIGGER al_crear BEFORE INSERT ON producto FOR EACH ROW EXECUTE FUNCTION subir();`,
    SQLite: `CREATE TRIGGER al_crear AFTER INSERT ON producto BEGIN
  UPDATE producto SET precio = 99 WHERE id = NEW.id;
END;`,
  };
  for (const [motor, sql] of Object.entries(casos)) {
    await page.goto(DEMO);
    await page.getByRole('link', { name: 'Proyecto de ejemplo' }).click();
    await page.getByRole('link', { name: `Tienda en ${motor}` }).click();
    await page.getByRole('button', { name: 'Importar', exact: true }).click();
    await page.getByRole('textbox', { name: 'Script SQL' }).fill(sql);
    await page.getByRole('dialog').getByRole('button', { name: 'Importar', exact: true }).click();
    await page.getByRole('button', { name: 'al_crear', exact: true }).click();
    await page.getByRole('button', { name: 'Probar', exact: true }).click();
    const panel = page.getByRole('region', { name: 'Probar', exact: true });
    await panel.getByRole('button', { name: 'Ejecutar' }).click();
    await expect(panel).toContainText('Funcionó', { timeout: 30_000 });
    await expect(panel.locator('[data-marca="nueva"]')).toContainText('99');
  }
});
