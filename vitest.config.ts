import { defineConfig } from 'vitest/config';

const TODAS = 'paquetes/*/test/**/*.test.ts';
const ORACLE = 'paquetes/*/test/**/*oracle.test.ts';

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'pruebas', include: [TODAS], exclude: [ORACLE] } },
      // Usan el mismo esquema y lo vacían al empezar: una después de otra.
      { test: { name: 'oracle', include: [ORACLE], fileParallelism: false } },
    ],
  },
});
