import { readFileSync } from 'node:fs';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { alPie, instalar, menu } from './ayuda.ts';

test.beforeAll(instalar);

const panel = (page: Page) => page.getByRole('complementary', { name: 'Estructura' });
const tarjeta = (page: Page) => page.getByRole('region', { name: 'Relación' });
const nodo = (page: Page, nombre: string) =>
  page.getByRole('group', { name: `Tabla ${nombre}`, exact: true });
const guardado = (page: Page) => expect(page.getByRole('status')).toHaveText('Guardado');

let visitas = 0;

async function abrirDiagrama(page: Page, correo: string, plantilla = 'En blanco', motor = 'MySQL') {
  await page.setExtraHTTPHeaders({ 'x-forwarded-for': `10.0.0.${++visitas}` });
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
  await page.getByRole('radio', { name: plantilla, exact: true }).check();
  await page.getByRole('button', { name: 'Crear diagrama' }).click();
  await expect(page.getByRole('heading', { name: 'Ventas', exact: true })).toBeVisible();
}

/** Doble clic en el lienzo y escribir el nombre: el campo ya tiene el foco. */
async function crearTabla(page: Page, nombre: string, x: number, y: number) {
  await page.locator('.react-flow__pane').dblclick({ position: { x, y } });
  await expect(panel(page).getByLabel('Tabla', { exact: true })).toBeFocused();
  await page.keyboard.type(nombre);
  await expect(nodo(page, nombre)).toBeVisible();
}

async function arrastrar(page: Page, desde: Locator, hasta: Locator) {
  await desde.hover();
  await page.mouse.down();
  const caja = await hasta.boundingBox();
  if (!caja) throw new Error('No se ve el destino');
  await page.mouse.move(caja.x + caja.width / 2, caja.y + caja.height / 2, { steps: 8 });
  await page.mouse.up();
}

async function relacionar(page: Page, desde: string, hasta: string, tipo = 'Uno a muchos') {
  await arrastrar(page, nodo(page, desde).locator('.conector-tabla'), nodo(page, hasta));
  const boton = tarjeta(page).getByRole('button', { name: tipo });
  await boton.click();
  await expect(boton).toHaveAttribute('aria-pressed', 'true');
  await tarjeta(page).getByRole('button', { name: 'Cerrar' }).click();
}

/** Distancia entre dos elementos: no cambia si el lienzo se desplaza al arrastrar cerca del borde. */
async function distancia(a: Locator, b: Locator) {
  const [desde, hasta] = [await a.boundingBox(), await b.boundingBox()];
  if (!desde || !hasta) throw new Error('No se ven los elementos');
  return [Math.round(hasta.x - desde.x), Math.round(hasta.y - desde.y)];
}

/** Lo que guarda el servidor, y lo que se ve. */
async function estado(page: Page) {
  const id = page.url().split('/').at(-1);
  const { contenido } = await (await page.request.get(`/api/diagramas/${id}`)).json();
  const textos = await page.locator('.nodo').allInnerTexts();
  return { contenido, textos, lineas: await page.locator('.relacion').count() };
}

