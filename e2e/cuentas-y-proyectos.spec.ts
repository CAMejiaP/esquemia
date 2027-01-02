import { expect, type Page, test } from '@playwright/test';
import { enIngles } from './ingles.ts';

const CLAVE = 'una clave larga';

async function registrar(page: Page, nombre: string, correo: string) {
  await page.goto('/registro');
  await page.getByLabel('Nombre').fill(nombre);
  await page.getByLabel('Correo').fill(correo);
  await page.getByLabel('Contraseña').fill(CLAVE);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByRole('heading', { name: 'Proyectos', exact: true })).toBeVisible();
}

/** La cuenta está detrás de su nombre. */
async function cuenta(page: Page, nombre: string, opcion = 'Tu cuenta') {
  await page.getByRole('banner').getByRole('button', { name: nombre }).click();
  await page.getByRole('link', { name: opcion }).click();
}

/** Lo que se elige una sola vez, después de crear la primera cuenta. */
async function preparar(page: Page) {
  const paso = (nombre: string) => page.getByRole('heading', { name: nombre, exact: true });
  const continuar = () => page.getByRole('button', { name: 'Continuar' }).click();
  await expect(paso('Idioma y apariencia')).toBeVisible();
  // En inglés está todo, y se cambia aquí mismo.
  await page.getByRole('radio', { name: 'English' }).check();
  for (let i = 0; i < 4; i++) {
    await page.locator('.preparar-pasos button').nth(i).click();
    await enIngles(page);
    if (i < 2) continue;
    // Con todos los campos a la vista también cabe en un teléfono.
    await page.getByRole('radio', { name: i === 2 ? 'OpenLDAP' : 'SMTP' }).check();
    await page.locator('details').evaluateAll((todos) => {
      for (const d of todos) d.setAttribute('open', '');
    });
    await enIngles(page);
    await page.setViewportSize({ width: 390, height: 800 });
    const sobra = () => document.documentElement.scrollWidth - innerWidth;
    expect(await page.evaluate(sobra)).toBeLessThanOrEqual(0);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.locator('.segmentos-campo input').first().check();
  }
  await page.locator('.preparar-pasos button').first().click();
  await page.getByRole('radio', { name: 'Español' }).check();

  // Sin terminar, al volver sigue pendiente.
  await page.reload();
  await continuar();
  await expect(paso('Quién puede entrar')).toBeFocused();
  await expect(page.getByRole('radio', { name: 'Nadie más, por ahora' })).toBeChecked();
  await page.getByRole('radio', { name: 'Cualquiera que abra esta dirección' }).check();
  await continuar();
  await expect(paso('Usuarios de tu organización')).toBeVisible();
  await page.getByRole('radio', { name: 'Active Directory' }).check();
  await continuar();
  // Lo que falta se dice en su campo, y se puede seguir sin conectar nada.
  await expect(page.getByLabel('Servidor')).toHaveAttribute('aria-invalid', 'true');
  // Pasando a otro por la lista también se guarda: si no se puede, vuelve a donde falta algo.
  await page.locator('.preparar-pasos button').nth(3).click();
  await page.getByRole('button', { name: 'Terminar y entrar' }).click();
  await expect(paso('Usuarios de tu organización')).toBeVisible();
  await expect(page.getByLabel('Servidor')).toHaveAttribute('aria-invalid', 'true');
  await page.getByRole('radio', { name: 'No usar' }).check();
  await continuar();
  await expect(paso('Correo de Esquemia')).toBeVisible();
  await page.getByRole('button', { name: 'Terminar y entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Proyectos', exact: true })).toBeVisible();
  await page.reload();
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

  await preparar(page);

  // La única cuenta no puede quedarse sin administrar, y borrarla deja vacía la instalación.
  await cuenta(page, 'Luis', 'Administración');
  await expect(page.getByLabel('Nivel de Luis')).toBeDisabled();
  await expect(page.getByLabel('Nivel de Luis')).toHaveAccessibleDescription(/nombra antes a otra/);
  await cuenta(page, 'Luis');
  await page.getByRole('button', { name: 'Borrar mi cuenta' }).click();
  await expect(page.getByRole('dialog')).toContainText('Esquemia queda vacía');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('link', { name: 'Proyectos' }).click();

  await page.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await page.getByLabel('Nombre').fill('Tienda');
  await page.getByRole('button', { name: 'Crear proyecto' }).click();
  await expect(page.getByRole('heading', { name: 'Tienda' })).toBeVisible();

  // Todas las pantallas miden lo mismo, tengan o no barra de desplazamiento.
  const medidas = new Set<string>();
  const pestanas = new Set<number | undefined>();
  const vacios = new Set<string>();
  const direccionProyecto = new URL(page.url()).pathname;
  for (const ruta of [
    '/',
    direccionProyecto,
    `${direccionProyecto}?ver=bases`,
    `${direccionProyecto}?ver=propuestas`,
    '/administracion',
    '/perfil',
  ]) {
    await page.goto(ruta);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const sitio = await page.getByRole('main').boundingBox();
    const suCuenta = await page.getByRole('button', { name: 'Luis' }).boundingBox();
    medidas.add(`${sitio?.x} ${sitio?.y} ${sitio?.width} ${suCuenta?.x}`);
    if (ruta.startsWith(direccionProyecto)) {
      const partes = page.getByRole('navigation', { name: 'Partes del proyecto' });
      pestanas.add((await partes.boundingBox())?.y);
      vacios.add(JSON.stringify(await page.locator('.vacio').boundingBox()));
    }
    // En un teléfono, nada se sale por el lado.
    await page.setViewportSize({ width: 390, height: 800 });
    const sobra = () => {
      const { scrollWidth, clientWidth } = document.documentElement;
      return scrollWidth - clientWidth;
    };
    await expect.poll(() => page.evaluate(sobra), ruta).toBeLessThanOrEqual(0);
    await page.setViewportSize({ width: 1280, height: 720 });
  }
  expect([...medidas]).toHaveLength(1);
  expect([...pestanas]).toHaveLength(1);
  expect([...vacios]).toHaveLength(1);
  await page.goto(direccionProyecto);

  // Quien conecta bases tiene una opción más, y también cabe.
  await page.setViewportSize({ width: 1280, height: 605 });
  await page.getByRole('button', { name: 'Nuevo diagrama' }).click();
  await expect(page.getByRole('radio', { name: 'Desde una base que ya existe' })).toBeVisible();
  expect(
    await page.locator('.dialogo-cuerpo').evaluate((e) => e.scrollHeight - e.clientHeight),
  ).toBe(0);
  // Al cambiar de opción, la ventana no cambia de tamaño y el nombre no se mueve.
  const ventanas = new Set<string>();
  for (const name of ['Desde una base que ya existe', 'En blanco o con']) {
    await page.getByRole('radio', { name }).check();
    const ventana = await page.getByRole('dialog').boundingBox();
    const campo = await page.getByLabel('Nombre', { exact: true }).boundingBox();
    ventanas.add(JSON.stringify([ventana, campo]));
  }
  expect([...ventanas], [...ventanas].join()).toHaveLength(1);
  await page.getByLabel('Nombre').fill('Eventos');
  await page.getByRole('radio', { name: 'MongoDB' }).check();
  await page.getByRole('button', { name: 'Crear diagrama' }).click();
  await page.getByRole('link', { name: 'Tienda', exact: true }).click();
  await expect(
    page
      .getByRole('listitem')
      .filter({ hasText: 'Eventos' })
      .getByTitle(/^MongoDB/),
  ).toBeVisible();

  await page.reload();
  await expect(page.getByText('Eventos')).toBeVisible();
  const direccion = page.url();

  // Otra persona, en otro navegador, no lo ve.
  const otro = await browser.newContext();
  const ana = await otro.newPage();
  await registrar(ana, 'Luis', 'ana@x.com');
  await expect(ana.getByText('Todavía no tienes proyectos')).toBeVisible();
  await ana.getByRole('banner').getByRole('button', { name: 'Luis' }).click();
  await expect(ana.getByRole('link', { name: 'Tu cuenta' })).toBeVisible();
  await expect(ana.getByRole('link', { name: 'Administración' })).toHaveCount(0);
  await ana.goto(direccion);
  await expect(
    ana.getByRole('heading', { name: 'Este enlace no se puede abrir con tu cuenta' }),
  ).toBeVisible();

  // Con más cuentas, la única administradora no puede irse: lo dice antes de pedir la contraseña.
  await page.goto('/perfil');
  await page.getByRole('button', { name: 'Borrar mi cuenta' }).click();
  await expect(page.getByRole('dialog')).toContainText('Nombra a otra antes de borrarla');
  await expect(page.getByRole('dialog').getByLabel('Tu contraseña')).toHaveCount(0);
  await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click();

  // La administración le entrega un enlace para cambiar la contraseña.
  await cuenta(page, 'Luis', 'Administración');
  const fila = page.getByRole('row').filter({ hasText: 'ana@x.com' });
  await fila.getByRole('button', { name: 'Enlace de contraseña' }).click();
  const enlace = await page.getByRole('textbox', { name: 'Enlace' }).inputValue();
  await ana.goto(enlace);
  await ana.getByLabel('Contraseña nueva').fill('otra clave larga');
  await ana.getByRole('button', { name: 'Cambiar contraseña' }).click();
  await ana.getByRole('link', { name: 'Entrar con la nueva' }).click();
  await ana.getByLabel('Correo').fill('ana@x.com');
  await ana.getByLabel('Contraseña').fill(CLAVE);
  await ana.getByRole('button', { name: 'Iniciar sesión' }).click();
  await expect(ana.getByRole('alert')).toContainText('no son correctos');
  await ana.getByLabel('Contraseña').fill('otra clave larga');
  await ana.getByRole('button', { name: 'Iniciar sesión' }).click();
  await expect(ana.getByRole('heading', { name: 'Proyectos', exact: true })).toBeVisible();

  // Borrar la cuenta la deja fuera.
  await cuenta(ana, 'Luis');
  await ana.getByRole('button', { name: 'Borrar mi cuenta' }).click();
  await ana.getByRole('dialog').getByLabel('Tu contraseña').fill('otra clave larga');
  await ana.getByRole('dialog').getByRole('button', { name: 'Borrar mi cuenta' }).click();
  await expect(ana.getByRole('heading', { name: 'Iniciar sesión' })).toBeVisible();
  await otro.close();
});

