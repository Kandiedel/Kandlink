// The web app's HTTP server, for development (`pnpm dev:web`, with Vite) and production
// (`pnpm --filter @kandlink/web start`, after `pnpm build`).
import { createServer } from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { connectValkey, createValkeyLinkCache } from '@kandlink/server';

import { siteConfig } from './app/lib/config.server.ts';
import { logger } from './app/lib/logger.server.ts';
import { createAppRequestListener } from './server/app-server.ts';
import { createAppAuthServices } from './server/auth-services.ts';
import { isServerBuild } from './server/build.ts';
import { loadServerConfig } from './server/config.ts';
import { createAppRateLimiter } from './server/rate-limiter.ts';
import { createStaticFileHandler } from './server/static-files.ts';

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ServerBuild } from 'react-router';

const { values } = parseArgs({ options: { dev: { type: 'boolean', default: false } } });
const development = values.dev;
const config = loadServerConfig(process.env, { development });
const appRoot = fileURLToPath(new URL('.', import.meta.url));
const valkey = connectValkey(process.env, logger);
const rateLimiter = createAppRateLimiter(valkey, process.env, siteConfig.environment, logger);
const { services: authServices } = createAppAuthServices({
  env: process.env,
  site: siteConfig,
  rateLimiter,
  linkCache: createValkeyLinkCache(valkey),
  logger,
});

const httpServer = createServer();
const onError = (error: unknown) => {
  logger.error({ err: error }, 'Unhandled server error');
};

if (development) {
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({
    root: appRoot,
    // Hot reload shares the app's port, so the CSP needs no extra origin.
    server: { middlewareMode: true, ws: { server: httpServer } },
  });
  const listener = createAppRequestListener({
    loadBuild: async () =>
      toServerBuild(await vite.ssrLoadModule('virtual:react-router/server-build')),
    mode: 'development',
    origin: config.origin,
    trustedHops: config.trustedHops,
    rateLimiter,
    authServices,
    onError,
  });
  httpServer.on('request', (request: IncomingMessage, response: ServerResponse) => {
    vite.middlewares(request, response, () => {
      listener(request, response);
    });
  });
} else {
  const buildModule: unknown = await import(pathToFileURL(`${appRoot}build/server/index.js`).href);
  const build = toServerBuild(buildModule);
  const listener = createAppRequestListener({
    loadBuild: () => Promise.resolve(build),
    mode: 'production',
    origin: config.origin,
    trustedHops: config.trustedHops,
    rateLimiter,
    authServices,
    staticFiles: createStaticFileHandler(`${appRoot}build/client`),
    onError,
  });
  httpServer.on('request', listener);
}

httpServer.listen(config.port, config.host, () => {
  logger.info(
    { host: config.host, port: config.port, origin: config.origin, development },
    'Web server listening',
  );
});

function toServerBuild(module: unknown): ServerBuild {
  if (typeof module !== 'object' || module === null || !isServerBuild(module)) {
    throw new TypeError('The React Router server build is missing or invalid');
  }
  return module;
}
