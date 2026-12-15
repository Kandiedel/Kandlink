// The website's HTTP server, for development (`pnpm dev:site`, with Vite) and production
// (`pnpm --filter @kandlink/site start`, after `pnpm build`).
import { createServer } from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { createStaticFileHandler } from '@kandlink/server/http';
import { toServerBuild } from '@kandlink/server/react-router';

import { logger } from './app/lib/logger.server.ts';
import { loadServerConfig } from './server/config.ts';
import { createSiteRequestListener } from './server/site-server.ts';

import type { IncomingMessage, ServerResponse } from 'node:http';

const { values } = parseArgs({ options: { dev: { type: 'boolean', default: false } } });
const development = values.dev;
const config = loadServerConfig(process.env, { development });
const appRoot = fileURLToPath(new URL('.', import.meta.url));

const httpServer = createServer();
const onError = (error: unknown) => {
  logger.error({ err: error }, 'Unhandled server error');
};

if (development) {
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({
    root: appRoot,
    // Hot reload shares the website's port, so the CSP needs no extra origin.
    server: { middlewareMode: true, ws: { server: httpServer } },
  });
  const listener = createSiteRequestListener({
    loadBuild: async () =>
      toServerBuild(await vite.ssrLoadModule('virtual:react-router/server-build')),
    mode: 'development',
    origin: config.origin,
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
  const listener = createSiteRequestListener({
    loadBuild: () => Promise.resolve(build),
    mode: 'production',
    origin: config.origin,
    staticFiles: createStaticFileHandler(`${appRoot}build/client`),
    onError,
  });
  httpServer.on('request', listener);
}

httpServer.listen(config.port, config.host, () => {
  logger.info(
    { host: config.host, port: config.port, origin: config.origin, development },
    'Site server listening',
  );
});
