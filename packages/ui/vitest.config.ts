import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'ui',
    // Component tests opt into a DOM with a `@vitest-environment happy-dom` comment.
    environment: 'node',
  },
});