test('un esquema de 10 tablas se dibuja, se cierra y se reabre idéntico', async ({ page }) => {
  await page.setViewportSize({ width: 1960, height: 1000 });
  await abrirDiagrama(page, 'editor@x.com');

  await crearTabla(page, 'rol', 20, 20);
  await crearTabla(page, 'usuario', 350, 20);
  await crearTabla(page, 'perfil', 700, 20);
  await crearTabla(page, 'direccion', 1050, 20);
  await crearTabla(page, 'categoria', 20, 300);
  await crearTabla(page, 'producto', 350, 300);
  await crearTabla(page, 'etiqueta', 700, 300);
  await crearTabla(page, 'pedido', 1050, 300);
  await crearTabla(page, 'pago', 1050, 650);

  await relacionar(page, 'rol', 'usuario');
  await expect(nodo(page, 'usuario')).toContainText('rol_id');
  await relacionar(page, 'usuario', 'perfil', 'Uno a uno');
  await relacionar(page, 'usuario', 'direccion');
  await relacionar(page, 'categoria', 'producto');
  await relacionar(page, 'producto', 'etiqueta', 'Muchos a muchos');
  await expect(nodo(page, 'producto_etiqueta')).toBeVisible();
  await relacionar(page, 'usuario', 'pedido');
  await expect(page.locator('.nodo')).toHaveCount(10);

  // De campo a campo: la clave foránea toma el tipo de la primaria.
  await nodo(page, 'pago').getByText('pago', { exact: true }).click();
  await panel(page).getByRole('button', { name: 'Agregar campo' }).click();
  await panel(page).getByLabel('Nombre del campo').last().fill('pedido_id');
  const idPedido = nodo(page, 'pedido').locator('li').first();
  const fkPago = nodo(page, 'pago').locator('li').last();
  await expect(fkPago).toContainText('VARCHAR(255)');
  await arrastrar(page, fkPago.locator('.react-flow__handle').last(), idPedido);
  await expect(fkPago).toContainText('INT UNSIGNED');
  await tarjeta(page).getByText('Al borrar o cambiar').click();
  await tarjeta(page).getByLabel('Al borrar en pedido').selectOption('SET NULL');
  await expect(tarjeta(page).getByLabel(/^Obligatoria/)).not.toBeChecked();

  // Atributos, índice y restricción.
  await nodo(page, 'producto').getByText('producto', { exact: true }).click();
  await panel(page).getByRole('button', { name: 'Agregar campo' }).click();
  await panel(page).getByLabel('Nombre del campo').last().fill('precio');
  await panel(page).getByLabel('Tipo de precio').selectOption('DECIMAL');
  await panel(page).getByRole('button', { name: 'Atributos de precio' }).click();
  await panel(page).getByLabel('Precisión y decimales').fill('12,2');
  await panel(page).getByRole('checkbox', { name: 'precio: acepta NULL' }).uncheck();
  await panel(page).getByLabel('Valor por defecto').fill('0');
  await panel(page).getByRole('button', { name: 'Agregar fechas' }).click();
  await panel(page).getByText('Índices (0)').click();
  await panel(page).getByRole('button', { name: 'Agregar índice' }).click();
  await panel(page)
    .getByRole('group', { name: /^Índice/ })
    .getByLabel('precio')
    .check();
  await panel(page).getByText('Restricciones CHECK (0)').click();
  await panel(page).getByRole('button', { name: 'Agregar restricción' }).click();
  await panel(page).getByLabel('Condición').fill('precio >= 0');

  // Mover una tabla es un solo paso al deshacer.
  const lugarDeRol = () => distancia(nodo(page, 'usuario'), nodo(page, 'rol'));
  const antesDeMover = await lugarDeRol();
  await nodo(page, 'rol').getByText('rol', { exact: true }).hover();
  await page.mouse.down();
  await page.mouse.move(150, 260, { steps: 5 });
  await page.mouse.up();
  expect(await lugarDeRol()).not.toEqual(antesDeMover);
  await page.keyboard.press('Control+z');
  expect(await lugarDeRol()).toEqual(antesDeMover);
  await page.keyboard.press('Control+Shift+z');
  expect(await lugarDeRol()).not.toEqual(antesDeMover);

  await guardado(page);
  const antes = await estado(page);
  expect(antes.contenido.tablas).toHaveLength(10);
  expect(antes.contenido.relaciones).toHaveLength(8);
  expect(antes.lineas).toBe(8);

  // El script se ve mientras se diseña, y se descarga sin errores.
  await page.getByRole('button', { name: 'Script', exact: true }).click();
  const salida = page.getByRole('region', { name: 'Script MySQL' });
  await expect(salida).toContainText('CREATE TABLE `producto_etiqueta`');
  const descarga = page.waitForEvent('download');
  await salida.getByRole('button', { name: 'Descargar .sql' }).click();
  const archivo = await descarga;
  expect(archivo.suggestedFilename()).toBe('Ventas.sql');
  expect(readFileSync(await archivo.path(), 'utf8')).toBe(
    await salida.locator('code').textContent(),
  );
  await salida.getByRole('button', { name: 'Cerrar' }).click();

  // Salir y volver a entrar.
  await page.getByRole('link', { name: 'Tienda', exact: true }).click();
  await page.getByRole('link', { name: 'Ventas' }).click();
  await expect(page.locator('.relacion')).toHaveCount(8);
  expect(await estado(page)).toEqual(antes);
  await page.reload();
  await expect(page.locator('.relacion')).toHaveCount(8);
  expect(await estado(page)).toEqual(antes);
});

test('deshacer, borrar y salir sin esperar no pierden cambios', async ({ page }) => {
  await abrirDiagrama(page, 'deshacer@x.com');
  await crearTabla(page, 'autor', 20, 40);
  await crearTabla(page, 'libro', 400, 40);
  await relacionar(page, 'autor', 'libro');
  await nodo(page, 'autor').getByText('autor', { exact: true }).click();
  await page.keyboard.press('Delete');
  await expect(nodo(page, 'autor')).toHaveCount(0);
  await expect(page.locator('.relacion')).toHaveCount(0);
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(page.locator('.relacion')).toHaveCount(1);
  // Lo escrito de corrido se deshace de una vez.
  await nodo(page, 'autor').getByText('autor', { exact: true }).click();
  await panel(page).getByLabel('Tabla', { exact: true }).press('End');
  await page.keyboard.type('es');
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(nodo(page, 'autor')).toBeVisible();
  await page.getByRole('button', { name: 'Rehacer' }).click();
  await expect(nodo(page, 'autores')).toBeVisible();

  await page.getByRole('link', { name: 'Tienda', exact: true }).click();
  await page.getByRole('link', { name: 'Ventas' }).click();
  await expect(nodo(page, 'autores')).toBeVisible();
});

