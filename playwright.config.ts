import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

const PUERTO = '3100';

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
  webServer: {
    command: 'npm run build && npm start',
    url: `http://localhost:${PUERTO}/api/salud`,
    env: { PUERTO, CARPETA_DATOS: mkdtempSync(join(tmpdir(), 'esquemia-e2e-')) },
  },
});
