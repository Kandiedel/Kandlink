/** Fills the local database with demo data (`pnpm db:seed`). Development only. */
import { createLogger, logLevelSchema } from '@kandlink/logger';
import { parseEnv } from '@kandlink/site-config';
import { z } from 'zod';

import { createDatabase } from '../src/client.ts';
import { loadDatabaseUrl } from '../src/env.ts';
import { connectionErrorHint } from '../src/errors.ts';
import { seedDevelopmentData } from '../src/seed.ts';

const logger = createLogger({
  service: 'seed',
  level: logLevelSchema.catch('info').parse(process.env['LOG_LEVEL']),
});

try {
  // Refuse to run anywhere but a development environment.
  parseEnv(
    z.object({ NODE_ENV: z.literal('development', { error: 'must be "development" to seed' }) }),
    process.env,
  );
  const connection = createDatabase({
    url: loadDatabaseUrl(process.env),
    applicationName: 'seed',
    maxConnections: 1,
  });
  try {
    await seedDevelopmentData(connection.db);
  } finally {
    await connection.close();
  }
  logger.info('development data seeded');
} catch (error) {
  logger.fatal({ err: error, hint: connectionErrorHint(error) }, 'seeding failed');
  process.exitCode = 1;
}
