import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { alPie, menu, panelCambios, verCambios } from './ayuda.ts';
import { consultar, crearTienda, ejecutar } from './ayuda-sqlite.ts';

const CLAVE = 'una clave larga';
const SECRETO = 'contraseña-de-la-base-7';

test.use({ actionTimeout: 6000, viewport: { width: 1280, height: 605 } });

const nodo = (page: Page, nombre: string) =>
  page.getByRole('group', { name: `Tabla ${nombre}`, exact: true });
const panel = (page: Page) => page.getByRole('complementary', { name: 'Estructura' });
const dialogo = (page: Page) => page.getByRole('dialog');
const script = (page: Page) => page.locator('.salida pre');

async function nuevoDiagrama(page: Page, motor: string) {
  await page.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await page.getByLabel('Nombre').fill(`Con ${motor}`);
  await page.getByRole('button', { name: 'Crear proyecto' }).click();
  await page.getByRole('button', { name: 'Nuevo diagrama' }).click();
  await page.getByLabel('Nombre').fill('Ventas');
  await page.getByRole('radio', { name: motor }).check();
  await page.getByRole('radio', { name: 'En blanco', exact: true }).check();
  await page.getByRole('button', { name: 'Crear diagrama' }).click();
  await expect(page.getByRole('heading', { name: 'Ventas', exact: true })).toBeVisible();
}

/** La primera cuenta de la instalación administra. Otras pruebas pudieron crearla antes. */
async function entrarComoAdministrador(page: Page) {
  await page.goto('/registro');
  await page.waitForLoadState('networkidle');
  if (await page.getByText('será la administradora').isVisible()) {
    await page.getByLabel('Nombre').fill('Luis');
    await page.getByLabel('Correo').fill('luis@x.com');
    await page.getByLabel('Contraseña').fill(CLAVE);
    await page.getByRole('button', { name: 'Crear cuenta' }).click();
  } else {
    await page.goto('/entrar');
    await page.getByLabel('Correo').fill('luis@x.com');
    await page.getByLabel('Contraseña').fill(CLAVE);
    await page.getByRole('button', { name: 'Entrar' }).click();
  }
  await expect(page.getByRole('heading', { name: 'Proyectos', exact: true })).toBeVisible();
}

const cabe = async (page: Page) => {
  const caja = await dialogo(page).boundingBox();
  expect(caja?.y).toBeGreaterThanOrEqual(0);
  expect((caja?.y ?? 0) + (caja?.height ?? 0)).toBeLessThanOrEqual(605);
};

