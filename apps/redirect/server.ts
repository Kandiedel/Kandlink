// The redirect service's HTTP server: `pnpm dev:redirect` locally (on SHORT_LINK_ORIGIN),
// `pnpm --filter @kandlink/redirect start` in production (on HOST:PORT behind the proxy).
import { createServer } from 'node:http';
import { parseArgs } from 'node:util';

import { createBlockedDomainList, createRedirectResolver } from '@kandlink/core';
import {
  createBlockedDomainSource,
  createClickWriter,
  createDatabase,
  createRedirectTargetSource,
} from '@kandlink/db';
import { createLogger } from '@kandlink/logger';
import { createRateLimiter, valkeyScriptRunner } from '@kandlink/rate-limit';
import { connectValkey, createValkeyLinkCache, throttled } from '@kandlink/server';

import { loadPageAssets } from './src/assets.ts';
import { createClickBuffer } from './src/click-buffer.ts';
import { loadRedirectConfig } from './src/config.ts';
import { createDailySalts, createValkeySaltStore } from './src/daily-salt.ts';
import { loadCountryDatabase } from './src/geoip.ts';
import { createRedirectHandler } from './src/handler.ts';
import { createNodeListener } from './src/node.ts';

const { values } = parseArgs({ options: { dev: { type: 'boolean', default: false } } });
const config = loadRedirectConfig(process.env, { development: values.dev });
const logger = createLogger({ service: 'redirect', level: config.logLevel });
const warn = throttled(60_000);

const countries =
  config.countryDatabasePath === null
    ? null
    : await loadCountryDatabase(config.countryDatabasePath);
if (countries === null) {
  logger.warn('GEOIP_DATABASE_PATH is not set; clicks are stored without a country');
} else {
  logger.info(
    { type: countries.info.type, builtAt: countries.info.builtAt },
    'Country database loaded',
  );
}

const database = createDatabase({ url: config.databaseUrl, applicationName: 'redirect' });
const valkey = connectValkey(process.env, logger);
const clicks = createClickBuffer({
  writer: createClickWriter(database.db),
  salts: createDailySalts({
    store: createValkeySaltStore(valkey),
    onUnavailable: (error) => {
      warn(() => {
        logger.warn({ err: error }, 'Visitor salt unavailable; using a salt of this instance');
      });
    },
  }),
  logger,
  ...(countries === null ? {} : { country: countries.lookup }),
});
// Read again every minute; a failed read keeps the list read last.
const warnBlockedDomains = throttled(60_000);
const blockedDomains = createBlockedDomainList({
  source: createBlockedDomainSource(database.db),
  configured: config.site.links.blockedDomains,
  onError: (error) => {
    warnBlockedDomains(() => {
      logger.warn({ err: error }, 'Blocked domains cannot be read; using the list read last');
    });
  },
});
const handler = createRedirectHandler({
  site: config.site,
  resolve: createRedirectResolver({
    source: createRedirectTargetSource(database.db),
    blockedDomains,
    cache: createValkeyLinkCache(valkey),
    onCacheError: (error) => {
      warn(() => {
        logger.warn({ err: error }, 'Link cache unavailable; answering from the database');
      });
    },
  }),
  rateLimiter: createRateLimiter({
    runScript: valkeyScriptRunner(valkey),
    keyPrefix: 'redirect',
    keySecret: config.rateLimitKeySecret,
    onUnavailable: (error, rule) => {
      warn(() => {
        logger.warn({ err: error, rule: rule.name }, 'Rate limits cannot be checked');
      });
    },
  }),
  assets: await loadPageAssets(),
  clicks,
  logger,
});

const server = createServer(
  createNodeListener({
    handler,
    trustedHops: config.listen.trustedHops,
    onError: (error) => {
      logger.error({ err: error }, 'Unhandled server error');
    },
  }),
);

server.listen(config.listen.port, config.listen.host, () => {
  logger.info(
    { host: config.listen.host, port: config.listen.port, origin: config.listen.origin },
    'Redirect server listening',
  );
});

/** Longer than this and the process ends anyway, so the orchestrator never waits forever. */
const shutdownTimeoutMs = 10_000;

/**
 * Stops taking requests, finishes the running ones, writes the buffered clicks and closes
 * the connections. Health checks for the orchestrator follow with the containers step.
 */
async function shutDown(signal: string): Promise<void> {
  logger.info({ signal }, 'Shutting down');
  setTimeout(() => {
    logger.error('Shutdown timed out');
    process.exit(1);
  }, shutdownTimeoutMs).unref();
  const closed = new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
  server.closeIdleConnections();
  await closed;
  blockedDomains.close();
  await clicks.close();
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
