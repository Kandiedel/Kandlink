import { defineConfig } from 'vitest/config';

// Integration tests need Docker (Testcontainers). Run with `pnpm test:integration`.
export default defineConfig({
  test: {
    projects: ['apps/*/vitest.integration.config.ts', 'packages/*/vitest.integration.config.ts'],
  },
});
