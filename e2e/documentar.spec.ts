import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

// Desde una sola dirección no se crean tantas cuentas.
test.use({
  colorScheme: 'dark',
  extraHTTPHeaders: { 'x-forwarded-for': '10.3.0.1' },
  viewport: { width: 1280, height: 605 },
});

async function registrar(page: Page, nombre: string, correo: string) {
  await page.goto('/registro');
  await page.getByLabel('Nombre').fill(nombre);
  await page.getByLabel('Correo').fill(correo);
  await page.getByLabel('Contraseña').fill('una clave larga');
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByRole('heading', { name: 'Proyectos', exact: true })).toBeVisible();
}

const dialogo = (page: Page) => page.getByRole('dialog', { name: 'Documentar la base' });
const abrir = (page: Page) => page.getByRole('button', { name: 'Documentar' }).click();
const guardado = (page: Page) => expect(page.getByRole('status').first()).toHaveText('Guardado');

async function descargar(page: Page, formato: 'PDF' | 'Markdown') {
  const descarga = page.waitForEvent('download');
  await dialogo(page).getByRole('button', { name: formato }).click();
  const archivo = await descarga;
  return { nombre: archivo.suggestedFilename(), datos: readFileSync(await archivo.path()) };
}

test('documentar una base, describirla y descargarla', async ({ page: cesar, browser }) => {
  test.setTimeout(90_000);
  const fallos: string[] = [];
  const otro = await browser.newContext({ locale: 'es', viewport: { width: 1280, height: 605 } });
  const ana = await otro.newPage();
  for (const p of [cesar, ana]) {
    p.on('pageerror', (e) => fallos.push(e.message));
    p.on('console', (m) => m.type() === 'error' && fallos.push(m.text()));
  }
  await registrar(ana, 'Ana', 'ana-documenta@x.com');
  await registrar(cesar, 'César', 'cesar-documenta@x.com');
  await cesar.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await cesar.getByLabel('Nombre').fill('Ferretería');
  await cesar.getByRole('button', { name: 'Crear proyecto' }).click();
  await cesar.getByRole('button', { name: 'Compartir' }).click();
  await cesar.getByLabel('Correo de su cuenta').fill('ana-documenta@x.com');
  await cesar.getByRole('dialog').getByRole('button', { name: 'Compartir' }).click();
  await cesar.getByLabel('Qué puede hacer Ana').selectOption('Lector');
  await cesar.keyboard.press('Escape');
  await cesar.getByRole('button', { name: 'Nuevo diagrama' }).click();
  await cesar.getByLabel('Nombre').fill('Inventario');
  await cesar.getByRole('radio', { name: 'MySQL' }).check();
  await cesar.getByRole('radio', { name: /Tienda en línea/ }).check();
  await cesar.getByRole('button', { name: 'Crear diagrama' }).click();
  await expect(cesar.getByRole('heading', { name: 'Inventario', exact: true })).toBeVisible();

  // Lo que falta se escribe ahí mismo, y sigue a la vista para corregirlo.
  await abrir(cesar);
  await dialogo(cesar).getByLabel('Para qué es esta base').fill('Guarda lo que se vende.');
  const resumen = dialogo(cesar).getByText(/^Faltan \d+ de \d+ descripciones$/);
  const antes = Number((await resumen.textContent())?.match(/\d+/)?.[0]);
  await resumen.click();
  const estado = dialogo(cesar).getByLabel('Descripción de pedido.total');
  await estado.fill('Con impuestos | sin envío');
  await expect(resumen).toContainText(`Faltan ${antes - 1} de`);
  await expect(estado).toHaveValue('Con impuestos | sin envío');

  const md = await descargar(cesar, 'Markdown');
  expect(md.nombre).toBe('Inventario.md');
  const texto = md.datos.toString();
  expect(texto).toContain('# Inventario\n\nGuarda lo que se vende.');
  expect(texto).toContain('César');
  expect(texto).toContain('```mermaid\nerDiagram');
  expect(texto).toContain('Con impuestos \\| sin envío');
  await expect(dialogo(cesar)).toHaveCount(0);
  await guardado(cesar);

  await abrir(cesar);
  const pdf = await descargar(cesar, 'PDF');
  expect(pdf.nombre).toBe('Inventario.pdf');
  expect(pdf.datos.subarray(0, 5).toString()).toBe('%PDF-');
  expect(pdf.datos.length).toBeGreaterThan(20_000);

  // Quien solo mira también lo descarga, pero no describe nada.
  await ana.goto(cesar.url());
  await abrir(ana);
  await expect(dialogo(ana).getByLabel('Para qué es esta base')).not.toBeEditable();
  await expect(dialogo(ana).getByLabel(/^Descripción de/)).toHaveCount(0);
  expect((await descargar(ana, 'Markdown')).datos.toString()).toContain('Guarda lo que se vende.');

  // Con aprobación, se explica la base; las tablas van en una propuesta, y ahí sale sin aprobar.
  await cesar.getByRole('button', { name: 'Aprobación de cambios' }).click();
  await cesar.getByRole('dialog').getByRole('button', { name: 'Pedir aprobación' }).click();
  await expect(cesar.getByRole('dialog')).toHaveCount(0);
  await abrir(cesar);
  await expect(dialogo(cesar).getByLabel(/^Descripción de/)).toHaveCount(0);
  await expect(dialogo(cesar)).toContainText('en una propuesta');
  await dialogo(cesar).getByLabel('Para qué es esta base').fill('Guarda las ventas.');
  await cesar.keyboard.press('Escape');
  await guardado(cesar);
  await expect(cesar.getByRole('alert')).toHaveCount(0);
  await cesar.reload();
  await abrir(cesar);
  await expect(dialogo(cesar).getByLabel('Para qué es esta base')).toHaveValue(
    'Guarda las ventas.',
  );
  await cesar.keyboard.press('Escape');
  await cesar.getByRole('button', { name: 'Proponer' }).click();
  await expect(cesar.getByText('Trabajas en una copia')).toBeVisible();
  await abrir(cesar);
  expect((await descargar(cesar, 'Markdown')).datos.toString()).toContain('Propuesta sin aprobar');
  expect(fallos).toEqual([]);
});
