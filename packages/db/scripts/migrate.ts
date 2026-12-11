/** Applies pending migrations. Run explicitly (`pnpm db:migrate`), never on app start. */
import { createLogger, logLevelSchema } from '@kandlink/logger';

import { loadMigrationEnv } from '../src/env.ts';
import { connectionErrorHint } from '../src/errors.ts';
import { runMigrations } from '../src/migrate.ts';

const logger = createLogger({
  service: 'migrate',
  level: logLevelSchema.catch('info').parse(process.env['LOG_LEVEL']),
});

try {
  const { ownerUrl } = loadMigrationEnv(process.env);
  await runMigrations(ownerUrl);
  logger.info('migrations applied');
} catch (error) {
  logger.fatal({ err: error, hint: connectionErrorHint(error) }, 'migrations failed');
  process.exitCode = 1;
}
