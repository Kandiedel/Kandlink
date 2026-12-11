import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'db:integration',
    include: ['test/**/*.integration.test.ts'],
    globalSetup: ['test/global-setup.ts'],
    // Pulling the image and starting PostgreSQL can take a while on the first run.
    hookTimeout: 180_000,
    testTimeout: 30_000,
  },
});
