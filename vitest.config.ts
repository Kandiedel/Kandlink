import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Each workspace package with a vitest.config.ts becomes its own test project.
    projects: ['apps/*/vitest.config.ts', 'packages/*/vitest.config.ts'],
  },
});
