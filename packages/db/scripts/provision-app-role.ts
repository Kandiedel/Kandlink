/** Creates or updates the least-privilege app role (`pnpm db:provision`). Idempotent. */
import { createLogger, logLevelSchema } from '@kandlink/logger';

import { loadMigrationEnv } from '../src/env.ts';
import { connectionErrorHint } from '../src/errors.ts';
import { provisionAppRole } from '../src/provision.ts';

const logger = createLogger({
  service: 'provision',
  level: logLevelSchema.catch('info').parse(process.env['LOG_LEVEL']),
});

try {
  const { appUrl, ownerUrl } = loadMigrationEnv(process.env);
  await provisionAppRole(ownerUrl, appUrl);
  logger.info('app role provisioned');
} catch (error) {
  logger.fatal({ err: error, hint: connectionErrorHint(error) }, 'provisioning failed');
  process.exitCode = 1;
}