test('dos personas editan el mismo diagrama a la vez', async ({ page, browser }) => {
  await abrirDiagrama(page, 'envivo@x.com');
  await crearTabla(page, 'cliente', 60, 60);
  await crearTabla(page, 'pedido', 500, 60);
  await guardado(page);
  const direccion = page.url();
  const otro = await browser.newContext();
  const beto = await otro.newPage();
  const cuenta = { nombre: 'Beto', correo: 'beto-envivo@x.com', contrasena: 'una clave larga' };
  expect((await beto.request.post('/api/cuenta', { data: cuenta })).status()).toBe(201);
  const { proyecto } = await (
    await page.request.get(direccion.replace('/diag', '/api/diag'))
  ).json();
  const miembros = `/api/proyectos/${proyecto.id}/miembros`;
  const invitar = { correo: cuenta.correo, rol: 'editor' };
  const { id } = await (await page.request.post(miembros, { data: invitar })).json();
  await beto.goto(direccion);

  // Se ven entre ellos, con el cursor y lo que tienen elegido.
  await expect(page.getByRole('list', { name: 'Aquí ahora' })).toContainText('Beto');
  await expect(beto.getByRole('list', { name: 'Aquí ahora' })).toContainText('Luis');
  await nodo(beto, 'cliente').click({ position: { x: 60, y: 12 } });
  await expect(page.locator('.cursor-ajeno')).toContainText('Beto');
  await expect(page.locator('.eleccion-ajena')).toBeVisible();

  // Escriben a la vez en la misma tabla, y queda lo de los dos.
  await nodo(page, 'cliente').click({ position: { x: 60, y: 12 } });
  await Promise.all([
    (async () => {
      await panel(page).getByRole('button', { name: 'Agregar campo' }).click();
      await page.keyboard.type('correo', { delay: 60 });
    })(),
    (async () => {
      await panel(beto).getByRole('button', { name: 'Agregar campo' }).click();
      await beto.keyboard.type('telefono', { delay: 60 });
    })(),
  ]);
  for (const p of [page, beto]) {
    await expect(nodo(p, 'cliente')).toContainText('correo');
    await expect(nodo(p, 'cliente')).toContainText('telefono');
    await guardado(p);
  }

  // Lo que se arrastra se ve moverse antes de soltarlo.
  const antes = await nodo(beto, 'pedido').boundingBox();
  await nodo(page, 'pedido').locator('strong').hover();
  await page.mouse.down();
  await page.mouse.move(900, 600, { steps: 10 });
  await expect(async () => {
    const ahora = await nodo(beto, 'pedido').boundingBox();
    expect(ahora?.y).toBeGreaterThan((antes?.y ?? 0) + 100);
  }).toPass();
  await page.mouse.up();
  await guardado(page);

  // Deshacer no toca lo de la otra persona.
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(async () => {
    expect((await nodo(beto, 'pedido').boundingBox())?.y).toBeCloseTo(antes?.y ?? 0, 0);
  }).toPass();
  await expect(nodo(page, 'cliente')).toContainText('telefono');

  // Sin conexión se sigue trabajando, y al volver se junta todo.
  await otro.setOffline(true);
  await crearTabla(beto, 'sin_red', 60, 500);
  await expect(beto.getByRole('alert')).toContainText('No se pudo guardar');
  await crearTabla(page, 'con_red', 500, 500);
  await otro.setOffline(false);
  await expect(nodo(page, 'sin_red')).toBeVisible({ timeout: 15_000 });
  await expect(nodo(beto, 'con_red')).toBeVisible();
  await expect(beto.getByRole('alert')).toHaveCount(0);

  // Al pasar a lector deja de editar en el momento, y sigue viendo los cambios.
  await page.request.patch(`${miembros}/${id}`, { data: { rol: 'lector' } });
  await expect(beto.getByText('Solo lectura')).toBeVisible();
  await crearTabla(page, 'ultima', 850, 60);
  await expect(nodo(beto, 'ultima')).toBeVisible();
  await page.request.delete(`${miembros}/${id}`);
  await expect(
    beto.getByRole('heading', { name: 'Este enlace no se puede abrir con tu cuenta' }),
  ).toBeVisible();
  await expect(page.getByRole('list', { name: 'Aquí ahora' })).toHaveCount(0);
  await otro.close();
});

test('el historial guarda versiones y deja volver a una', async ({ page }) => {
  await abrirDiagrama(page, 'historial@x.com', 'Blog');
  const nodos = page.locator('.editor-lienzo .nodo');
  const total = await nodos.count();
  await menu(page, 'Historial de versiones');
  const historial = page.getByRole('dialog', { name: 'Historial de versiones' });
  const versiones = historial.getByRole('list', { name: 'Versiones' }).getByRole('listitem');
  await expect(historial.locator('.nodo')).toHaveCount(total);
  await expect(historial.getByRole('button', { name: 'Volver a esta versión' })).toHaveCount(0);
  await historial.getByLabel('Nombre').fill('Primera entrega');
  await historial.getByRole('button', { name: 'Guardar nombre' }).click();
  await expect(versiones.first()).toContainText('Primera entrega');
  await historial.getByRole('button', { name: 'Cerrar' }).click();

  // Sin esperar a que se guarde: el historial lo hace al abrirse.
  await page.getByRole('button', { name: 'Nueva tabla' }).click();
  await expect(nodos).toHaveCount(total + 1);
  await menu(page, 'Historial de versiones');
  await expect(versiones).toHaveCount(2);
  await historial.getByRole('button', { name: /Primera entrega/ }).click();
  await expect(historial.locator('.nodo')).toHaveCount(total);
  // La vista previa no se puede cambiar.
  await historial.locator('.nodo').first().click({ force: true });
  await page.keyboard.press('Delete');
  await expect(historial.locator('.nodo')).toHaveCount(total);
  await historial.getByRole('button', { name: 'Volver a esta versión' }).click();
  await expect(historial).toHaveCount(0);
  await expect(page.getByRole('alert')).toContainText('Volviste a la versión «Primera entrega»');
  await expect(nodos).toHaveCount(total);
  await guardado(page);

  // Lo que había sigue en el historial, y también se puede deshacer.
  await menu(page, 'Historial de versiones');
  await expect(versiones).toHaveCount(3);
  await historial.getByRole('button', { name: 'Cerrar' }).click();
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(nodos).toHaveCount(total + 1);
});

