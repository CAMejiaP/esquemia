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

export default defineConfig(({ mode }) => ({
  // GitHub Pages comprime por su cuenta.
  plugins: [react(), motores(), ...(mode === 'demo' ? [] : [comprimir()])],
  // Traen su propio .wasm, y así lo encuentran.
  optimizeDeps: { exclude: ['@electric-sql/pglite', '@sqlite.org/sqlite-wasm'] },
  worker: { format: 'es' },
  server: { proxy: { '/api': { target: 'http://localhost:3000', ws: true } } },
  // La versión en línea va en una carpeta de la página de Esquemia, sea cual sea su dirección.
  ...(mode === 'demo' && { base: './', build: { outDir: '../../sitio/app', emptyOutDir: true } }),
}));
