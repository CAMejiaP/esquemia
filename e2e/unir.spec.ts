import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';

/** La página con su versión sin cuenta, y la que tiene cuentas: dos direcciones del mismo sitio. */
const [PUERTO, PUERTO_SITIO] = [3104, 3105];
const CUENTAS = `http://localhost:${PUERTO}`;
const SITIO = `http://localhost:${PUERTO_SITIO}`;
const CLAVE = 'una clave larga';
const carpeta = mkdtempSync(join(tmpdir(), 'esquemia-unir-'));
const sitio = join(carpeta, 'sitio');
let servidor: ChildProcess;
let estatico: Server;

const TIPOS: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
};

const encender = () => {
  servidor = spawn(process.execPath, ['paquetes/servidor/src/index.ts'], {
    env: {
      ...process.env,
      PUERTO: `${PUERTO}`,
      CARPETA_DATOS: join(carpeta, 'datos'),
      URL_PUBLICA: CUENTAS,
      VERSION_SIN_CUENTA: `${SITIO}/app/`,
      CONTACTO_PRIVACIDAD: 'hola@ejemplo.com',
    },
    stdio: 'ignore',
  });
};
const apagar = async () => {
  const fin = new Promise((listo) => servidor.once('exit', listo));
  servidor.kill('SIGKILL');
  await fin;
};
const contesta = () =>
  expect
    .poll(() =>
      fetch(`${CUENTAS}/api/salud`).then(
        (r) => r.ok,
        () => false,
      ),
    )
    .toBe(true);

test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000);
  const env = { ...process.env, CUENTAS_EN: CUENTAS };
  execFileSync(
    process.execPath,
    [
      join(process.cwd(), 'node_modules/vite/bin/vite.js'),
      ...['build', '--mode', 'demo', '--outDir', join(sitio, 'app'), '--logLevel', 'error'],
    ],
    { cwd: 'paquetes/web', env, stdio: 'inherit' },
  );
  cpSync('docs', sitio, { recursive: true });
  execFileSync(process.execPath, ['paquetes/web/pagina.ts', sitio], { env });
  estatico = createServer((peticion, respuesta) => {
    const ruta = new URL(peticion.url ?? '/', SITIO).pathname.replace(/\/$/, '/index.html');
    try {
      const cuerpo = readFileSync(join(sitio, ruta));
      const tipo = TIPOS[extname(ruta)] ?? 'application/octet-stream';
      respuesta.writeHead(200, { 'content-type': tipo }).end(cuerpo);
    } catch {
      respuesta.writeHead(404).end();
    }
  }).listen(PUERTO_SITIO);
  encender();
  await contesta();
  for (const nombre of ['Luis', 'Ana', 'Beto', 'Caro']) {
    const data = { nombre, correo: `${nombre.toLowerCase()}@x.com`, contrasena: CLAVE };
    expect((await request.post(`${CUENTAS}/api/cuenta`, { data })).status()).toBe(201);
    if (nombre !== 'Luis') continue;
    const ajustes = { registroAbierto: true, verificarCorreo: false };
    await request.put(`${CUENTAS}/api/administracion/ajustes`, { data: ajustes });
    await request.delete(`${CUENTAS}/api/administracion/preparar`);
  }
});
test.afterAll(async () => {
  estatico?.close();
  await apagar();
  rmSync(carpeta, { recursive: true, force: true });
});

