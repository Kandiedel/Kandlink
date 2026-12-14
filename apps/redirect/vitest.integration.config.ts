import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'redirect:integration',
    include: ['test/**/*.integration.test.ts'],
    // Pulling the images and starting PostgreSQL and Valkey can take a while on the first run.
    hookTimeout: 180_000,
    testTimeout: 30_000,
  },
});
