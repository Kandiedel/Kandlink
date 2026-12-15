// Loads the real React Router server build through Vite's SSR module loader, with a test
// environment, so tests see exactly what the app would render.
import { fileURLToPath } from 'node:url';

import { createServer } from 'vite';
import { vi } from 'vitest';

import { isServerBuild } from '@kandlink/server/react-router';

import type { ServerBuild } from 'react-router';

export const testAppOrigin = 'http://app.brand.localhost:5173';

export const testEnv = {
  NODE_ENV: 'test',
  BRAND_NAME: 'Testbrand',
  BRAND_PARENT_NAME: 'Parent',
  BRAND_PARENT_URL: 'http://parent.localhost',
  BRAND_API_KEY_PREFIX: 'tb',
  SITE_ORIGIN: 'http://brand.localhost:5174',
  APP_ORIGIN: testAppOrigin,
  API_ORIGIN: 'http://api.brand.localhost:5175',
  SHORT_LINK_ORIGIN: 'http://short.localhost:5176',
  MAIL_PROVIDER: 'resend',
  MAIL_FROM_ADDRESS: 'no-reply@mail.brand.localhost',
  MAIL_FROM_NAME: 'Testbrand',
  CSRF_SECRET: 'test-csrf-secret-with-at-least-32-characters',
  // Expected rejections would otherwise fill the test output with warnings.
  LOG_LEVEL: 'silent',
} as const;

export interface TestApp {
  readonly loadBuild: () => Promise<ServerBuild>;
  readonly close: () => Promise<void>;
}

const root = fileURLToPath(new URL('../..', import.meta.url));

/** Stubs the environment and starts Vite in middleware mode; `close` undoes both. */
export async function startTestApp(): Promise<TestApp> {
  for (const [name, value] of Object.entries(testEnv)) {
    vi.stubEnv(name, value);
  }
  const vite = await createServer({
    root,
    configFile: `${root}/vite.config.ts`,
    logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, watch: null },
  });
  return {
    async loadBuild() {
      const build = await vite.ssrLoadModule('virtual:react-router/server-build');
      if (!isServerBuild(build)) {
        throw new TypeError('virtual:react-router/server-build is not a server build');
      }
      return build;
    },
    async close() {
      await vite.close();
      vi.unstubAllEnvs();
    },
  };
}
