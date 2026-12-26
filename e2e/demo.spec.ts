import { readFile } from 'node:fs/promises';
import { expect, type Page, test } from '@playwright/test';
import { PUERTO_DEMO } from '../playwright.config.ts';
import { menu, opcionesDe } from './ayuda.ts';
import { crearTienda } from './ayuda-sqlite.ts';
import { enIngles } from './ingles.ts';

const DEMO = `http://localhost:${PUERTO_DEMO}/app/`;
const guardado = (page: Page) =>
  expect(page.getByRole('button', { name: 'Guardado en este navegador' })).toBeVisible();
const tabla = (page: Page, nombre: string) =>
  page.getByRole('group', { name: `Tabla ${nombre}`, exact: true });

test('la demo funciona sin servidor y guarda en el navegador', async ({ page }) => {
  const peticiones: string[] = [];
  const errores: string[] = [];
  page.on('request', (r) => peticiones.push(r.url()));
  page.on('pageerror', (e) => errores.push(e.message));
  await page.goto(DEMO);
  await expect(page.getByRole('button', { name: 'Guardar copia' })).toBeVisible();
  await expect(page.locator('.aviso-copia')).toHaveCount(0);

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

  await menu(page, 'Importar un script SQL');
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
  await menu(page, 'Generar documentación');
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
  await menu(page, 'Importar un script SQL');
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
  await menu(page, 'Historial de versiones');
  await expect(page.getByRole('list', { name: 'Versiones' }).getByRole('listitem')).toHaveCount(2);
  await page.getByRole('list', { name: 'Versiones' }).getByRole('button').last().click();
  await page.getByRole('button', { name: 'Volver a esta versión' }).click();
  await expect(tabla(page, 'producto')).toBeVisible();
  await guardado(page);

  await page.getByRole('link', { name: 'Proyecto de ejemplo' }).click();
  await opcionesDe(page, 'Opciones del proyecto', 'Borrar proyecto');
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
  await page.getByRole('button', { name: 'Save a copy' }).click();
  await expect(page.getByText('You have not changed anything yet.')).toBeVisible();
  await enIngles(page);
  await page.keyboard.press('Escape');
  await enIngles(page);
  await page.getByRole('link', { name: 'Sample project' }).click();
  await expect(page.getByRole('button', { name: 'New diagram' })).toBeVisible();
  await enIngles(page);
  await page.goto(DEMO);
  await page.getByRole('link', { name: 'Sample project' }).click();
  await page.getByRole('link', { name: 'Store in MySQL' }).click();
  await expect(page.getByRole('button', { name: 'Saved in this browser' })).toBeVisible();
  await enIngles(page);
  await page.goto(DEMO);
  await page.getByRole('button', { name: 'English' }).click();
  await page.getByRole('button', { name: 'Español' }).click();
  await expect(page.getByRole('button', { name: 'Guardar copia' })).toBeVisible();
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
  // Va también en la copia.
  await page.getByRole('button', { name: 'Guardado en este navegador' }).click();
  const descarga = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Guardar todo en un archivo' }).click();
  expect(await readFile(await (await descarga).path(), 'utf8')).toContain('"tienda.db"');
  expect(peticiones.filter((u) => !u.startsWith(DEMO) && !/^(blob|data):/.test(u))).toEqual([]);

  // Sin servidor no hay a quién conectarse, y se dice qué hacer.
  await page.goto(DEMO);
  await page.getByRole('link', { name: 'Proyecto de ejemplo' }).click();
  await page.getByRole('link', { name: 'Tienda en MySQL' }).click();
  await page.getByRole('button', { name: 'Base real' }).click();
  await page.getByRole('button', { name: 'Importar un script' }).click();
  await expect(page.getByRole('checkbox', { name: /Es la base que ya tengo/ })).toBeVisible();
});

