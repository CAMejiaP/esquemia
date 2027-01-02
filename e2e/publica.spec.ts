import { type ChildProcess, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Browser, expect, type Page, test } from '@playwright/test';

/** Una instalación abierta a cualquiera, con todo lo que la protege encendido. */
const [PUERTO, APARTE] = [3102, 3103];
const FUERA = `http://localhost:${PUERTO}`;
const DENTRO = `http://localhost:${APARTE}`;
const CLAVE = 'una clave larga';
const carpeta = mkdtempSync(join(tmpdir(), 'esquemia-publica-'));
let servidor: ChildProcess;

test.beforeAll(async ({ request }) => {
  servidor = spawn(process.execPath, ['paquetes/servidor/src/index.ts'], {
    env: {
      ...process.env,
      PUERTO: `${PUERTO}`,
      PUERTO_ADMINISTRACION: `${APARTE}`,
      CARPETA_DATOS: carpeta,
      MB_POR_CUENTA: '50',
      MAXIMO_CUENTAS: '5',
      SIN_CONEXIONES: 'si',
      TURNSTILE_SITIO: 'sitio-de-prueba',
      TURNSTILE_SECRETA: 'secreta-de-prueba',
      CONTACTO_PRIVACIDAD: 'hola@ejemplo.com',
      DIAS_DE_COPIAS: '30',
    },
    stdio: 'ignore',
  });
  await expect
    .poll(() =>
      request.get(`${DENTRO}/api/salud`).then(
        (r) => r.ok(),
        () => false,
      ),
    )
    .toBe(true);
  // Por dentro no hay que demostrar que se es una persona.
  for (const nombre of ['Luis', 'Ana', 'Beto']) {
    const data = { nombre, correo: `${nombre.toLowerCase()}@x.com`, contrasena: CLAVE };
    expect((await request.post(`${DENTRO}/api/cuenta`, { data })).status()).toBe(201);
    if (nombre !== 'Luis') continue;
    const ajustes = { registroAbierto: true, verificarCorreo: true };
    await request.put(`${DENTRO}/api/administracion/ajustes`, { data: ajustes });
    await request.delete(`${DENTRO}/api/administracion/preparar`);
  }
});
test.afterAll(() => {
  servidor?.kill('SIGKILL');
  rmSync(carpeta, { recursive: true, force: true });
});

async function entrar(page: Page, nombre: string, donde = FUERA) {
  await page.goto(`${donde}/entrar`);
  await page.getByLabel('Correo').fill(`${nombre.toLowerCase()}@x.com`);
  await page.getByLabel('Contraseña').fill(CLAVE);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await expect(page.getByRole('heading', { name: 'Proyectos', exact: true })).toBeVisible();
}
const otra = async (browser: Browser, nombre: string) => {
  const page = await (await browser.newContext({ locale: 'es' })).newPage();
  await entrar(page, nombre);
  return page;
};
async function crearDiagrama(page: Page, proyecto: string, motor: string) {
  await page.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await page.getByLabel('Nombre').fill(proyecto);
  await page.getByRole('button', { name: 'Crear proyecto' }).click();
  await page.getByRole('button', { name: 'Nuevo diagrama' }).click();
  await page.getByLabel('Nombre').fill('Ventas');
  await page.getByRole('radio', { name: motor }).check();
  await page.getByRole('radio', { name: 'Tienda' }).check();
}

