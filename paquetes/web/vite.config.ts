import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  server: { proxy: { '/api': { target: 'http://localhost:3000', ws: true } } },
  // La demo va en una carpeta de la página de Esquemia, sea cual sea su dirección.
  ...(mode === 'demo' && { base: './', build: { outDir: '../../sitio/demo', emptyOutDir: true } }),
}));
