import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

const PUERTO = '3100';
export const PUERTO_DEMO = '3101';

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  // Comparten una instalación, y la primera prueba necesita que esté vacía.
  workers: 1,
  use: {
    baseURL: `http://localhost:${PUERTO}`,
    locale: 'es',
    trace: 'retain-on-failure',
    launchOptions: process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {},
  },
  webServer: [
    {
      command: 'npm run build && npm start',
      url: `http://localhost:${PUERTO}/api/salud`,
      env: { PUERTO, CARPETA_DATOS: mkdtempSync(join(tmpdir(), 'esquemia-e2e-')) },
    },
    {
      // Sin servidor y dentro de una carpeta, como en la página de Esquemia.
      command: `npm run build:demo && npx vite preview --outDir sitio --port ${PUERTO_DEMO} --strictPort`,
      url: `http://localhost:${PUERTO_DEMO}/demo/`,
    },
  ],
});