const proyectos = (page: Page) => page.getByRole('heading', { name: 'Proyectos', exact: true });
async function escribirCuenta(page: Page, nombre: string) {
  await page.getByLabel('Correo').fill(`${nombre.toLowerCase()}@x.com`);
  await page.getByLabel('Contraseña').fill(CLAVE);
  await page.getByRole('main').getByRole('button', { name: 'Entrar' }).click();
}
/** Diseña algo sin cuenta: un proyecto con una tienda. */
async function disenar(page: Page, proyecto: string) {
  await page.goto(`${SITIO}/app/`);
  await page.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await page.getByLabel('Nombre').fill(proyecto);
  await page.getByRole('button', { name: 'Crear proyecto' }).click();
  await page.getByRole('button', { name: 'Nuevo diagrama' }).click();
  await page.getByLabel('Nombre').fill('Ventas');
  await page.getByRole('radio', { name: 'MySQL' }).check();
  await page.getByRole('radio', { name: 'Tienda' }).check();
  await page.getByRole('button', { name: 'Crear diagrama' }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(8);
  await page.goto(`${SITIO}/app/`);
}
const dialogo = (page: Page) =>
  page.getByRole('dialog', { name: '¿Traer lo que hiciste sin cuenta?' });

test('se empieza sin cuenta, se entra y el trabajo va detrás', async ({ page }) => {
  const errores: string[] = [];
  page.on('pageerror', (e) => {
    // Safari lo dice de lo que aún cargaba una página al salir de ella, y aquí se sale varias veces.
    // Si le faltara a la que se queda, no saldría lo que se espera en cada paso.
    if (e.message !== 'Importing a module script failed.')
      errores.push(`${page.url()} ${e.message}`);
  });
  await page.goto(SITIO);
  await expect(page.getByRole('link', { name: 'Entrar', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Empezar a diseñar' }).first().click();
  await expect(page.getByRole('link', { name: 'Proyecto de ejemplo' })).toBeVisible();
  await disenar(page, 'Clínica');
  await expect(page.getByRole('contentinfo').getByText('Instalar en tu servidor')).toBeVisible();

  await page.getByRole('banner').getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(`${CUENTAS}/entrar`);
  await expect(page.getByText('El diagrama que hiciste sin cuenta')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Seguir sin cuenta' })).toHaveAttribute(
    'href',
    `${SITIO}/app/`,
  );
  await escribirCuenta(page, 'Ana');

  // El ejemplo que nadie tocó no viene marcado.
  await expect(dialogo(page).getByRole('checkbox', { name: 'Clínica' })).toBeChecked();
  await expect(
    dialogo(page).getByRole('checkbox', { name: 'Proyecto de ejemplo' }),
  ).not.toBeChecked();
  await dialogo(page).getByRole('button', { name: 'Traer 1 proyecto' }).click();
  await expect(page.getByText('Listo: 1 proyecto en tu cuenta.')).toBeVisible();
  await page.getByRole('link', { name: 'Clínica', exact: true }).click();
  // Sigue aislada: MySQL lo necesita.
  await expect.poll(() => page.evaluate('crossOriginIsolated')).toBe(true);
  const enCuenta = page.url();
  await page.getByRole('link', { name: 'Ventas' }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(8);

  // Allá queda marcado, y lleva a la cuenta.
  await page.goto(SITIO);
  await expect(page.getByRole('link', { name: 'Mi cuenta' })).toBeVisible();
  await page.goto(`${SITIO}/app/`);
  await expect(page.getByRole('button', { name: 'Mi cuenta' })).toBeVisible();
  await expect(page.getByText('En tu cuenta: ábrelo allá')).toHaveCount(1);
  await expect(page.locator('.punto-pendiente')).toHaveCount(0);
  await page.getByRole('link', { name: 'Clínica', exact: true }).click();
  await expect(page).toHaveURL(enCuenta);

  // Si la copia de aquí cambia, vuelve a ser trabajo sin guardar.
  await page.goto(`${SITIO}/app/`);
  await page.getByRole('button', { name: 'Opciones de Clínica' }).click();
  await page.getByRole('link', { name: 'Abrir la copia de aquí' }).click();
  await page.getByRole('link', { name: 'Ventas' }).click();
  await page.getByRole('button', { name: /^Nueva tabla$/i }).click();
  await expect(page.getByRole('button', { name: 'Guardado en este navegador' })).toBeVisible();
  await page.goto(`${SITIO}/app/`);
  await expect(page.locator('.punto-pendiente')).toHaveCount(1);
  await expect(page.getByText('En tu cuenta: ábrelo allá')).toHaveCount(0);
  await page.getByRole('button', { name: 'Guardar copia' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar en mi cuenta' }).click();
  await dialogo(page).getByRole('button', { name: 'Traer 1 proyecto' }).click();
  await expect(page.getByRole('link', { name: 'Clínica (de la copia)' })).toBeVisible();
  expect(errores).toEqual([]);
});

test('pregunta una vez, y después queda en el menú', async ({ page }) => {
  await disenar(page, 'Escuela');
  await page.goto(`${CUENTAS}/entrar`);
  await expect(page.getByText('El diagrama que hiciste sin cuenta')).toBeVisible();
  await escribirCuenta(page, 'Beto');
  await dialogo(page).getByRole('button', { name: 'Ahora no' }).click();
  await expect(page).toHaveURL(`${CUENTAS}/`);
  await expect(page.getByText('Todavía no tienes proyectos')).toBeVisible();

  const cuenta = page.getByRole('banner').getByRole('button', { name: 'Beto' });
  await cuenta.click();
  await page.getByRole('button', { name: 'Salir' }).click();
  await expect(page.getByText('El diagrama que hiciste sin cuenta')).toBeVisible();
  await escribirCuenta(page, 'Beto');
  await expect(proyectos(page)).toBeVisible();
  await expect(dialogo(page)).toHaveCount(0);

  await cuenta.click();
  await page.getByRole('link', { name: 'Traer de este navegador' }).click();
  await dialogo(page).getByRole('button', { name: 'Traer 1 proyecto' }).click();
  await expect(page.getByText('Listo: 1 proyecto en tu cuenta.')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Proyectos', exact: true })).toBeVisible();
  await expect(page.getByText('no deja traer')).toHaveCount(0);
  await page.goto(CUENTAS);
  // Al salir, la página deja de decir «Mi cuenta».
  await cuenta.click();
  await page.getByRole('button', { name: 'Salir' }).click();
  await page.goto(SITIO);
  await expect(page.getByRole('link', { name: 'Entrar', exact: true })).toBeVisible();
});

test('quien pide guardar en su cuenta llega a traer, aunque ya se le hubiera preguntado', async ({
  page,
}) => {
  await disenar(page, 'Taller');
  await page.goto(`${CUENTAS}/entrar`);
  await escribirCuenta(page, 'Caro');
  await dialogo(page).getByRole('button', { name: 'Ahora no' }).click();
  await page.getByRole('banner').getByRole('button', { name: 'Caro' }).click();
  await page.getByRole('button', { name: 'Salir' }).click();
  await expect(page).toHaveURL(`${CUENTAS}/entrar`);

  await page.goto(`${SITIO}/app/`);
  await page.getByRole('button', { name: 'Guardar copia' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar en mi cuenta' }).click();
  await page.getByRole('link', { name: 'Ya tengo cuenta' }).click();
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  await escribirCuenta(page, 'Caro');
  await expect(dialogo(page).getByRole('checkbox', { name: 'Taller' })).toBeChecked();

  // Por otra dirección de la misma instalación no se ofrece: la otra versión solo vuelve a una.
  await page.goto(`http://127.0.0.1:${PUERTO}/entrar`);
  await expect(page.getByRole('link', { name: 'Crear una cuenta' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Seguir sin cuenta' })).toHaveCount(0);
});

test('en un navegador donde no se diseñó nada, no se ofrece ni se crea nada', async ({ page }) => {
  await page.goto(`${CUENTAS}/entrar`);
  await escribirCuenta(page, 'Caro');
  await expect(proyectos(page)).toBeVisible();
  await page.goto(`${CUENTAS}/traer`);
  await expect(page.getByText('no hay proyectos hechos sin cuenta')).toBeVisible();
  await page.goto(`${CUENTAS}/privacidad`);
  await expect(page.getByText('Las cookies solo sirven')).toBeVisible();
  // La primera visita sin cuenta sigue trayendo sus ejemplos.
  await page.goto(`${SITIO}/app/`);
  await expect(page.getByRole('link', { name: 'Proyecto de ejemplo' })).toBeVisible();
});

test('un enlace de otra página no trae nada a la cuenta', async ({ page }) => {
  await disenar(page, 'Privado');
  await page.goto(`${CUENTAS}/entrar`);
  await escribirCuenta(page, 'Caro');
  await dialogo(page).getByRole('button', { name: 'Ahora no' }).click();
  await expect(proyectos(page)).toBeVisible();
  // Lo que se pide sin haberlo elegido en esa pestaña vuelve, y no se guarda.
  for (const pedido of [{ pase: 'x', ids: [1, 2, 3] }, { pase: 'x' }]) {
    const datos = encodeURIComponent(JSON.stringify(pedido));
    await page.goto(`${SITIO}/app/puente.html#${datos}`);
    await expect(page.getByText('Este navegador no deja traer')).toBeVisible();
    await expect(page).toHaveURL(`${CUENTAS}/traer`);
    await page.getByRole('dialog').locator('.acciones').getByText('Cerrar').click();
    await expect(page.getByText('Todavía no tienes proyectos')).toBeVisible();
  }
});

test('si las cuentas no contestan, se dice y se sigue diseñando', async ({ page }) => {
  await apagar();
  try {
    await page.goto(SITIO);
    await page.getByRole('link', { name: 'Entrar', exact: true }).click();
    await expect(page.getByText('Las cuentas no responden ahora.')).toBeVisible();
    await expect(page).toHaveURL(`${SITIO}/`);
    await page.goto(`${SITIO}/app/`);
    await page.getByRole('banner').getByRole('button', { name: 'Entrar' }).click();
    const caida = page.getByRole('dialog', { name: 'Las cuentas no responden ahora' });
    await expect(caida).toBeVisible();
    encender();
    await contesta();
    await caida.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page).toHaveURL(`${CUENTAS}/entrar`);
  } finally {
    if (servidor.exitCode !== null || servidor.signalCode) encender();
  }
});