test('los errores bloquean la descarga y se corrigen desde la lista', async ({ page }) => {
  await abrirDiagrama(page, 'problemas@x.com');
  await crearTabla(page, 'cliente', 50, 50);
  await panel(page).getByRole('button', { name: 'Agregar campo' }).click();
  await panel(page).getByRole('button', { name: 'Atributos de campo' }).click();
  await panel(page).getByLabel('Longitud').fill('');
  await page.keyboard.press('Tab');
  await page.getByRole('button', { name: 'Script', exact: true }).click();
  const script = page.getByRole('region', { name: 'Script MySQL' });
  await expect(script.getByRole('button', { name: 'Descargar .sql' })).toBeDisabled();
  await script.getByRole('button', { name: 'Ver qué corregir' }).click();
  // Desde Exportar tampoco sale un script que va a fallar; lo demás sí.
  await menu(page, 'Exportar');
  const exportar = page.getByRole('dialog');
  await expect(exportar).toContainText('Un error haría fallar este script.');
  await expect(exportar.getByRole('button', { name: 'Descargar .sql' })).toBeDisabled();
  await exportar.getByRole('radio', { name: 'DBML' }).check();
  await expect(exportar.getByRole('button', { name: 'Descargar .dbml' })).toBeEnabled();
  await page.keyboard.press('Escape');
  const problemas = page.getByRole('complementary', { name: 'Avisos' });
  await expect(problemas).toContainText('cliente.campo: VARCHAR necesita una longitud.');
  // Ir abre el campo, aunque ya no esté seleccionado.
  await page.keyboard.press('Escape');
  await problemas.getByRole('button', { name: /necesita una longitud/ }).click();
  await expect(panel(page).getByLabel('Longitud')).toBeVisible();
  await problemas.getByRole('button', { name: 'Usar VARCHAR(255)' }).click();
  await expect(problemas).toContainText('No hay problemas');

  await script.getByText('Opciones de la base').click();
  await script.getByLabel('Crear también la base de datos').check();
  await expect(script.locator('code')).toContainText('CREATE DATABASE IF NOT EXISTS `Ventas`');
  await expect(script.getByRole('button', { name: 'Copiar' })).toBeEnabled();

  // La versión solo se menciona si lo que se usa no está en todas.
  await expect(script).not.toContainText('o posterior');
  await script.getByLabel('Al comparar textos').selectOption('utf8mb4_0900_as_cs');
  await expect(script).toContainText('necesita MySQL 8.0 o posterior');
});

test('una plantilla se ordena, se busca en ella y se exporta', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await abrirDiagrama(page, 'plantilla@x.com', 'Tienda en línea');
  await expect(page.locator('.nodo')).toHaveCount(6);
  await expect(alPie(page, 'Sin avisos')).toBeVisible();

  // Mover un área se lleva sus tablas, en un solo paso.
  const area = page.getByRole('group', { name: 'Área Catálogo' });
  const enArea = () => distancia(area, nodo(page, 'producto'));
  const enLienzo = () => distancia(nodo(page, 'cliente'), nodo(page, 'producto'));
  const antes = [await enArea(), await enLienzo()];
  const caja = await area.boundingBox();
  if (!caja) throw new Error('No se ve el área');
  await page.mouse.move(caja.x + 12, caja.y + caja.height - 12);
  await page.mouse.down();
  await page.mouse.move(700, 300, { steps: 5 });
  await page.mouse.up();
  expect(await enArea()).toEqual(antes[0]);
  expect(await enLienzo()).not.toEqual(antes[1]);
  await page.keyboard.press('Control+z');
  expect([await enArea(), await enLienzo()]).toEqual(antes);

  await page.getByRole('button', { name: 'Nueva nota' }).click();
  await page.keyboard.type('Falta decidir los envíos');
  await expect(page.getByRole('group', { name: 'Nota' })).toContainText('Falta decidir');
  await page.getByRole('button', { name: 'Ordenar' }).click();

  // La búsqueda no distingue acentos, y lleva al campo.
  await page.keyboard.press('Control+k');
  await expect(panel(page).getByRole('textbox', { name: 'Buscar' })).toBeFocused();
  await page.keyboard.type('éxisten');
  await page.keyboard.press('Enter');
  await expect(panel(page).getByLabel('Tabla', { exact: true })).toHaveValue('producto');
  await expect(
    panel(page).getByRole('button', { name: 'Atributos de existencias' }),
  ).toHaveAttribute('aria-expanded', 'true');

  const exportar = async (formato: string, extension: string) => {
    await menu(page, 'Exportar');
    const dialogo = page.getByRole('dialog');
    await dialogo.getByRole('radio', { name: formato }).check();
    const descarga = page.waitForEvent('download');
    await dialogo.getByRole('button', { name: `Descargar .${extension}` }).click();
    const archivo = await descarga;
    expect(archivo.suggestedFilename()).toBe(`Ventas.${extension}`);
    await expect(dialogo).toHaveCount(0);
    return archivo.path();
  };
  expect(
    readFileSync(await exportar('PNG', 'png'))
      .subarray(1, 4)
      .toString(),
  ).toBe('PNG');
  const leer = async (formato: string, extension: string) =>
    readFileSync(await exportar(formato, extension)).toString();
  expect(await leer('SVG', 'svg')).toContain('Falta decidir los envíos');
  expect(await leer('SQL', 'sql')).toContain('CREATE TABLE `producto`');
  expect(await leer('Mermaid', 'mmd')).toMatch(/^erDiagram\n/);
  expect(await leer('DBML', 'dbml')).toContain('Table producto [');
  await guardado(page);
  const json = await exportar('JSON', 'json');

  // El archivo se abre como otro diagrama, igual al primero.
  const original = page.url();
  const suyo = await estado(page);
  await page.getByRole('link', { name: 'Tienda', exact: true }).click();
  await page.getByRole('button', { name: 'Importar' }).click();
  const crear = page.getByRole('button', { name: 'Crear diagrama' });
  const elegir = page.locator('input[type=file]');
  await elegir.setInputFiles({
    name: 'otro.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{}'),
  });
  await expect(page.getByRole('alert')).toContainText('no es un diagrama de Esquemia');
  await expect(crear).toBeDisabled();
  await elegir.setInputFiles(json);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('MySQL · 6 tablas');
  await expect(page.getByLabel('Nombre')).toHaveValue('Ventas');
  await crear.click();
  await expect(page.locator('.nodo')).toHaveCount(6);
  expect(page.url()).not.toBe(original);
  expect((await estado(page)).contenido).toEqual(suyo.contenido);
  await page.goto(original);
  await expect(page.locator('.nodo')).toHaveCount(6);

  await guardado(page);
  const contenido = await estado(page);
  await page.reload();
  await expect(page.locator('.nodo')).toHaveCount(6);
  expect(await estado(page)).toEqual(contenido);
});

