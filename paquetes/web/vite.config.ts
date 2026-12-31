import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { motores } from './motores.ts';

/** Deja lo pesado ya comprimido, para que el servidor no lo haga en cada visita. */
const comprimir = (): Plugin => ({
  name: 'comprimir',
  apply: 'build',
  writeBundle({ dir = '' }) {
    for (const archivo of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
      if (!/\.(m?js|css|wasm|dat|data|json|svg)$/.test(archivo)) continue;
      const ruta = join(dir, archivo);
      writeFileSync(`${ruta}.gz`, gzipSync(readFileSync(ruta), { level: 9 }));
    }
  },
});

/** Solo en la versión en línea: con un servidor propio, las cabeceras las pone él. */
const conAislar = (): Plugin => ({
  name: 'aislar',
  apply: 'build',
  generateBundle() {
    this.emitFile({
      type: 'asset',
      fileName: 'aislar.js',
      source: readFileSync(join(import.meta.dirname, 'aislar.js')),
    });
  },
});

/** Con ella, la versión en línea ofrece entrar a las cuentas y llevarse lo hecho. Vacía, no dice nada. */
const cuentas = process.env.CUENTAS_EN?.trim() ?? '';
if (cuentas && new URL(cuentas).origin !== cuentas) {
  throw new Error('CUENTAS_EN debe ser una dirección como https://cuenta.ejemplo.com, sin más.');
}

export default defineConfig(({ mode }) => ({
  define: { CUENTAS_EN: JSON.stringify(cuentas) },
  // GitHub Pages comprime por su cuenta.
  plugins: [react(), motores(), ...(mode === 'demo' ? [conAislar()] : [comprimir()])],
  // Traen su propio .wasm, y así lo encuentran.
  optimizeDeps: { exclude: ['@electric-sql/pglite', '@sqlite.org/sqlite-wasm'] },
  worker: { format: 'es' },
  server: {
    // Como las pone el servidor de Esquemia: MySQL y MariaDB las piden para correr en la página.
    headers: {
      'cross-origin-opener-policy': 'same-origin',
      'cross-origin-embedder-policy': 'require-corp',
    },
    proxy: { '/api': { target: 'http://localhost:3000', ws: true } },
  },
  // La versión en línea se sirve sin cabeceras, como en GitHub Pages: las pone aislar.js.
  preview: { headers: {} },
  // La versión en línea va en una carpeta de la página de Esquemia, sea cual sea su dirección.
  ...(mode === 'demo' && {
    base: './',
    build: {
      outDir: '../../sitio/app',
      emptyOutDir: true,
      ...(cuentas && { rolldownOptions: { input: ['index.html', 'puente.html'] } }),
    },
  }),
}));
