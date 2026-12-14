// Build configuration, also used by the development server in server.ts (Vite in middleware
// mode), which listens on APP_ORIGIN.
import { fileURLToPath } from 'node:url';

import { reactRouter } from '@react-router/dev/vite';
import { defineConfig } from 'vite';

const publicDir = fileURLToPath(new URL('../../assets/brand/public', import.meta.url));

export default defineConfig({
  plugins: [reactRouter()],
  publicDir,
  server: {
    // The file mail adapter writes to .mail/ (also e2e/.mail/). A new mail there would
    // otherwise reload the page, and a confirmation page would lose its result: the
    // reload opens it again without the token that was just used.
    watch: { ignored: ['**/.mail/**'] },
  },
});
