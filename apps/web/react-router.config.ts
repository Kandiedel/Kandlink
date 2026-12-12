import type { Config } from '@react-router/dev/config';

export default {
  // Every page is rendered on the server, so language and theme are correct on first paint.
  ssr: true,
} satisfies Config;