test('compartir un proyecto para verlo o para editarlo', async ({ page, browser }) => {
  await registrar(page, 'Dora', 'dora@x.com');
  const otro = await browser.newContext();
  const beto = await otro.newPage();
  await registrar(beto, 'Beto', 'beto@x.com');

  await page.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await page.getByLabel('Nombre').fill('Escuela');
  await page.getByRole('button', { name: 'Crear proyecto' }).click();
  await page.getByRole('button', { name: 'Nuevo diagrama' }).click();
  await page.getByLabel('Nombre').fill('Notas');
  await page.getByRole('radio', { name: 'Tienda' }).check();
  await page.getByRole('button', { name: 'Crear diagrama' }).click();
  await page.getByRole('link', { name: 'Escuela', exact: true }).click();

  await page.getByRole('button', { name: 'Compartir' }).click();
  const dialogo = page.getByRole('dialog');
  await dialogo.getByLabel('Correo de su cuenta').fill('nadie@x.com');
  await dialogo.getByRole('button', { name: 'Compartir', exact: true }).click();
  await expect(dialogo.getByLabel('Correo de su cuenta')).toHaveAccessibleDescription(/Nadie/);
  await dialogo.getByLabel('Correo de su cuenta').fill('beto@x.com');
  await dialogo.getByLabel('Qué puede hacer', { exact: true }).selectOption('lector');
  await dialogo.getByRole('button', { name: 'Compartir', exact: true }).click();
  await expect(dialogo.getByLabel('Qué puede hacer Beto')).toHaveValue('lector');

  // Lector: recorre el diagrama y ve el script, sin nada con qué cambiarlo.
  await beto.reload();
  await expect(beto.getByText('De Dora')).toBeVisible();
  await beto.getByRole('link', { name: 'Escuela' }).click();
  await expect(beto.getByText('Solo puedes verlo')).toBeVisible();
  await expect(beto.getByRole('button', { name: 'Nuevo diagrama' })).toHaveCount(0);
  await expect(beto.getByRole('button', { name: 'Opciones de Notas' })).toHaveCount(0);
  await beto.getByRole('link', { name: 'Notas' }).click();
  await expect(beto.getByText('Solo lectura')).toBeVisible();
  await expect(beto.getByRole('button', { name: 'Nueva tabla' })).toHaveCount(0);
  const producto = beto.getByRole('group', { name: 'Tabla producto', exact: true });
  await producto.click({ position: { x: 60, y: 12 } });
  const panel = beto.getByRole('complementary', { name: 'Estructura' });
  await expect(panel.getByLabel('Tabla', { exact: true })).toHaveValue('producto');
  await expect(panel.getByLabel('Tabla', { exact: true })).not.toBeEditable();
  await expect(panel.getByRole('button', { name: 'Agregar campo' })).toHaveCount(0);
  await panel
    .getByRole('button', { name: /^Atributos de/ })
    .first()
    .click();
  await expect(panel.getByRole('checkbox', { name: 'Único' })).toBeDisabled();
  await beto.locator('.react-flow__pane').click({ position: { x: 5, y: 5 } });
  await producto.click({ position: { x: 60, y: 12 } });
  await producto.focus();
  await beto.keyboard.press('Delete');
  await expect(producto).toBeVisible();
  await beto.getByRole('button', { name: 'Script' }).click();
  await expect(beto.locator('pre').last()).toContainText('CREATE TABLE');

  // Editor: ya puede cambiarlo.
  await dialogo.getByLabel('Qué puede hacer Beto').selectOption('editor');
  await expect(dialogo.getByLabel('Qué puede hacer Beto')).toHaveValue('editor');
  await beto.reload();
  await beto.getByRole('button', { name: 'Nueva tabla' }).click();
  await expect(beto.getByRole('status')).toHaveText('Guardado');
  await beto.getByRole('link', { name: 'Escuela', exact: true }).click();
  await beto.getByRole('button', { name: 'Opciones de Notas' }).click();
  await expect(beto.locator('.menu-lista')).toHaveText('Renombrar');

  // Dora borra su cuenta y le deja el proyecto.
  await dialogo.getByRole('button', { name: 'Cerrar' }).click();
  await cuenta(page, 'Dora');
  await page.getByRole('button', { name: 'Borrar mi cuenta' }).click();
  await expect(dialogo.getByLabel('Escuela')).toContainText('Beto (beto@x.com)');
  await dialogo.getByLabel('Tu contraseña').fill(CLAVE);
  await dialogo.getByRole('button', { name: 'Borrar mi cuenta' }).click();
  await expect(page.getByRole('heading', { name: 'Iniciar sesión' })).toBeVisible();
  await beto.reload();
  await expect(beto.getByRole('button', { name: 'Compartir' })).toBeVisible();
  await expect(beto.getByRole('link', { name: 'Notas' })).toBeVisible();
  await otro.close();
});