test('un script se importa desde el proyecto, con sus vistas y triggers', async ({ page }) => {
  await abrirDiagrama(page, 'importar-proyecto@x.com');
  await page.getByRole('link', { name: 'Tienda', exact: true }).click();
  await page.getByRole('button', { name: 'Importar' }).click();
  const dialogo = page.getByRole('dialog');
  const crear = dialogo.getByRole('button', { name: 'Crear diagrama' });
  const script = dialogo.getByLabel('Script', { exact: true });
  await expect(crear).toBeDisabled();

  // Si puede ser de varios motores, se pregunta.
  await script.fill('CREATE TABLE cliente (id INTEGER PRIMARY KEY, nombre VARCHAR(80));');
  await expect(dialogo.getByRole('status')).toContainText('Elige cuál es');
  await dialogo.getByLabel('Motor').selectOption('postgresql');
  await expect(dialogo.getByRole('status')).toContainText('PostgreSQL · 1 tabla');

  // Un archivo se reconoce solo, y propone su nombre.
  const medidas = await dialogo.boundingBox();
  await dialogo.locator('input[type=file]').setInputFiles({
    name: 'ventas.sql',
    mimeType: 'application/sql',
    buffer: Buffer.from(`CREATE TABLE \`pedido\` (id INT PRIMARY KEY, total INT);
CREATE VIEW caros AS SELECT id FROM pedido WHERE total > 100;
DELIMITER $$
CREATE TRIGGER revisar BEFORE INSERT ON pedido FOR EACH ROW BEGIN SET NEW.total = 1; END$$
DELIMITER ;`),
  });
  await expect(dialogo.getByRole('status')).toHaveText(
    'MySQL · 1 tabla · 0 relaciones · 1 vista · 1 trigger',
  );
  expect(await dialogo.boundingBox()).toEqual(medidas);
  await expect(dialogo.getByLabel('Nombre')).toHaveValue('ventas');
  await dialogo.getByLabel('Es la base que ya tengo').check();
  await crear.click();
  await expect(nodo(page, 'pedido')).toBeVisible();
  await expect(page.getByText('revisar', { exact: true })).toBeVisible();
  const { foto } = await (
    await page.request.get(`${page.url().replace('/diag', '/api/diag')}/foto`)
  ).json();
  expect(foto.contenido.objetos).toHaveLength(2);
});

test('un diagrama vacío ofrece cómo empezar, y los campos se agregan sin soltar el teclado', async ({
  page,
}) => {
  await abrirDiagrama(page, 'comienzo@x.com');
  await page.getByRole('button', { name: 'Crear la primera tabla' }).click();
  await expect(page.getByRole('region', { name: 'Empezar' })).toHaveCount(0);
  await page.keyboard.type('autor');
  for (const campo of ['nombre', 'pais']) {
    await page.keyboard.press('Enter');
    await expect(panel(page).getByLabel('Nombre del campo').last()).toBeFocused();
    await page.keyboard.type(campo);
  }
  await expect(nodo(page, 'autor').locator('.nodo-campo')).toHaveText(['id', 'nombre', 'pais']);

  // Sin nada elegido la tabla se pliega, y un clic en ella vuelve a abrirla.
  await page.keyboard.press('Escape');
  await page.locator('.react-flow__pane').click({ position: { x: 20, y: 20 } });
  await expect(panel(page).getByLabel('Tabla', { exact: true })).toHaveCount(0);
  await panel(page).getByRole('button', { name: 'autor' }).click();
  await expect(panel(page).getByLabel('Tabla', { exact: true })).toHaveValue('autor');

  // Una tabla creada junto al borde queda entera a la vista.
  await page.locator('.react-flow__pane').click({ position: { x: 20, y: 20 } });
  const lienzo = page.locator('.editor-lienzo');
  const ancho = (await lienzo.boundingBox())?.width ?? 0;
  await page.locator('.react-flow__pane').dblclick({ position: { x: ancho - 100, y: 60 } });
  await page.keyboard.type('libro');
  await expect(async () => {
    const tabla = await nodo(page, 'libro').boundingBox();
    const marco = await lienzo.boundingBox();
    expect((tabla?.x ?? 0) + (tabla?.width ?? 0)).toBeLessThan(
      (marco?.x ?? 0) + (marco?.width ?? 0),
    );
  }).toPass();
});

