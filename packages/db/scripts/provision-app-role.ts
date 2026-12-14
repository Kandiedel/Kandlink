/**
 * Creates or updates the least-privilege roles of the web app and the redirect service
 * (`pnpm db:provision`, after `pnpm db:migrate`). Idempotent.
 */
import { createLogger, logLevelSchema } from '@kandlink/logger';

import { loadMigrationEnv } from '../src/env.ts';
import { connectionErrorHint } from '../src/errors.ts';
import { provisionAppRole, provisionRedirectRole } from '../src/provision.ts';

const logger = createLogger({
  service: 'provision',
  level: logLevelSchema.catch('info').parse(process.env['LOG_LEVEL']),
});

try {
  const { appUrl, redirectUrl, ownerUrl } = loadMigrationEnv(process.env);
  if (new URL(appUrl).username === new URL(redirectUrl).username) {
    throw new Error('DATABASE_URL and REDIRECT_DATABASE_URL must use different roles');
  }
  await provisionAppRole(ownerUrl, appUrl);
  await provisionRedirectRole(ownerUrl, redirectUrl);
  logger.info('app and redirect roles provisioned');
} catch (error) {
  logger.fatal({ err: error, hint: connectionErrorHint(error) }, 'provisioning failed');
  process.exitCode = 1;
}
