import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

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
    launchOptions: {
      // Con las barras de desplazamiento a la vista, como las tiene cualquiera.
      ignoreDefaultArgs: ['--hide-scrollbars'],
      ...(process.env.CHROMIUM && { executablePath: process.env.CHROMIUM }),
    },
  },
  projects: [
    { name: 'chromium' },
    // La demo es pública: la abre quien sea, con el navegador que sea.
    ...(process.env.CI
      ? (['Desktop Firefox', 'Desktop Safari'] as const).map((nombre) => ({
          name: nombre,
          testMatch: ['demo.spec.ts', 'revisar.spec.ts', 'unir.spec.ts'],
          use: { ...devices[nombre], launchOptions: {} },
        }))
      : []),
  ],
  webServer: [
    {
      command: 'npm run build && npm start',
      url: `http://localhost:${PUERTO}/api/salud`,
      // Con el proxy, cada prueba puede decir su dirección: desde una sola no se crean tantas cuentas.
      env: {
        PUERTO,
        CONFIAR_PROXY: 'si',
        CARPETA_DATOS: mkdtempSync(join(tmpdir(), 'esquemia-e2e-')),
      },
    },
    {
      // Sin servidor y dentro de una carpeta, como en la página de Esquemia.
      command: `npm run build:demo && npx vite preview --outDir sitio --port ${PUERTO_DEMO} --strictPort`,
      url: `http://localhost:${PUERTO_DEMO}/app/`,
    },
  ],
});