test('el menú de un diagrama nuevo cabe en una pantalla baja', async ({ page }) => {
  await page.setExtraHTTPHeaders({ 'x-forwarded-for': '10.0.2.1' });
  await registrar(page, 'Eva', 'eva@x.com');
  await page.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await page.getByLabel('Nombre').fill('Tienda');
  await page.getByRole('button', { name: 'Crear proyecto' }).click();

  await page.setViewportSize({ width: 1280, height: 605 });
  await page.getByRole('button', { name: 'Nuevo diagrama' }).click();
  const dialogo = page.getByRole('dialog');
  const cuerpo = dialogo.locator('.dialogo-cuerpo');
  await expect(page.getByLabel('Nombre')).toBeFocused();
  expect(await cuerpo.evaluate((e) => e.scrollHeight - e.clientHeight)).toBe(0);
  const alturas = await dialogo
    .getByRole('group', { name: 'Motor' })
    .locator('label')
    .evaluateAll((motores) => motores.map((m) => m.getBoundingClientRect().height));
  expect(alturas).toHaveLength(7);
  expect(Math.max(...alturas) - Math.min(...alturas)).toBeLessThan(1);

  // En una todavía más baja se desplaza el contenido, y crear sigue a la vista.
  await page.setViewportSize({ width: 1280, height: 420 });
  expect(await cuerpo.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeGreaterThan(0);
  await expect(dialogo.getByRole('button', { name: 'Crear diagrama' })).toBeInViewport({
    ratio: 1,
  });

  // Con el teclado también se elige, y se ve qué trae cada uno.
  await dialogo.getByRole('radio', { name: 'MySQL' }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(dialogo.getByRole('radio', { name: 'MongoDB' })).toBeChecked();
  await expect(dialogo.getByText('Colecciones, validaciones y script para mongosh')).toBeVisible();
});

test('con muchos proyectos, la lista va por páginas que caben en la ventana', async ({ page }) => {
  await page.setExtraHTTPHeaders({ 'x-forwarded-for': '10.0.2.2' });
  await page.setViewportSize({ width: 1280, height: 605 });
  await registrar(page, 'Flor', 'flor@x.com');
  await page.evaluate(async () => {
    const crear = async (ruta: string, datos: object) => {
      const r = await fetch(`/api${ruta}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(datos),
      });
      if (!r.ok) throw new Error(await r.text());
      return (await r.json()) as { id: number };
    };
    for (let n = 1; n <= 40; n++) {
      const nombre = `Proyecto ${String(n).padStart(2, '0')}`;
      const { id } = await crear('/proyectos', { nombre, descripcion: '' });
      const motor = n % 2 ? 'mysql' : 'oracle';
      if (n < 3) await crear(`/proyectos/${id}/diagramas`, { nombre: `Nómina ${n}`, motor });
    }
  });
  await page.reload();
  const lista = page.getByRole('list', { name: 'Proyectos' }).getByRole('listitem');
  const cabe = () =>
    expect
      .poll(() => page.evaluate(() => document.documentElement.scrollHeight - innerHeight))
      .toBeLessThanOrEqual(0);
  await expect(page.getByText('1 a 12 de 40')).toBeVisible();
  await expect(lista).toHaveCount(12);
  await cabe();
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Siguiente' }).click();
  await expect(page.getByRole('button', { name: 'Siguiente' })).toBeDisabled();
  await expect(page.getByText('37 a 40 de 40')).toBeVisible();
  await expect(lista).toHaveCount(4);

  // En lista también cabe, y se queda así la próxima vez.
  await page.getByRole('button', { name: 'Ver en lista' }).click();
  await page.reload();
  await expect(page.getByText('1 a 10 de 40')).toBeVisible();
  await cabe();

  // Busca también adentro, y lleva derecho al diagrama.
  const buscar = page.getByRole('searchbox', { name: 'Buscar proyecto, diagrama o base' });
  await buscar.fill('nomina');
  await expect(lista).toHaveCount(2);
  await page.getByLabel('Motor').selectOption('Oracle');
  await expect(lista).toHaveCount(1);
  await expect(lista.getByRole('link', { name: 'Diagrama: Nómina 2' })).toBeVisible();

  // Al volver de un proyecto sigue la búsqueda, y de uno se salta a otro.
  await lista.getByRole('link', { name: 'Proyecto 02' }).click();
  await expect(
    page
      .getByRole('listitem')
      .filter({ hasText: 'Nómina 2' })
      .getByTitle(/^Oracle/),
  ).toBeVisible();

  // La barra del editor va en una fila, y su marco no se queda en la lista al volver.
  await page.getByRole('link', { name: 'Nómina 2' }).click();
  const barra = page.locator('.pestanas-editor');
  await expect(barra).toBeVisible();
  expect((await barra.boundingBox())?.height).toBeLessThan(60);
  // En un teléfono de 360 píxeles se llega a todos los botones.
  await page.setViewportSize({ width: 360, height: 740 });
  await expect(page.getByRole('button', { name: 'Script', exact: true })).toBeInViewport({
    ratio: 1,
  });
  await expect(barra.getByRole('button', { name: 'Ordenar' })).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 1280, height: 605 });
  await page.goBack();
  await page.goBack();
  await expect(buscar).toHaveValue('nomina');
  await expect(page.locator('.barra-lista')).toHaveCSS('border-top-width', '0px');
  await buscar.fill('no existe');
  await expect(page.getByText('No hay proyectos con esos filtros.')).toBeVisible();
  await page.getByRole('button', { name: 'Quitarlos' }).click();
  await expect(lista).toHaveCount(10);
  await page.getByRole('link', { name: 'Proyecto 40' }).click();
  await page.getByRole('button', { name: 'Ir a otro proyecto' }).click();
  await page.getByRole('searchbox', { name: 'Buscar proyecto' }).fill('07');
  await page.getByRole('link', { name: 'Proyecto 07' }).click();
  await expect(page.getByRole('heading', { name: 'Proyecto 07' })).toBeVisible();
});
