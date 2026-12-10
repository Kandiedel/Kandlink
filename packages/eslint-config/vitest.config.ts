import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'eslint-config',
    // Type-aware linting starts a TypeScript program, which is slow on the first run.
    testTimeout: 30_000,
  },
});
