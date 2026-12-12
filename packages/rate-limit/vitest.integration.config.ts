import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'rate-limit:integration',
    include: ['test/**/*.integration.test.ts'],
    // Pulling the image and starting Valkey can take a while on the first run.
    hookTimeout: 180_000,
    testTimeout: 30_000,
  },
});
