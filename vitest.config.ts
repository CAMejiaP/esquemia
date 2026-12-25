import { defineConfig } from 'vitest/config';

const TODAS = 'paquetes/*/test/**/*.test.ts';
const ORACLE = 'paquetes/*/test/**/*oracle.test.ts';

// Una base recién encendida tarda en contestar la primera vez.
const testTimeout = 20_000;

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'pruebas', include: [TODAS], exclude: [ORACLE], testTimeout } },
      // Usan el mismo esquema y lo vacían al empezar: una después de otra.
      { test: { name: 'oracle', include: [ORACLE], fileParallelism: false, testTimeout } },
    ],
  },
});
