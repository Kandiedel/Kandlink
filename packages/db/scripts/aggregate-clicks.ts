/**
 * Turns raw clicks older than the retention period into daily aggregates and removes them
 * (`pnpm jobs:aggregate-clicks`). Meant to run once a day; safe to run more often and on
 * several hosts at once. Exits with 1 when it fails, so a scheduler can report it.
 */
import { retentionCutoffDay } from '@kandlink/core';
import { createLogger, logLevelSchema } from '@kandlink/logger';

import { createDatabase } from '../src/client.ts';
import { loadClickAggregationEnv } from '../src/env.ts';
import { connectionErrorHint } from '../src/errors.ts';
import { createClickAggregator } from '../src/repositories/click-aggregation.ts';

const logger = createLogger({
  service: 'jobs',
  level: logLevelSchema.catch('info').parse(process.env['LOG_LEVEL']),
});

try {
  const env = loadClickAggregationEnv(process.env);
  const connection = createDatabase({
    url: env.databaseUrl,
    applicationName: 'aggregate-clicks',
    maxConnections: 1,
  });
  try {
    const cutoffDay = retentionCutoffDay(new Date(), env.retentionDays);
    const result = await createClickAggregator(connection.db).aggregateBefore(cutoffDay);
    logger.info(
      { cutoffDay, retentionDays: env.retentionDays, ...result },
      result.busy ? 'clicks partly aggregated, another run is active' : 'clicks aggregated',
    );
  } finally {
    await connection.close();
  }
} catch (error) {
  logger.fatal(
    { err: error, hint: connectionErrorHint(error, 'app') },
    'aggregating clicks failed',
  );
  process.exitCode = 1;
}
