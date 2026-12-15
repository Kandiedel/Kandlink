// Build configuration, also used by the development server in server.ts (Vite in middleware
// mode), which listens on SITE_ORIGIN.
import { fileURLToPath } from 'node:url';

import { reactRouter } from '@react-router/dev/vite';
import { defineConfig } from 'vite';

const publicDir = fileURLToPath(new URL('../../assets/brand/public', import.meta.url));

export default defineConfig({
  plugins: [reactRouter()],
  publicDir,
});
