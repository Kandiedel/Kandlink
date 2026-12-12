// Build and dev server configuration. The dev server address comes from APP_ORIGIN in .env
// (loaded by `pnpm dev` through `node --env-file`), so that cookies behave as in production.
import { fileURLToPath } from 'node:url';

import { reactRouter } from '@react-router/dev/vite';
import { loadSiteConfig } from '@kandlink/site-config';
import { defineConfig } from 'vite';

import type { ServerOptions } from 'vite';

const publicDir = fileURLToPath(new URL('../../assets/brand/public', import.meta.url));

export default defineConfig(({ command }) => ({
  plugins: [reactRouter()],
  publicDir,
  ...(command === 'serve' ? { server: devServerOptions() } : {}),
}));

/** Local development runs on APP_ORIGIN, which must point to localhost or `*.localhost`. */
function devServerOptions(): ServerOptions {
  const appOrigin = new URL(loadSiteConfig(process.env).origins.app);
  const { hostname, port } = appOrigin;
  if (hostname !== 'localhost' && !hostname.endsWith('.localhost')) {
    throw new Error(
      `APP_ORIGIN must use localhost or a *.localhost subdomain for local development (README, "Local development"), got ${hostname}`,
    );
  }
  if (port === '') {
    throw new Error('APP_ORIGIN must include a port for local development, e.g. :5173');
  }
  return { host: 'localhost', port: Number(port), strictPort: true };
}
