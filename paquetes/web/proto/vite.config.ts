import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
/** El prototipo tiene sus propios datos: sin los de la demo pesa mucho menos. */
const sinDemo = { name: 'sin-demo', enforce: 'pre' as const, load: (id: string) => (id.endsWith('/demo/api.ts') ? 'export const responder = () => {}' : null) };
export default defineConfig({
  root: import.meta.dirname, plugins: [sinDemo, react()], publicDir: '../public',
  define: { 'process.env.NODE_ENV': '"production"' },
  build: { outDir: process.env.SALIDA, emptyOutDir: true, assetsInlineLimit: 1e8, cssCodeSplit: false, copyPublicDir: false,
    lib: { entry: 'main.tsx', formats: ['iife'], name: 'P', fileName: () => 'p.js', cssFileName: 'p' } },
});
