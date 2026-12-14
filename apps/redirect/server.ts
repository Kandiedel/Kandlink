// The redirect service's HTTP server: `pnpm dev:redirect` locally (on SHORT_LINK_ORIGIN),
// `pnpm --filter @kandlink/redirect start` in production (on HOST:PORT behind the proxy).
import { createServer } from 'node:http';
import { parseArgs } from 'node:util';

import { createRedirectResolver } from '@kandlink/core';
import { createDatabase, createRedirectTargetSource } from '@kandlink/db';
import { createLogger } from '@kandlink/logger';
import { createRateLimiter, valkeyScriptRunner } from '@kandlink/rate-limit';
import { connectValkey, createValkeyLinkCache, throttled } from '@kandlink/server';

import { loadPageAssets } from './src/assets.ts';
import { loadRedirectConfig } from './src/config.ts';
import { createRedirectHandler } from './src/handler.ts';
import { createNodeListener } from './src/node.ts';

const { values } = parseArgs({ options: { dev: { type: 'boolean', default: false } } });
const config = loadRedirectConfig(process.env, { development: values.dev });
const logger = createLogger({ service: 'redirect', level: config.logLevel });
const warn = throttled(60_000);

const database = createDatabase({ url: config.databaseUrl, applicationName: 'redirect' });
const valkey = connectValkey(process.env, logger);
const handler = createRedirectHandler({
  site: config.site,
  resolve: createRedirectResolver({
    source: createRedirectTargetSource(database.db),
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
