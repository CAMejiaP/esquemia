import type { Page } from '@playwright/test';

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
