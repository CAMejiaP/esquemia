import { expect, test } from '@playwright/test';
import { IDIOMAS } from '../paquetes/nucleo/src/index.ts';

test.use({ actionTimeout: 6000, locale: 'pt-BR' });

const ENTRAR = {
  es: 'Iniciar sesión',
  en: 'Sign in',
  pt: 'Entrar',
  fr: 'Se connecter',
  de: 'Anmelden',
  it: 'Accedi',
  zh: '登录',
  ja: 'ログイン',
};

test('empieza en el idioma del navegador y se cambia a cualquiera de los demás', async ({
  page,
}) => {
  const faltan: string[] = [];
  page.on('pageerror', (e) => faltan.push(e.message));
  await page.goto('/entrar');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('lang', 'pt');
  for (const { id, nombre } of IDIOMAS) {
    await page.locator('.barra-idioma').click();
    await page.locator('.menu-lista').getByRole('button', { name: nombre }).click();
    await expect(html).toHaveAttribute('lang', id);
    await expect(page.getByRole('heading', { name: ENTRAR[id], exact: true })).toBeVisible();
  }
  await page.reload();
  await expect(html).toHaveAttribute('lang', IDIOMAS.at(-1)?.id ?? '');
  expect(faltan).toEqual([]);
});
