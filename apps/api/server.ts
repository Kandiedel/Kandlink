// The API's HTTP server: `pnpm dev:api` locally (on API_ORIGIN), `pnpm --filter
// @kandlink/api start` in production (on HOST:PORT behind the proxy).
import { parseArgs } from 'node:util';

import {
  createApiKeyAuthenticator,
  createLinkService,
  createLinkStatisticsService,
} from '@kandlink/core';
import {
  createApiKeyAuthRepository,
  createBlockedDomainLookup,
  createClickStatisticsRepository,
  createDatabase,
  createLinkRepository,
} from '@kandlink/db';
import { createLogger } from '@kandlink/logger';
import { createRateLimiter, valkeyScriptRunner } from '@kandlink/rate-limit';
import {
  connectValkey,
  createValkeyLinkCache,
  linkCreationKeyPrefix,
  resolveClientAddress,
  throttled,
} from '@kandlink/server';
import { brandNames, shortLinkUrl } from '@kandlink/site-config';
import { createAdaptorServer } from '@hono/node-server';

import { createApiApp } from './src/app.ts';
import { loadApiConfig } from './src/config.ts';
import { createOpenApiDocument } from './src/openapi.ts';

const { values } = parseArgs({ options: { dev: { type: 'boolean', default: false } } });
const config = loadApiConfig(process.env, { development: values.dev });
const { site } = config;
const logger = createLogger({ service: 'api', level: config.logLevel });
const warn = throttled(60_000);

const database = createDatabase({ url: config.databaseUrl, applicationName: 'api' });
const valkey = connectValkey(process.env, logger);

const links = createLinkService({
  links: createLinkRepository(database.db, {
    configuredBlockedDomains: site.links.blockedDomains,
  }),
  listedDomains: createBlockedDomainLookup(database.db),
  policy: { ownHostnames: site.ownHostnames, blockedDomains: site.links.blockedDomains },
  extraReservedAliases: brandNames(site.brand),
  // The redirect service drops its cached copy of every changed code at once.
  cache: createValkeyLinkCache(valkey),
  onCacheError: (error) => {
    logger.warn(
      { err: error },
      'Link cache could not be updated; the redirect may be stale for a few minutes',
    );
  },
});

const onRateLimitUnavailable = (error: unknown, rule: { readonly name: string }) => {
  warn(() => {
    logger.warn({ err: error, rule: rule.name }, 'Rate limits cannot be checked');
  });
};

const app = createApiApp({
  authenticator: createApiKeyAuthenticator({
    keys: createApiKeyAuthRepository(database.db),
    prefix: site.brand.apiKeyPrefix,
    onTouchError: (error) => {
      warn(() => {
        logger.warn({ err: error }, 'The last use of an API key could not be saved');
      });
    },
  }),
  links,
  statistics: createLinkStatisticsService({
    links,
    statistics: createClickStatisticsRepository(database.db),
  }),
  rateLimiter: createRateLimiter({
    runScript: valkeyScriptRunner(valkey),
    keyPrefix: 'api',
    keySecret: config.rateLimitKeySecret,
    onUnavailable: onRateLimitUnavailable,
  }),
  linkCreationLimiter: createRateLimiter({
    runScript: valkeyScriptRunner(valkey),
    keyPrefix: linkCreationKeyPrefix,
    keySecret: config.rateLimitKeySecret,
    onUnavailable: onRateLimitUnavailable,
  }),
  shortUrl: (code) => shortLinkUrl(site, code),
  openApiDocument: createOpenApiDocument({
    title: `${site.brand.name} API`,
    serverUrl: site.origins.api,
  }),
  https: new URL(site.origins.api).protocol === 'https:',
  logger,
});

const server = createAdaptorServer({
  fetch: (request, { incoming }) =>
    app.fetch(request, {
      clientAddress: resolveClientAddress({
        socketAddress: incoming.socket.remoteAddress,
        forwardedFor: request.headers.get('X-Forwarded-For'),
        trustedHops: config.listen.trustedHops,
      }),
    }),
});

server.listen(config.listen.port, config.listen.host, () => {
  logger.info(
    { host: config.listen.host, port: config.listen.port, origin: config.listen.origin },
    'API server listening',
  );
});

/** Longer than this and the process ends anyway, so the orchestrator never waits forever. */
const shutdownTimeoutMs = 10_000;

/** Stops taking requests, finishes the running ones and closes the connections. */
async function shutDown(signal: string): Promise<void> {
  logger.info({ signal }, 'Shutting down');
  setTimeout(() => {
    logger.error('Shutdown timed out');
    process.exit(1);
  }, shutdownTimeoutMs).unref();
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
  await database.close();
  valkey.destroy();
  logger.info('Shut down');
}

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    shutDown(signal).catch((error: unknown) => {
      logger.error({ err: error }, 'Shutdown failed');
      process.exitCode = 1;
    });
  });
}