test('la demo ensaya los cambios y da el script para deshacerlos', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto(DEMO);
  await page.getByRole('link', { name: 'Proyecto de ejemplo' }).click();
  await page.getByRole('link', { name: 'Tienda en PostgreSQL' }).click();
  await page.getByRole('button', { name: 'Script', exact: true }).click();
  const script = page.locator('.salida pre');
  await page.getByRole('button', { name: 'Base real' }).click();
  await page.getByRole('button', { name: 'Importar un script' }).click();
  await page
    .getByRole('textbox', { name: 'Script SQL' })
    .fill('CREATE TABLE cliente (id serial CONSTRAINT mia PRIMARY KEY, nombre text NOT NULL);');
  await page.getByRole('radio', { name: 'Reemplazar todo el diagrama' }).check();
  await page.getByRole('checkbox', { name: /Es la base que ya tengo/ }).check();
  await page.getByRole('button', { name: 'Importar', exact: true }).click();
  await page.locator('.nodo-titulo', { hasText: 'cliente' }).click();
  await page.getByRole('button', { name: 'Agregar campo' }).click();
  await page.keyboard.type('telefono');
  await page.keyboard.press('Tab');
  await page.getByRole('radio', { name: 'Solo los cambios' }).check();
  await expect(script).toContainText('ADD COLUMN');
  await page.getByRole('radio', { name: 'Deshacerlos' }).check();
  await expect(page.getByText('sale del ensayo, ya probado')).toBeVisible();
  await page.getByRole('button', { name: 'Ensayar', exact: true }).click();
  await expect(page.locator('.ensayo')).toContainText('Funciona, y se puede deshacer', {
    timeout: 60_000,
  });
  await expect(script).toContainText('-- ALTER TABLE cliente');
  await expect(script).toContainText('DROP COLUMN telefono');
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/ensayo.png` });
  // En un teléfono, el resultado va encima del script y nada se sale de la pantalla.
  await page.setViewportSize({ width: 390, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  const [resultado, codigo] = [
    await page.locator('.ensayo').boundingBox(),
    await script.boundingBox(),
  ];
  expect(resultado?.width).toBeGreaterThan(380);
  expect(codigo?.y).toBeGreaterThanOrEqual((resultado?.y ?? 0) + (resultado?.height ?? 0) - 1);
  if (process.env.CAPTURAS)
    await page.screenshot({ path: `${process.env.CAPTURAS}/ensayo-telefono.png` });
  for (const nombre of ['Ensayar otra vez', 'Copiar', /^Descargar/, 'Cerrar'])
    await expect(page.locator('.salida').getByRole('button', { name: nombre })).toBeInViewport({
      ratio: 1,
    });
  await script.scrollIntoViewIfNeeded();
  await expect(script).toBeInViewport({ ratio: 0.9 });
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
    await menu(page, 'Importar un script SQL');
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

/** Un proyecto propio con un diagrama, y se vuelve a la lista. */
async function crearEscuela(page: Page) {
  await page.goto(DEMO);
  await page.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await page.getByLabel('Nombre').fill('Escuela');
  await page.getByRole('button', { name: 'Crear proyecto' }).click();
  await page.getByRole('button', { name: 'Nuevo diagrama' }).click();
  await page.getByLabel('Nombre').fill('Notas');
  await page.getByRole('button', { name: 'Crear diagrama' }).click();
  await page.getByRole('button', { name: 'Crear la primera tabla' }).click();
  await expect(page.locator('.nodo')).toHaveCount(1);
  await guardado(page);
}

test('una copia de todo se abre en otro navegador sin tocar lo que hay', async ({
  page,
  browser,
}) => {
  await crearEscuela(page);
  // Desde el editor, donde se lee que está guardado.
  await page.getByRole('button', { name: 'Guardado en este navegador' }).click();
  const dialogo = page.getByRole('dialog');
  await expect(dialogo).toContainText('Todavía no has guardado una copia');
  await expect(dialogo).toContainText('1 diagrama con cambios sin copia.');
  const descarga = page.waitForEvent('download');
  await dialogo.getByRole('button', { name: 'Guardar todo en un archivo' }).click();
  const archivo = await descarga;
  expect(archivo.suggestedFilename()).toMatch(/^Esquemia-\d{4}-\d\d-\d\d\.json$/);
  await expect(dialogo).toContainText('No has cambiado nada desde entonces.');
  const copia = await readFile(await archivo.path(), 'utf8');
  const abrir = (en: Page, texto: string) =>
    en
      .getByRole('dialog')
      .locator('input[type=file]')
      .setInputFiles({
        name: 'copia.json',
        mimeType: 'application/json',
        buffer: Buffer.from(texto),
      });
  await abrir(page, copia);
  await dialogo.getByRole('button', { name: 'Agregar', exact: true }).click();
  await expect(dialogo).toContainText('Ya tenías todo lo de esa copia.');

  const contexto = await browser.newContext({
    locale: 'es',
    viewport: { width: 390, height: 800 },
  });
  const otra = await contexto.newPage();
  await otra.goto(DEMO);
  await otra.getByRole('button', { name: 'Guardar copia' }).click();
  expect(await otra.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const suyo = otra.getByRole('dialog');

  // Lo que no es una copia no cambia nada, y se dice por qué.
  for (const [texto, motivo] of [
    ['no es json', 'no es una copia de Esquemia'],
    ['null', 'no es una copia de Esquemia'],
    ['{"esquemiaCopia":99,"proyectos":[]}', 'no es una copia de Esquemia'],
    ['{"esquemia":1,"nombre":"x"}', 'es de un solo diagrama'],
  ] as const) {
    await abrir(otra, texto);
    await expect(suyo.getByRole('alert')).toContainText(motivo);
  }

  // Un diagrama dañado no impide abrir los demás, y su nombre no se lee como HTML.
  const datos = JSON.parse(copia);
  datos.proyectos.push({
    nombre: '<img src=x onerror=alert(1)>',
    descripcion: '',
    diagramas: [{ nombre: '<b>Roto</b>', motor: 'mysql', contenido: { tablas: 'nada' } }],
  });
  await abrir(otra, JSON.stringify(datos));
  await expect(suyo.getByRole('alert')).toContainText('<b>Roto</b>');
  await expect(suyo.getByRole('listitem')).toHaveCount(3);
  await suyo.getByRole('button', { name: 'Agregar', exact: true }).click();
  await expect(suyo).toContainText('Se agregaron 3 proyectos.');
  await suyo.getByRole('button', { name: 'Cerrar' }).click();
  // Los ejemplos que nadie tocó no se repiten.
  await expect(otra.getByRole('link', { name: /^Proyecto de ejemplo/ })).toHaveCount(1);
  await expect(otra.getByRole('link', { name: '<img src=x onerror=alert(1)>' })).toBeVisible();
  await expect(otra.locator('.punto-pendiente')).toHaveCount(0);
  await otra.getByRole('link', { name: 'Escuela' }).click();
  await otra.getByRole('link', { name: 'Notas' }).click();
  await expect(otra.locator('.nodo')).toHaveCount(1);
  await contexto.close();
});

test('la copia no reemplaza un proyecto que cambió', async ({ page }) => {
  await crearEscuela(page);
  await page.goto(DEMO);
  await page.getByRole('button', { name: 'Guardar copia' }).click();
  const descarga = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Guardar todo en un archivo' }).click();
  const ruta = await (await descarga).path();
  await page.keyboard.press('Escape');
  await expect(page.locator('.punto-pendiente')).toHaveCount(0);
  await page.getByRole('link', { name: 'Escuela' }).click();
  await page.getByRole('link', { name: 'Notas' }).click();
  await page.getByRole('button', { name: 'Nueva tabla' }).click();
  await expect(page.locator('.nodo')).toHaveCount(2);
  await guardado(page);
  await page.goto(DEMO);
  await expect(page.locator('.punto-pendiente')).toHaveCount(1);
  await page.getByRole('button', { name: 'Guardar copia' }).click();
  await page.getByRole('dialog').locator('input[type=file]').setInputFiles(ruta);
  await page.getByRole('button', { name: 'Agregar', exact: true }).click();
  await expect(page.getByText('Se agregó 1 proyecto.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: 'Escuela', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Escuela (de la copia)' })).toBeVisible();
  // Lo propio sigue sin copia.
  await expect(page.locator('.punto-pendiente')).toHaveCount(1);
});

test('recuerda guardar una copia después de una semana', async ({ page }) => {
  await crearEscuela(page);
  await page.evaluate(() => {
    const desde = new Date(Date.now() - 8 * 24 * 60 * 60_000).toISOString();
    localStorage.setItem('esquemia-copia', JSON.stringify({ desde, hecha: true }));
  });
  await page.goto(DEMO);
  const aviso = page.locator('.aviso-copia');
  await expect(aviso).toContainText('con cambios sin copia');
  await aviso.getByRole('button', { name: 'Ahora no' }).click();
  await expect(aviso).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('link', { name: 'Escuela' })).toBeVisible();
  await expect(aviso).toHaveCount(0);
});

test('en la dirección vieja avisa de la mudanza a quien tiene algo que llevarse', async ({
  page,
}) => {
  const VIEJA = 'https://camejiap.github.io/esquemia/app/';
  await page.route(`${VIEJA}**`, async (r) => {
    const url = r.request().url().replace(VIEJA, DEMO);
    // Sin las cabeceras de la petición: Firefox manda ahí la dirección vieja, y el servidor la rechaza.
    await r.fulfill({ response: await page.request.get(url) });
  });
  await page.goto(VIEJA);
  await expect(page.getByRole('link', { name: 'Proyecto de ejemplo' })).toBeVisible();
  const aviso = page.locator('.aviso-copia');
  await expect(aviso).toHaveCount(0);
  await page.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await page.getByLabel('Nombre').fill('Escuela');
  await page.getByRole('button', { name: 'Crear proyecto' }).click();
  await page.getByRole('button', { name: 'Nuevo diagrama' }).click();
  await page.getByLabel('Nombre').fill('Notas');
  await page.getByRole('button', { name: 'Crear diagrama' }).click();
  await guardado(page);
  await page.goto(VIEJA);
  await expect(aviso).toContainText('Esquemia se muda a esquemia.com.');
  const descarga = page.waitForEvent('download');
  await aviso.getByRole('button', { name: 'Guardar todo en un archivo' }).click();
  await descarga;
  await expect(aviso).toContainText('Ya tienes tu copia.');
});
