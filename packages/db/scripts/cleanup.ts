/**
 * Deletes what no request can use any more (`pnpm jobs:cleanup`): email changes that were not
 * confirmed in time, expired or used tokens, expired and idle sessions, and abuse reports
 * resolved more than 90 days ago. Meant to run once a day; safe to run more often and on
 * several hosts at once. Exits with 1 when it fails, so a scheduler can report it.
 */
import { cleanupCutoffs } from '@kandlink/core';
import { createLogger, logLevelSchema } from '@kandlink/logger';

import { createDatabase } from '../src/client.ts';
import { loadDatabaseUrl } from '../src/env.ts';
import { connectionErrorHint } from '../src/errors.ts';
import { createCleanup } from '../src/repositories/cleanup.ts';

const logger = createLogger({
  service: 'jobs',
  level: logLevelSchema.catch('info').parse(process.env['LOG_LEVEL']),
});

try {
  const connection = createDatabase({
    url: loadDatabaseUrl(process.env),
    applicationName: 'cleanup',
    maxConnections: 1,
  });
  try {
    const result = await createCleanup(connection.db).run(cleanupCutoffs(new Date()));
    // The log redacts every key that mentions tokens or sessions, counts included, so the
    // counts are logged under names of their own.
    logger.info(
      {
        deleted: {
          emailChanges: result.pendingEmailChanges,
          emailLinks: result.userTokens,
          signIns: result.sessions,
          abuseReports: result.abuseReports,
        },
      },
      'cleanup done',
    );
  } finally {
    await connection.close();
  }
} catch (error) {
  logger.fatal({ err: error, hint: connectionErrorHint(error, 'app') }, 'cleanup failed');
  process.exitCode = 1;
}