test('MongoDB: colecciones, campos dentro de objetos, referencias y script', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await abrirDiagrama(page, 'mongo@x.com', 'En blanco', 'MongoDB');
  const coleccion = (nombre: string) =>
    page.getByRole('group', { name: `Colección ${nombre}`, exact: true });

  await page.getByRole('button', { name: 'Crear la primera colección' }).click();
  await page.keyboard.type('cliente');
  await page.keyboard.press('Enter');
  await page.keyboard.type('correo');
  await panel(page).getByRole('checkbox', { name: 'correo: obligatorio' }).check();
  await panel(page).getByRole('button', { name: 'Atributos de correo' }).click();
  await panel(page).getByLabel('Máximo de letras').fill('100');
  await panel(page).getByLabel('Único').check();

  // Un objeto recibe campos dentro, y Enter sigue agregando ahí mismo.
  await panel(page).getByRole('button', { name: 'Agregar campo' }).click();
  await page.keyboard.type('direcciones');
  await panel(page).getByLabel('Tipo de direcciones').selectOption('object');
  await panel(page).getByRole('checkbox', { name: 'direcciones: lista' }).check();
  await panel(page).getByRole('button', { name: 'Campo en direcciones' }).click();
  await page.keyboard.type('calle');
  await page.keyboard.press('Enter');
  await page.keyboard.type('ciudad');
  await expect(coleccion('cliente').locator('.nodo-campo')).toHaveText([
    '_id',
    'correo',
    'direcciones',
    'calle',
    'ciudad',
  ]);
  await expect(coleccion('cliente')).toContainText('[object]');
  await panel(page).getByText('Documento de ejemplo').click();
  await expect(panel(page).locator('.ejemplo')).toContainText('direcciones: [');

  await page.keyboard.press('Escape');
  await page.locator('.react-flow__pane').dblclick({ position: { x: 40, y: 60 } });
  await page.keyboard.type('pedido');
  // Se arrastra hacia lo referenciado, y ahí apunta la flecha.
  await arrastrar(page, coleccion('pedido').locator('.conector-tabla'), coleccion('cliente'));
  await expect(coleccion('pedido')).toContainText('cliente_id');
  const referencia = page.getByRole('region', { name: 'Referencia' });
  await expect(referencia).toContainText('guarda el _id de uno de cliente');
  await referencia.getByRole('button', { name: 'Lista de _id' }).click();
  await expect(coleccion('pedido')).toContainText('cliente_ids');
  await referencia.getByRole('button', { name: 'Un _id', exact: true }).click();
  await expect(coleccion('pedido')).toContainText('cliente_id');
  await referencia.getByRole('button', { name: 'Cerrar' }).click();
  await expect(panel(page).getByRole('button', { name: 'Abrir Referencias' })).toBeVisible();
  await expect(page.getByText(/relaci|foránea/i)).toHaveCount(0);

  await expect(alPie(page, 'Sin avisos')).toBeVisible();
  // Otra colección que solo tiene sentido dentro del pedido.
  await page.locator('.react-flow__pane').dblclick({ position: { x: 40, y: 500 } });
  await page.keyboard.type('linea');
  await page.keyboard.press('Enter');
  await page.keyboard.type('cantidad');
  await panel(page).getByLabel('Tipo de cantidad').selectOption('int');
  await panel(page).getByRole('button', { name: 'Atributos de cantidad' }).click();
  await panel(page).getByLabel('Valor por defecto').fill('1');
  await panel(page).getByLabel('Guardar el _id de').selectOption({ label: 'pedido' });
  await referencia.getByRole('button', { name: 'Embeber linea en pedido' }).click();
  await expect(coleccion('linea')).toHaveCount(0);
  await expect(coleccion('pedido')).toContainText('cantidad');

  await guardado(page);
  const antes = await estado(page);
  await page.getByRole('button', { name: 'Script', exact: true }).click();
  const salida = page.getByRole('region', { name: 'Script MongoDB' });
  await expect(salida).toContainText('correo: { bsonType: "string", maxLength: 100 }');
  await expect(salida).toContainText('{ name: "ix_pedido_cliente_id" }');
  await expect(salida).toContainText('//   linea.cantidad: 1');
  const descarga = page.waitForEvent('download');
  await salida.getByRole('button', { name: 'Descargar .js' }).click();
  const archivo = await descarga;
  expect(archivo.suggestedFilename()).toBe('Ventas.js');
  expect(readFileSync(await archivo.path(), 'utf8')).toBe(
    await salida.locator('pre code').textContent(),
  );

  // En Exportar sale el mismo.
  await menu(page, 'Exportar');
  const exportar = page.getByRole('dialog');
  await expect(exportar.getByRole('radio', { name: 'JavaScript' })).toBeChecked();
  expect(await exportar.locator('pre code').textContent()).toBe(
    await salida.locator('pre code').textContent(),
  );
  await page.keyboard.press('Escape');

  await page.reload();
  await expect(page.locator('.relacion')).toHaveCount(1);
  expect(await estado(page)).toEqual(antes);
});

test('PostgreSQL: tipos propios, listas, índices y script', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await abrirDiagrama(page, 'postgres@x.com', 'En blanco', 'PostgreSQL');
  await page.getByRole('button', { name: 'Crear la primera tabla' }).click();
  await page.keyboard.type('cliente');
  await expect(nodo(page, 'cliente')).toContainText('bigint');
  await page.keyboard.press('Enter');
  await page.keyboard.type('etiquetas');
  await expect(panel(page).getByLabel('Tipo de etiquetas')).toHaveValue('text');
  await panel(page).getByRole('button', { name: 'Atributos de etiquetas' }).click();
  await panel(page).getByLabel('Lista (text[])').check();
  await expect(nodo(page, 'cliente')).toContainText('text[]');
  await expect(panel(page).getByLabel('UNSIGNED')).toHaveCount(0);
  await panel(page).getByLabel('Valor por defecto').fill('{}');
  await panel(page).getByRole('button', { name: 'Agregar fechas' }).click();

  // Un B-tree no busca dentro de una lista: el consejo lo cambia a GIN.
  await panel(page).getByText('Índices (0)').click();
  await panel(page).getByRole('button', { name: 'Agregar índice' }).click();
  const indice = panel(page).getByRole('group', { name: /^Índice/ });
  await indice.getByLabel('etiquetas').check();
  await alPie(page, '1 aviso').click();
  await page.getByRole('button', { name: 'Cambiarlo a GIN' }).click();
  await expect(indice.getByLabel('Clase')).toHaveValue('gin');
  await expect(indice.getByLabel(/^Único/)).toHaveCount(0);
  await expect(alPie(page, 'Sin avisos')).toBeVisible();

  await page.locator('.react-flow__pane').dblclick({ position: { x: 40, y: 500 } });
  await page.keyboard.type('pedido');
  await relacionar(page, 'cliente', 'pedido');
  await page.getByRole('button', { name: 'Script', exact: true }).click();
  const salida = page.getByRole('region', { name: 'Script PostgreSQL' });
  await expect(salida).toContainText("etiquetas text[] DEFAULT '{}'");
  await expect(salida).toContainText('USING gin (etiquetas)');
  await expect(salida).toContainText('ADD FOREIGN KEY (cliente_id) REFERENCES cliente (id)');
  await expect(salida).toContainText('CREATE TRIGGER set_fecha_modificacion');
  await salida.getByText('Opciones de la base').click();
  await salida.getByLabel('Crear las tablas en su propio esquema').check();
  await expect(salida).toContainText('CREATE SCHEMA IF NOT EXISTS ventas');
  const descarga = page.waitForEvent('download');
  await salida.getByRole('button', { name: 'Descargar .sql' }).click();
  expect(readFileSync(await (await descarga).path(), 'utf8')).toBe(
    await salida.locator('pre code').textContent(),
  );
  await salida.getByRole('button', { name: 'Cerrar' }).click();

  await guardado(page);
  const antes = await estado(page);
  await page.reload();
  await expect(page.locator('.relacion')).toHaveCount(1);
  expect(await estado(page)).toEqual(antes);
});