test('por la dirección pública se diseña, pero no se administra', async ({ page }) => {
  await entrar(page, 'Luis');
  await page.getByRole('banner').getByRole('button', { name: 'Luis' }).click();
  await expect(page.getByRole('link', { name: 'Tu cuenta' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Administración' })).toHaveCount(0);
  await page.goto(`${FUERA}/administracion`);
  await expect(page.getByRole('alert')).toContainText('No encontrado');

  await page.context().clearCookies();
  await entrar(page, 'Luis', DENTRO);
  await page.goto(`${DENTRO}/administracion`);
  await expect(page.getByText('Caben 5.')).toBeVisible();
  // Sin conexiones a bases, ese nivel no existe.
  await expect(page.getByText('Conecta bases')).toHaveCount(0);
});

test('sin conexiones a bases se diseña y se prueba igual, y dos personas editan a la vez', async ({
  page,
  browser,
}) => {
  await entrar(page, 'Ana');
  await crearDiagrama(page, 'Tienda', 'PostgreSQL');
  await expect(page.getByText('Desde una base que ya existe')).toHaveCount(0);
  await page.getByRole('button', { name: 'Crear diagrama' }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(8);

  // PostgreSQL corre en el navegador.
  await page.getByRole('button', { name: /^Nueva función$/i }).click();
  await page.getByRole('dialog').getByLabel('Nombre').fill('doble');
  await page.getByRole('dialog').getByRole('button', { name: 'Crear' }).click();
  await page.getByRole('button', { name: 'Probar', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Probar', exact: true });
  await panel.getByRole('button', { name: 'Ejecutar' }).click();
  await expect(panel).toContainText('Funcionó', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Diagrama', exact: true }).click();

  await page.getByRole('link', { name: 'Tienda', exact: true }).click();
  await expect(page.getByRole('link', { name: /^Propuestas/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Bases/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Compartir' }).click();
  const dialogo = page.getByRole('dialog');
  await dialogo.getByLabel('Correo de su cuenta').fill('beto@x.com');
  await dialogo.getByLabel('Qué puede hacer', { exact: true }).selectOption('editor');
  await dialogo.getByRole('button', { name: 'Compartir', exact: true }).click();
  await expect(dialogo.getByLabel('Qué puede hacer Beto')).toHaveValue('editor');
  await page.keyboard.press('Escape');

  const beto = await otra(browser, 'Beto');
  for (const quien of [beto, page]) {
    await quien.goto(FUERA);
    await quien.getByRole('link', { name: 'Tienda', exact: true }).click();
    await quien.getByRole('link', { name: 'Ventas' }).click();
    await expect(quien.locator('.react-flow__node')).toHaveCount(8);
  }
  await beto.getByRole('button', { name: /^Nueva tabla$/i }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(9);
  await beto.context().close();
});

test('todos los proyectos se bajan a un archivo y se suben a otra cuenta', async ({
  page,
  browser,
}) => {
  await entrar(page, 'Luis');
  await crearDiagrama(page, 'Escuela', 'MySQL');
  await page.getByRole('button', { name: 'Crear diagrama' }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(8);
  await page.goto(`${FUERA}/perfil`);
  await expect(page.getByText(/Ocupan 0(,\d)? de 50 MB/)).toBeVisible();
  const descarga = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar todo' }).click();
  const archivo = await descarga;
  expect(archivo.suggestedFilename()).toMatch(/^Esquemia-\d{4}-\d\d-\d\d\.json$/);
  const copia = await readFile(await archivo.path());

  const subir = async (en: Page, buffer: Buffer) => {
    await en
      .locator('input[type=file]')
      .setInputFiles({ name: 'copia.json', mimeType: 'application/json', buffer });
  };
  await subir(page, Buffer.from('nada'));
  await expect(page.getByRole('alert')).toContainText('no es una copia de Esquemia');
  await subir(page, copia);
  await page.getByRole('dialog').getByRole('button', { name: 'Agregar' }).click();
  await expect(page.getByText('Ya tenías todo lo de esa copia.')).toBeVisible();

  // En una cuenta vacía se ofrece desde el principio.
  const ana = await otra(browser, 'Beto');
  await ana.goto(`${FUERA}/perfil`);
  await subir(ana, copia);
  await ana.getByRole('dialog').getByRole('button', { name: 'Agregar' }).click();
  await expect(ana.getByText('Se agregó 1 proyecto.')).toBeVisible();
  await ana.goto(FUERA);
  await ana.getByRole('link', { name: 'Escuela', exact: true }).click();
  await ana.getByRole('link', { name: 'Ventas' }).click();
  await expect(ana.locator('.react-flow__node')).toHaveCount(8);

  // La misma, cambiada, entra al lado y dice de dónde salió.
  const cambiada = JSON.parse(copia.toString());
  cambiada.proyectos[0].descripcion = 'Otra';
  await ana.goto(`${FUERA}/perfil`);
  await subir(ana, Buffer.from(JSON.stringify(cambiada)));
  await ana.getByRole('dialog').getByRole('button', { name: 'Agregar' }).click();
  await expect(ana.getByText('Se agregó 1 proyecto.')).toBeVisible();
  await ana.goto(FUERA);
  await expect(ana.getByRole('link', { name: 'Escuela (de la copia)' })).toBeVisible();
  await ana.context().close();
});

test('lo que no cabe se dice, y no deja un proyecto a medias', async ({ page }) => {
  await entrar(page, 'Luis');
  const notas = Array.from({ length: 1000 }, (_, i) => ({
    id: `n${i}`,
    ...{ x: 0, y: i, ancho: 100, alto: 100, color: 'azul', texto: 'x'.repeat(5000) },
  }));
  const contenido = { tablas: [], relaciones: [], notas };
  const diagrama = { nombre: 'Grande', motor: 'mysql', contenido };
  const proyectos = [
    { nombre: 'Cabe', descripcion: '', diagramas: [diagrama] },
    { nombre: 'No cabe', descripcion: '', diagramas: Array(8).fill(diagrama) },
  ];
  await page.goto(`${FUERA}/perfil`);
  await page.locator('input[type=file]').setInputFiles({
    name: 'copia.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ esquemiaCopia: 1, fecha: '', proyectos })),
  });
  const dialogo = page.getByRole('dialog');
  await dialogo.getByRole('button', { name: 'Agregar' }).click();
  await expect(dialogo.getByRole('alert')).toContainText('Se agregaron 1 de 2 proyectos.', {
    timeout: 60_000,
  });
  await expect(dialogo.getByRole('alert')).toContainText('cada cuenta tiene 50 MB');
  await page.goto(FUERA);
  await expect(page.getByRole('link', { name: 'Cabe', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'No cabe' })).toHaveCount(0);
});

/** Cloudflare no se alcanza desde las pruebas: contesta uno que hace lo mismo. */
const imitarTurnstile = (page: Page) =>
  page.route('https://challenges.cloudflare.com/**', (r) =>
    r.fulfill({
      contentType: 'text/javascript',
      body: `let n = 0; window.pedidas = [];
        const dar = (o) => setTimeout(() => o.callback('ficha-' + ++n), 50);
        let ultima;
        window.turnstile = {
          render: (e, o) => { e.textContent = 'Comprobado'; window.pedidas.push(o); ultima = o; dar(o); return 'w'; },
          reset: () => dar(ultima),
          remove: () => {},
        };`,
    }),
  );

test('para registrarse hay que ser una persona, y se lee antes qué se guarda', async ({ page }) => {
  await imitarTurnstile(page);
  const fichas: string[] = [];
  await page.route('**/api/cuenta', async (r) => {
    fichas.push(r.request().postDataJSON().robot);
    await r.fulfill(
      fichas.length === 1
        ? {
            status: 400,
            json: { error: 'Confirma otra vez que eres una persona.', campo: 'robot' },
          }
        : { status: 202, json: { porConfirmar: true } },
    );
  });
  // Se llega desde otra página, que no puede cargar nada de Cloudflare.
  await page.goto(`${FUERA}/entrar`);
  await page.getByRole('link', { name: 'Crear cuenta' }).click();
  await expect(page.getByText('Comprobado')).toBeVisible();
  expect(await page.evaluate('window.pedidas[0].sitekey')).toBe('sitio-de-prueba');
  await page.getByRole('main').getByRole('link', { name: 'Privacidad' }).first().click();
  await expect(page.getByRole('heading', { name: 'Privacidad' })).toBeVisible();
  await expect(page.getByText('desaparece en 30 días')).toBeVisible();
  await expect(page.getByRole('link', { name: 'hola@ejemplo.com' })).toHaveAttribute(
    'href',
    'mailto:hola@ejemplo.com',
  );
  await page.goBack();
  await expect(page.locator('input[name=robot]')).toHaveValue(/ficha/);
  await page.getByLabel('Nombre').fill('Caro');
  await page.getByLabel('Correo').fill('caro@x.com');
  await page.getByLabel('Contraseña').fill(CLAVE);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByRole('alert')).toContainText('Confirma otra vez');
  // Con una ficha nueva sí pasa.
  await expect(page.locator('input[name=robot]')).not.toHaveValue('');
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByText('Revisa tu correo')).toBeVisible();
  expect(new Set(fichas).size).toBe(2);
});

test('si algo bloquea la comprobación, se dice', async ({ page }) => {
  await page.route('https://challenges.cloudflare.com/**', (r) => r.abort());
  await page.goto(`${FUERA}/registro`);
  await expect(page.getByText('No se pudo cargar la comprobación de Cloudflare')).toBeVisible();
});

const CON_MYSQL = process.env.MYSQL_EN_NAVEGADOR !== 'no';
const SCRIPT = `CREATE TABLE cliente (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(80) NOT NULL
) ENGINE=InnoDB;
CREATE TABLE pedido (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  cliente_id INT UNSIGNED NOT NULL,
  total DECIMAL(10,2) NOT NULL,
  CONSTRAINT fk_cliente FOREIGN KEY (cliente_id) REFERENCES cliente (id)
) ENGINE=InnoDB;
CREATE VIEW ventas AS SELECT cliente_id, SUM(total) AS total FROM pedido GROUP BY cliente_id;
DELIMITER $$
CREATE TRIGGER sin_negativos BEFORE INSERT ON pedido FOR EACH ROW
BEGIN
  IF NEW.total < 0 THEN SET NEW.total = 0; END IF;
END$$
DELIMITER ;`;

test('al registrarse o entrar, MySQL y MariaDB ensayan lo que se importa', async ({
  page,
  browser,
  request,
}) => {
  test.skip(!CON_MYSQL, 'Se compiló sin ellos');
  test.setTimeout(180_000);
  await imitarTurnstile(page);
  await page.route('**/api/cuenta', async (r) => {
    // La ficha no se puede comprobar aquí: la cuenta se crea por dentro, y vuelve con su sesión.
    await r.fulfill({
      response: await request.post(`${DENTRO}/api/cuenta`, { data: r.request().postDataJSON() }),
    });
  });
  await page.goto(`${FUERA}/registro`);
  // Donde sale Cloudflare, la página no está aislada.
  expect(await page.evaluate('crossOriginIsolated')).toBe(false);
  await expect(page.locator('input[name=robot]')).toHaveValue(/ficha/);
  await page.getByLabel('Nombre').fill('Dora');
  await page.getByLabel('Correo').fill('dora@x.com');
  await page.getByLabel('Contraseña').fill(CLAVE);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByRole('heading', { name: 'Proyectos', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate('crossOriginIsolated')).toBe(true);

  const ensayar = async (en: Page, proyecto: string, motor: 'mysql' | 'mariadb') => {
    const errores: string[] = [];
    en.on('pageerror', (e) => errores.push(e.message));
    await en.getByRole('button', { name: 'Nuevo proyecto' }).click();
    await en.getByLabel('Nombre').fill(proyecto);
    await en.getByRole('button', { name: 'Crear proyecto' }).click();
    await en.getByRole('button', { name: 'Importar', exact: true }).click();
    const dialogo = en.getByRole('dialog');
    await dialogo.getByLabel('Nombre').fill('Ventas');
    await dialogo.getByLabel('Script', { exact: true }).fill(SCRIPT);
    await dialogo.getByRole('combobox').selectOption(motor);
    await expect(dialogo.getByRole('status')).toContainText('2 tablas');
    await dialogo.getByRole('button', { name: 'Crear diagrama' }).click();
    await expect(en.locator('.react-flow__node')).toHaveCount(2);
    await en.getByRole('button', { name: 'Script', exact: true }).click();
    await en.getByRole('button', { name: 'Ensayar', exact: true }).click();
    const panel = en.getByRole('region', { name: 'Ensayo', exact: true });
    await expect(panel.getByRole('heading', { name: 'El script funciona' })).toBeVisible({
      timeout: 60_000,
    });
    expect(errores).toEqual([]);
  };
  await ensayar(page, 'De Dora', 'mysql');
  // Quien solo entra tampoco tiene que recargar nada.
  const ana = await otra(browser, 'Ana');
  await ensayar(ana, 'De Ana', 'mariadb');
  await ana.context().close();
});

test('un script importado que no cabe en la cuenta se dice, y no crea nada', async ({ page }) => {
  test.setTimeout(120_000);
  await entrar(page, 'Beto');
  await page.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await page.getByLabel('Nombre').fill('Enorme');
  await page.getByRole('button', { name: 'Crear proyecto' }).click();
  // Las descripciones ocupan mucho sin que el dibujo sea difícil.
  const tabla = (i: number) =>
    `CREATE TABLE t${i} (${Array.from({ length: 30 }, (_, c) => `c${c} INT COMMENT '${'x'.repeat(900)}'`).join(', ')}) ENGINE=InnoDB COMMENT='${'y'.repeat(900)}';`;
  const script = Array.from({ length: 400 }, (_, i) => tabla(i)).join('\n');
  const archivo = { name: 'enorme.sql', mimeType: 'text/plain', buffer: Buffer.from(script) };
  const crear = page.getByRole('button', { name: 'Crear diagrama' });
  let creados = 0;
  for (; creados < 5; creados++) {
    await page.getByRole('button', { name: 'Importar', exact: true }).click();
    await page.getByRole('dialog').locator('input[type=file]').setInputFiles(archivo);
    await expect(page.getByRole('dialog').getByRole('status')).toContainText('400 tablas', {
      timeout: 30_000,
    });
    await crear.click();
    const alerta = page.getByRole('dialog').getByRole('alert');
    await expect(alerta.or(page.locator('.react-flow'))).toBeVisible({ timeout: 30_000 });
    if (await alerta.isVisible()) {
      await expect(alerta).toContainText('cada cuenta tiene 50 MB');
      break;
    }
    await page.goBack();
  }
  expect(creados).toBeGreaterThan(0);
  expect(creados).toBeLessThan(5);
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(page.getByRole('link', { name: 'enorme', exact: true })).toHaveCount(creados);
});
