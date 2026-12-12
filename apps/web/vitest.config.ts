import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'web',
    // The integration test starts a Vite dev server with the React Router plugin.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
