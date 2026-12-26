import { expect, type Page } from '@playwright/test';
import { en } from '../paquetes/nucleo/src/en/index.ts';

const ESPANOL =
  /[áéíóúñ¿¡]|\b(el|la|los|las|un|una|de|que|con|sin|para|por|en|se|su|es|tabla|campo|nombre|cliente|pedido|producto|usuario|correo|guardar|borrar)\b/i;

const SIN_TRADUCIR = new Set(
  Object.entries(en).flatMap(([frase, traduccion]) => (frase === traduccion ? [] : [frase])),
);

/** Nada de lo que se ve, ni de lo que lee un lector de pantalla, quedó en español. */
export async function enIngles(page: Page) {
  const textos = await page.evaluate(() => {
    const visibles = [...document.querySelectorAll<HTMLElement>('body *')].filter(
      (x) =>
        x.checkVisibility() && !x.closest('.selector-idioma, .elegir-idioma, [lang]:not(html)'),
    );
    return visibles.flatMap((x) => [
      ...[...x.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent),
      ...['aria-label', 'title', 'placeholder', 'alt', 'aria-description'].map((a) =>
        x.getAttribute(a),
      ),
      ...(x instanceof HTMLInputElement ? [x.value] : []),
    ]);
  });
  const enEspanol = [await page.title(), ...textos].filter(
    (x) => x && (ESPANOL.test(x) || SIN_TRADUCIR.has(x.trim())),
  );
  expect([...new Set(enEspanol)]).toEqual([]);
}