test('las áreas se eligen con un clic y guardan sus tablas', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await abrirDiagrama(page, 'areas@x.com');
  await page.getByRole('button', { name: 'Nueva área' }).click();
  await page.keyboard.type('Ventas');
  await page.getByRole('button', { name: 'Nueva área' }).click();
  await page.keyboard.type('Pagos');
  const ventas = page.getByRole('group', { name: 'Área Ventas' });
  const [a, b] = [
    await ventas.boundingBox(),
    await page.getByRole('group', { name: 'Área Pagos' }).boundingBox(),
  ];
  if (!a || !b) throw new Error('No se ven las áreas');
  expect(
    a.x + a.width < b.x || b.x + b.width < a.x || a.y + a.height < b.y || b.y + b.height < a.y,
  ).toBe(true);

  // Un clic en cualquier parte la elige, y desde ahí se le agregan tablas.
  await ventas.click({ position: { x: 200, y: 200 } });
  const barra = page.getByRole('region', { name: 'Área' });
  await expect(barra.getByLabel('Nombre del área')).toHaveValue('Ventas');
  await barra.getByRole('button', { name: 'Agregar tabla' }).click();
  await page.keyboard.type('pedido');
  await ventas.click({ position: { x: 300, y: 250 } });
  await barra.getByRole('radio', { name: 'rojo' }).check();
  await ventas.dblclick({ position: { x: 200, y: 200 } });
  await page.keyboard.type('cliente');

  // El panel empieza por las áreas, cada una con sus tablas.
  const grupos = panel(page).getByRole('heading', { level: 3 });
  await expect(grupos.nth(0)).toHaveText('Ventas2');
  await expect(grupos.nth(1)).toHaveText('Pagos0');
  await guardado(page);
  const { contenido } = await estado(page);
  expect(contenido.tablas).toHaveLength(2);
  expect(contenido.areas[0].color).toBe('rojo');
  expect(contenido.tablas[1].color).toBe('rojo');

  await ventas.click({ position: { x: 20, y: 280 } });
  await page.keyboard.press('Delete');
  await expect(ventas).toHaveCount(0);
  await expect(page.locator('.nodo')).toHaveCount(2);
});

test('una relación se crea de círculo a círculo y se edita desde su línea', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await abrirDiagrama(page, 'relaciones@x.com');
  await crearTabla(page, 'cliente', 200, 200);
  await crearTabla(page, 'pedido', 700, 200);
  await panel(page).getByRole('button', { name: 'Agregar campo' }).click();
  await page.keyboard.type('comprador');
  const campo = (tabla: string, i: number) => nodo(page, tabla).locator('li').nth(i);
  await arrastrar(
    page,
    campo('cliente', 0).locator('.react-flow__handle').last(),
    campo('pedido', 1).locator('.react-flow__handle').first(),
  );
  await expect(tarjeta(page).getByLabel('Clave en cliente', { exact: true })).toContainText(
    'id (PK)',
  );
  await expect(tarjeta(page).getByLabel('Clave foránea en pedido')).toContainText('comprador');
  await page.locator('.react-flow__pane').click({ position: { x: 20, y: 20 } });
  await expect(tarjeta(page)).toHaveCount(0);

  const linea = page.locator('.relacion');
  await expect(linea).toHaveAttribute('data-tipo', 'uno-muchos');
  await linea.locator('.pata').first().click();
  await tarjeta(page).getByRole('button', { name: 'Uno a uno' }).click();
  await expect(linea).toHaveAttribute('data-tipo', 'uno-uno');

  // Elegir otra clave foránea, y pasarla a la otra tabla.
  await tarjeta(page)
    .getByLabel('Clave foránea en pedido')
    .selectOption({ label: '+ Crear un campo nuevo' });
  await expect(nodo(page, 'pedido')).toContainText('cliente_id');
  await tarjeta(page).getByRole('button', { name: 'Invertir la relación' }).click();
  await expect(nodo(page, 'cliente')).toContainText('pedido_id');
  await expect(nodo(page, 'pedido')).not.toContainText('cliente_id');

  await tarjeta(page).getByRole('button', { name: 'Muchos a muchos' }).click();
  await expect(page.locator('.nodo')).toHaveCount(3);
  await expect(linea).toHaveCount(2);
  await expect(linea.first()).toHaveAttribute('data-tipo', 'muchos-muchos');
  await tarjeta(page).getByRole('button', { name: 'Borrar relación' }).click();
  await expect(linea).toHaveCount(1);
});

