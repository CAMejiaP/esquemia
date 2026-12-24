import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['paquetes/*/test/**/*.test.ts'] },
});
