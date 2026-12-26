import { type APIRequestContext, expect, type Page } from '@playwright/test';

/**
 * Deja lista la instalación, para probar cada archivo por separado: crea la cuenta que administra,
 * si nadie la creó antes, y abre el registro.
 */
export async function instalar({ request }: { request: APIRequestContext }) {
  const cuenta = { nombre: 'Luis', correo: 'luis@x.com', contrasena: 'una clave larga' };
  if ((await (await request.get('/api/sesion')).json()).hayCuentas) return;
  const respuestas = [
    await request.post('/api/cuenta', { data: cuenta }),
    await request.put('/api/administracion/ajustes', {
      data: { registroAbierto: true, verificarCorreo: true },
    }),
    await request.delete('/api/administracion/preparar'),
  ];
  for (const r of respuestas) expect(r.ok()).toBe(true);
}

/** Elige algo del menú ⋯ del editor. */
export async function menu(page: Page, opcion: string) {
  await page.getByRole('button', { name: 'Más opciones' }).click();
  await page.locator('.menu-lista').getByText(opcion, { exact: true }).click();
}

/** Lo mismo, en el menú ⋯ de un proyecto o de un diagrama. */
export async function opcionesDe(page: Page, de: string, opcion: string) {
  await page.getByRole('button', { name: de, exact: true }).click();
  await page.locator('.menu-lista').getByText(opcion, { exact: true }).click();
}

/** El panel de cambios: lo que va en tu propuesta, y qué hacer con ella. */
export const panelCambios = (page: Page) =>
  page.getByRole('complementary', { name: 'Cambios', exact: true });

export const verCambios = (page: Page) =>
  page
    .getByRole('banner')
    .getByRole('button', { name: /^Cambios/ })
    .click();

/** Lo que hay en la línea de abajo: «Sin avisos», «Base real»… */
export const alPie = (page: Page, texto: string) =>
  page.locator('.linea-estado').getByRole('button', { name: texto, exact: true });