test('de un archivo de SQLite al script de cambios, y de vuelta', async ({ page }) => {
  await entrarComoAdministrador(page);
  await nuevoDiagrama(page, 'SQLite');
  const archivo = crearTienda();
  const abrir = async () => {
    await page.getByRole('button', { name: 'Base real' }).click();
    await page.getByLabel('Archivo de la base').setInputFiles(archivo);
  };
  await page.getByRole('button', { name: 'Leer una base que ya existe' }).click();
  await page.getByLabel('Archivo de la base').setInputFiles(archivo);
  await expect(dialogo(page)).toContainText('tienda.db tiene 2 tablas, 1 relación, 1 vista');
  await page.getByRole('button', { name: 'Dibujarla' }).click();
  await expect(nodo(page, 'pedido')).toBeVisible();

  // Al cambiar un nombre, la condición lo sigue.
  await nodo(page, 'cliente').click({ position: { x: 60, y: 12 } });
  await panel(page).getByLabel('Nombre del campo').nth(2).fill('credito');
  await page.keyboard.press('Tab');
  await page.getByRole('button', { name: 'Script', exact: true }).click();
  await expect(page.getByRole('radio', { name: 'Solo los cambios' })).toBeChecked();
  await expect(script(page)).toContainText('credito');
  await page.getByRole('radio', { name: 'Crear todo' }).check();
  await expect(script(page)).toContainText('CREATE TABLE');
  await page.getByRole('radio', { name: 'Solo los cambios' }).check();
  const descarga = page.waitForEvent('download');
  await page.getByRole('button', { name: /Descargar/ }).click();
  const bajado = await descarga;
  expect(bajado.suggestedFilename()).toBe('Ventas-cambios.sql');
  ejecutar(archivo, readFileSync(await bajado.path(), 'utf8'));
  expect(consultar(archivo, 'SELECT id, nombre, credito FROM cliente')).toEqual([
    { id: 1, nombre: 'Ana', credito: 10 },
  ]);

  // La base ya quedó como el diagrama.
  await abrir();
  await expect(dialogo(page)).toContainText('es igual al diagrama');
  await page.getByRole('button', { name: 'Listo' }).click();
  await expect(page.locator('.salida')).toContainText('no hay nada que cambiar');

  // Alguien cambia la base por su cuenta: se elige qué traer, y qué era lo mismo.
  ejecutar(
    archivo,
    `ALTER TABLE cliente ADD telefono TEXT; ALTER TABLE cliente RENAME COLUMN nombre TO nombre_completo;
     CREATE TABLE marca (id INTEGER PRIMARY KEY);`,
  );
  await abrir();
  await cabe(page);
  await page
    .getByLabel('Qué es nombre_completo')
    .selectOption({ label: 'Es nombre con otro nombre' });
  await expect(page.getByLabel('Qué es nombre_completo')).toHaveCount(0);
  await page.getByRole('checkbox', { name: /tabla marca/ }).uncheck();
  await page.getByRole('button', { name: 'Traer lo marcado (2)' }).click();
  await expect(nodo(page, 'cliente')).toContainText('telefono');
  await expect(nodo(page, 'cliente')).toContainText('nombre_completo');
  await expect(nodo(page, 'marca')).toHaveCount(0);
  // Lo que no se trajo se propone borrar, sin activarlo.
  await expect(script(page)).toContainText('-- DROP TABLE marca');
  await page.getByRole('button', { name: 'Ensayar', exact: true }).click();
  const ensayo = page.locator('.ensayo');
  await expect(ensayo).toContainText('Quedó como estaba antes', { timeout: 30_000 });
  await expect(ensayo).toContainText('Sigue pendiente lo que va comentado al final');
  await page.reload();
  await page.getByRole('button', { name: 'Script', exact: true }).click();
  await page.getByRole('radio', { name: 'Solo los cambios' }).check();
  await expect(script(page)).toContainText('-- DROP TABLE marca');

  await page.getByRole('button', { name: 'Base real' }).click();
  await page.getByLabel('Archivo de la base').setInputFiles({
    name: 'foto.db',
    mimeType: '',
    buffer: Buffer.from('esto no es una base'.repeat(20)),
  });
  await expect(page.getByRole('alert')).toContainText('no es una base de SQLite');
  await page.getByRole('button', { name: 'Olvidarla' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('radio', { name: 'Solo los cambios' })).toHaveCount(0);
});

/** La llena sin cifrar y con un puerto donde nadie contesta. */
async function llenarConexion(page: Page) {
  await page.getByLabel('Servidor', { exact: true }).fill('127.0.0.1');
  await page.getByLabel('Puerto').fill('1');
  await page.getByLabel('Base', { exact: true }).fill('tienda');
  await page.getByLabel('Usuario').fill('esquemia');
  await page.getByLabel('Contraseña', { exact: true }).fill(SECRETO);
  await page.getByLabel('Cifrado').selectOption('Sin cifrar');
}

test('las conexiones se guardan sin contar la contraseña y se borran', async ({ page }) => {
  const respuestas: string[] = [];
  page.on('response', async (r) => {
    if (r.url().includes('/api/')) respuestas.push(await r.text().catch(() => ''));
  });
  await entrarComoAdministrador(page);
  await nuevoDiagrama(page, 'PostgreSQL');
  await page.getByRole('button', { name: 'Base real' }).click();
  await cabe(page);
  await page.getByRole('button', { name: 'Conectar y leer' }).click();
  await expect(page.getByLabel('Servidor', { exact: true })).toHaveAccessibleDescription(
    /nombre o la dirección/,
  );
  await llenarConexion(page);
  await page.getByText('Crear una cuenta que solo vea la estructura').click();
  await expect(dialogo(page)).toContainText('CREATE ROLE esquemia LOGIN');
  await page.getByRole('button', { name: 'Conectar y leer' }).click();
  await expect(page.getByRole('alert')).toContainText('marca que lo aceptas');
  await page.getByLabel('Acepto que la contraseña').check();
  await page.getByRole('button', { name: 'Conectar y leer' }).click();
  await expect(page.getByRole('alert')).toContainText('127.0.0.1:1 no responde');

  // No se marcó guardarla: solo dura lo que el diálogo. Marcada, se queda.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Base real' }).click();
  await expect(page.getByLabel('Contraseña', { exact: true })).toHaveValue('');
  await page.getByLabel('Contraseña', { exact: true }).fill(SECRETO);
  await page.getByRole('checkbox', { name: /Guardar la contraseña/ }).check();
  await expect(dialogo(page)).toContainText('quien se lleve el servidor entero');
  await page.getByRole('button', { name: 'Leer la base' }).click();
  await expect(page.getByRole('alert')).toContainText('no responde');
  await expect(dialogo(page)).toContainText('Se usa la contraseña guardada.');
  await page.getByRole('button', { name: 'Dejar de guardarla' }).click();
  await expect(page.getByLabel('Contraseña', { exact: true })).toBeVisible();

  // Los datos secretos de una nube no se alcanzan nunca.
  await page.getByRole('button', { name: 'Cambiar tienda' }).click();
  await page.getByLabel('Servidor', { exact: true }).fill('169.254.169.254');
  await page.getByRole('button', { name: 'Guardar y leer' }).click();
  await expect(page.getByRole('alert')).toContainText('no permite conectarse');

  await page.getByRole('button', { name: 'Borrar tienda' }).click();
  await page.getByRole('button', { name: 'Borrar', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Conectar y leer' })).toBeVisible();
  expect(respuestas.join('\n')).not.toContain(SECRETO);
});

test('cada quien usa las bases del proyecto según su nivel y su papel', async ({
  page,
  browser,
}) => {
  await entrarComoAdministrador(page);
  await page.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await page.getByLabel('Nombre').fill('Bodega');
  await page.getByRole('button', { name: 'Crear proyecto' }).click();

  await page.getByRole('link', { name: 'Bases' }).click();
  // Se guarda aunque no conteste, y se corrige en el mismo diálogo.
  await page.getByRole('button', { name: 'Nueva conexión' }).click();
  await cabe(page);
  await page.getByLabel('Motor').selectOption('PostgreSQL');
  await llenarConexion(page);
  await page.getByLabel('Acepto que la contraseña').check();
  await page.getByRole('checkbox', { name: /Guardar la contraseña/ }).check();
  await page.getByRole('button', { name: 'Guardar y probar' }).click();
  await expect(page.getByRole('alert')).toContainText('La conexión quedó guardada');
  await page.keyboard.press('Escape');
  const bases = (p: Page) => p.getByRole('region', { name: 'Bases' });
  await expect(bases(page).getByRole('listitem')).toHaveCount(1);

  const contexto = await browser.newContext({
    extraHTTPHeaders: { 'x-forwarded-for': '10.9.0.1' },
  });
  const irene = await contexto.newPage();
  await irene.goto('/registro');
  await irene.getByLabel('Nombre').fill('Irene');
  await irene.getByLabel('Correo').fill('irene@x.com');
  await irene.getByLabel('Contraseña').fill(CLAVE);
  await irene.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(irene.getByRole('heading', { name: 'Proyectos', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Compartir' }).click();
  await page.getByLabel('Correo de su cuenta').fill('irene@x.com');
  await dialogo(page).getByRole('button', { name: 'Compartir' }).click();
  await expect(dialogo(page)).toContainText('irene@x.com');
  await page.keyboard.press('Escape');

  // Como usuaria, la usa pero no la cambia ni crea otras.
  await irene.reload();
  await irene.getByRole('link', { name: 'Bodega' }).click();
  await irene.getByRole('link', { name: 'Bases 1' }).click();
  await expect(bases(irene)).toContainText('esquemia@127.0.0.1:1/tienda');
  await bases(irene).getByRole('button', { name: 'Opciones de tienda' }).click();
  await expect(irene.locator('.menu-lista')).toHaveText('Crear diagrama');
  await bases(irene).getByRole('button', { name: 'Crear diagrama' }).click();
  await expect(dialogo(irene)).toContainText('Se usa la contraseña guardada.');
  await expect(dialogo(irene).getByRole('button', { name: 'Nueva conexión' })).toHaveCount(0);
  await irene.getByRole('button', { name: 'Leer la base' }).click();
  await expect(irene.getByRole('alert')).toContainText('no responde');

  // Con el nivel de conectar, crea y cambia. Al quitárselo se avisa de las que creó.
  await page.goto('/administracion');
  await page.getByLabel('Nivel de Irene').selectOption('Conecta bases');
  await expect(dialogo(page)).toContainText('Dáselo solo a alguien de confianza');
  await page.getByRole('button', { name: 'Cambiar nivel' }).click();
  await expect(page.getByLabel('Nivel de Irene')).toHaveValue('conecta');
  await irene.reload();
  await bases(irene).getByRole('button', { name: 'Nueva conexión' }).click();
  await llenarConexion(irene);
  await irene.getByLabel('Nombre para reconocerla').fill('la de Irene');
  await irene.getByLabel('Contraseña', { exact: true }).fill('');
  await irene.getByLabel('Acepto que la contraseña').check();
  await irene.getByRole('button', { name: 'Guardar y probar' }).click();
  await expect(bases(irene).getByRole('listitem')).toHaveCount(2);
  await expect(bases(irene)).toContainText('Pide la contraseña');

  await page.reload();
  await page.getByLabel('Nivel de Irene').selectOption('Usuario');
  await page.getByRole('checkbox', { name: /Borrar/ }).check();
  await page.getByRole('button', { name: 'Cambiar nivel' }).click();
  await expect(page.getByLabel('Nivel de Irene')).toHaveValue('usuario');
  await irene.reload();
  await expect(bases(irene).getByRole('listitem')).toHaveCount(1);
  await expect(bases(irene).getByRole('button', { name: 'Nueva conexión' })).toHaveCount(0);
  await contexto.close();
});

test('un script importado también sirve para sacar los cambios', async ({ page }) => {
  await entrarComoAdministrador(page);
  await nuevoDiagrama(page, 'MySQL');
  await menu(page, 'Importar un script SQL');
  await page
    .getByRole('textbox', { name: 'Script SQL' })
    .fill('CREATE TABLE t (id INT PRIMARY KEY, precio INT, CONSTRAINT ck CHECK (precio > 0));');
  await page.getByRole('checkbox', { name: /Es la base que ya tengo/ }).check();
  await cabe(page);
  await dialogo(page).getByRole('button', { name: 'Importar', exact: true }).click();
  await nodo(page, 't').click({ position: { x: 60, y: 12 } });
  await panel(page).getByRole('button', { name: 'Agregar campo' }).click();
  await page.keyboard.type('nuevo');
  await page.getByRole('button', { name: 'Script', exact: true }).click();
  await expect(script(page)).toContainText('ALTER TABLE `t`');
  await expect(script(page)).toContainText('ADD COLUMN `nuevo`');
  await expect(script(page)).not.toContainText('CREATE TABLE');
});

test('los consejos se arreglan con un botón, y se pueden callar', async ({ page }) => {
  await entrarComoAdministrador(page);
  await nuevoDiagrama(page, 'PostgreSQL');
  await menu(page, 'Importar un script SQL');
  await page.getByRole('textbox', { name: 'Script SQL' }).fill(
    `CREATE TABLE cliente (id integer PRIMARY KEY, activo boolean);
     CREATE INDEX ix_activo ON cliente (activo);
     CREATE TABLE pedido (id integer PRIMARY KEY, cliente_id integer REFERENCES cliente (id));`,
  );
  await page.getByRole('checkbox', { name: /Es la base que ya tengo/ }).check();
  await dialogo(page).getByRole('button', { name: 'Importar', exact: true }).click();
  await alPie(page, '2 avisos').click();
  const panelProblemas = page.getByRole('complementary', { name: 'Avisos' });
  await expect(panelProblemas).toContainText('Relaciones sin índice en la base');
  await page.getByRole('button', { name: 'Agregar el índice' }).click();
  await expect(panelProblemas).not.toContainText('Relaciones sin índice en la base');
  await panelProblemas
    .getByRole('button', { name: /^No avisar más/ })
    .first()
    .click();
  await expect(alPie(page, 'Sin avisos')).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Guardado');
  await page.reload();
  await alPie(page, 'Sin avisos').click();
  await panelProblemas.getByRole('button', { name: 'Volver a mostrar' }).click();
  await expect(alPie(page, '1 aviso')).toBeVisible();
  // El consejo no estorba al script.
  await page.getByRole('button', { name: 'Script', exact: true }).click();
  await expect(script(page)).toContainText('CREATE INDEX');
});

test('avisa cuando la base y el diagrama dejan de coincidir', async ({ page }) => {
  await entrarComoAdministrador(page);
  await nuevoDiagrama(page, 'PostgreSQL');
  const diagrama = page.url().split('/').at(-1);
  await menu(page, 'Importar un script SQL');
  await page
    .getByRole('textbox', { name: 'Script SQL' })
    .fill('CREATE TABLE cliente (id integer PRIMARY KEY, nombre text);');
  await page.getByRole('checkbox', { name: /Es la base que ya tengo/ }).check();
  await dialogo(page).getByRole('button', { name: 'Importar', exact: true }).click();
  await expect(nodo(page, 'cliente')).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Guardado');

  // Aquí no hay una base que contestar: se guarda lo que habría leído de una.
  const { proyecto } = await (await page.request.get(`/api/diagramas/${diagrama}`)).json();
  const { id } = await (
    await page.request.post(`/api/proyectos/${proyecto.id}/conexiones`, {
      data: {
        nombre: 'tienda',
        motor: 'postgresql',
        servidor: '127.0.0.1',
        puerto: 1,
        base: 'tienda',
        esquema: '',
        usuario: 'esquemia',
        cifrado: 'no',
        ca: '',
        contrasena: SECRETO,
      },
    })
  ).json();
  const ruta = `/api/diagramas/${diagrama}/foto`;
  const { foto } = await (await page.request.get(ruta)).json();
  await page.request.put(`${ruta}?conexion=${id}`, { data: foto });

  await page.reload();
  const base = page.getByRole('complementary', { name: 'Base real' });
  await alPie(page, 'tienda: sin diferencias').click();
  await expect(base).toContainText('Ninguna');
  await page.getByRole('checkbox', { name: /Revisar cada día/ }).click();
  await expect(page.getByRole('checkbox', { name: /Revisar cada día/ })).toBeChecked();
  await page.getByRole('button', { name: 'Comparar ahora' }).click();
  await expect(page.getByRole('alert')).toContainText('no responde');
  await page.keyboard.press('Escape');

  // Un cambio recién hecho no molesta: se ve al preguntar.
  await nodo(page, 'cliente').click({ position: { x: 60, y: 12 } });
  await panel(page).getByLabel('Nombre del campo').nth(1).fill('nombre_completo');
  await page.keyboard.press('Tab');
  // Viene de una base: el cambio empieza una propuesta, y cuenta cuando se aplica.
  await page.getByRole('button', { name: 'Entendido' }).click();
  await verCambios(page);
  const barra = panelCambios(page);
  await expect(barra).toContainText('nombre_completo');
  await barra.getByRole('button', { name: 'Aplicar al diagrama' }).click();
  await expect(page.getByText('ya está en el diagrama')).toBeVisible();
  await alPie(page, 'tienda: 1 diferencia').click();
  await expect(base).toContainText('Un cambio del diagrama no está en la base, desde hoy');
  await page.getByRole('button', { name: 'Ver las diferencias' }).click();
  await expect(dialogo(page)).toContainText('nombre_completo');
  await page.keyboard.press('Escape');

  // Sin conexión deja de revisarse, y se dice en los dos lados.
  await page.request.delete(`/api/conexiones/${id}`);
  await page.getByRole('link', { name: 'Con PostgreSQL' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Ventas' })).toContainText(
    'Sin revisar',
  );
  await page.getByRole('link', { name: 'Ventas' }).click();
  await expect(page.locator('.editor-pista')).toContainText('se borró la conexión');
  await page.getByRole('button', { name: 'Ver', exact: true }).click();
  await page.getByRole('checkbox', { name: /Revisar cada día/ }).click();
  await expect(page.getByRole('checkbox', { name: /Revisar cada día/ })).toHaveCount(0);
});