test('importa un script pegado, y otro desde un archivo junto a lo que ya había', async ({
  page,
}) => {
  await abrirDiagrama(page, 'importar@x.com');
  await page.getByRole('button', { name: 'Importar un script SQL' }).click();
  const dialogo = page.getByRole('dialog', { name: 'Importar un script SQL' });
  const importar = dialogo.getByRole('button', { name: 'Importar', exact: true });
  await expect(importar).toBeDisabled();
  await dialogo.getByLabel('Script SQL').fill('SELECT 1');
  await expect(dialogo.getByRole('status')).toHaveText(/No encontré nada que dibujar/);
  await dialogo.getByLabel('Script SQL').fill(`
    CREATE TABLE rol (id INT PRIMARY KEY, nombre VARCHAR(50));
    CREATE TABLE usuario (id INT PRIMARY KEY, rol_id INT, FOREIGN KEY (rol_id) REFERENCES rol (id));
    CREATE VIEW v AS SELECT * FROM rol;`);
  await expect(dialogo.getByRole('status')).toHaveText('2 tablas nuevas, 1 relación, 1 vista');
  await importar.click();
  await expect(nodo(page, 'usuario')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.relacion')).toHaveCount(1);
  await guardado(page);

  await menu(page, 'Importar un script SQL');
  const script = 'CREATE TABLE rol (x INT); CREATE TABLE año (rol_id INT REFERENCES rol (id));';
  await dialogo.getByLabel('Archivo del script').setInputFiles({
    name: 'copia.sql',
    mimeType: 'application/sql',
    // Como lo guarda PowerShell.
    buffer: Buffer.from(`\ufeff${script}`, 'utf16le'),
  });
  await expect(dialogo.getByText('copia.sql')).toBeVisible();
  await expect(dialogo.getByRole('status')).toHaveText('1 tabla nueva, 1 relación');
  await expect(dialogo.getByRole('listitem')).toHaveText(/rol ya está en el diagrama/);
  await importar.click();
  await expect(page.locator('.relacion')).toHaveCount(2);
  await expect(nodo(page, 'año')).toBeInViewport({ ratio: 1 });
  const separadas = await distancia(nodo(page, 'rol'), nodo(page, 'año'));
  expect(separadas[0]).toBeGreaterThan(0);

  await menu(page, 'Importar un script SQL');
  await dialogo.getByLabel('Reemplazar todo el diagrama').check();
  await dialogo.getByLabel('Script SQL').fill('CREATE TABLE sola (id INT PRIMARY KEY)');
  await expect(dialogo.getByRole('status')).toHaveText('1 tabla nueva');
  await importar.click();
  await expect(page.locator('.nodo')).toHaveCount(1);
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(page.locator('.nodo')).toHaveCount(3);
});

test('importa un script de PostgreSQL con su enum y su referencia', async ({ page }) => {
  await abrirDiagrama(page, 'importar-pg@x.com', 'En blanco', 'PostgreSQL');
  await page.getByRole('button', { name: 'Importar un script SQL' }).click();
  const dialogo = page.getByRole('dialog', { name: 'Importar un script SQL' });
  await dialogo.getByLabel('Script SQL').fill(`
    CREATE TYPE public.nivel AS ENUM ('bajo', 'alto');
    CREATE TABLE public.rol (id bigserial PRIMARY KEY, nivel public.nivel DEFAULT 'bajo'::public.nivel);
    CREATE TABLE public.usuario (id uuid PRIMARY KEY, rol_id bigint REFERENCES public.rol);`);
  await expect(dialogo.getByRole('status')).toHaveText('2 tablas nuevas, 1 relación, 1 tipo');
  await expect(dialogo.getByRole('listitem')).toHaveCount(0);
  await dialogo.getByRole('button', { name: 'Importar', exact: true }).click();
  await page.getByRole('button', { name: 'Script', exact: true }).click();
  const salida = page.getByRole('region', { name: 'Script PostgreSQL' });
  await expect(salida).toContainText("CREATE TYPE nivel AS ENUM ('bajo', 'alto');");
});

/** Lo propio de cada motor que se ve en su tienda: un tipo que ofrece y algo de su script. */
const TIENDAS = [
  ['MariaDB', 'UUID', 'COLLATE utf8mb4_unicode_ci'],
  ['SQLite', 'JSON', 'json_valid(extra)'],
  ['Oracle', 'JSON', 'CHECK (extra IS JSON)'],
  ['SQL Server', 'uniqueidentifier', 'uniqueidentifier NULL'],
] as const;

for (const [motor, tipo, texto] of TIENDAS) {
  test(`${motor}: la tienda se abre, se cambia y se vuelve a importar`, async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await abrirDiagrama(page, `${motor.replace(' ', '')}@x.com`, 'Tienda en línea', motor);
    await expect(alPie(page, 'Sin avisos')).toBeVisible();
    await nodo(page, 'pago').click({ position: { x: 60, y: 12 } });
    await panel(page).getByRole('button', { name: 'Agregar campo' }).click();
    await page.keyboard.type('extra');
    await panel(page).getByLabel('Tipo de extra').selectOption(tipo);
    await expect(nodo(page, 'pago')).toContainText(tipo);
    await expect(alPie(page, 'Sin avisos')).toBeVisible();

    await page.getByRole('button', { name: 'Script', exact: true }).click();
    const salida = page.getByRole('region', { name: `Script ${motor}` });
    await expect(salida.locator('pre')).toContainText(texto);
    const script = (await salida.locator('pre code').textContent()) ?? '';
    await salida.getByRole('button', { name: 'Cerrar' }).click();
    await guardado(page);
    const antes = await estado(page);
    await page.reload();
    await expect(page.locator('.relacion')).toHaveCount(antes.lineas);
    expect(await estado(page)).toEqual(antes);

    await menu(page, 'Importar un script SQL');
    const dialogo = page.getByRole('dialog', { name: 'Importar un script SQL' });
    await dialogo.getByLabel('Script SQL').fill(script);
    await dialogo.getByLabel('Reemplazar todo el diagrama').check();
    await expect(dialogo.getByRole('status')).toHaveText('6 tablas nuevas, 5 relaciones');
    await expect(dialogo.getByRole('listitem')).toHaveCount(0);
  });
}
