import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'site',
    // Playwright runs the end-to-end tests in e2e/ (`pnpm test:e2e`).
    include: ['test/**/*.test.{ts,tsx}'],
    // The integration test starts a Vite dev server with the React Router plugin.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
