/**
 * Creates or updates the least-privilege roles of the web app, the redirect service and the
 * API (`pnpm db:provision`, after `pnpm db:migrate`). Idempotent.
 */
import { createLogger, logLevelSchema } from '@kandlink/logger';

import { loadMigrationEnv } from '../src/env.ts';
import { connectionErrorHint } from '../src/errors.ts';
import { provisionApiRole, provisionAppRole, provisionRedirectRole } from '../src/provision.ts';

const logger = createLogger({
  service: 'provision',
  level: logLevelSchema.catch('info').parse(process.env['LOG_LEVEL']),
});

try {
  const { appUrl, redirectUrl, apiUrl, ownerUrl } = loadMigrationEnv(process.env);
  const roles = [appUrl, redirectUrl, apiUrl].map((url) => new URL(url).username);
  if (new Set(roles).size !== roles.length) {
    throw new Error(
      'DATABASE_URL, REDIRECT_DATABASE_URL and API_DATABASE_URL must use different roles',
    );
  }
  await provisionAppRole(ownerUrl, appUrl);
  await provisionRedirectRole(ownerUrl, redirectUrl);
  await provisionApiRole(ownerUrl, apiUrl);
  logger.info('app, redirect and API roles provisioned');
} catch (error) {
  logger.fatal({ err: error, hint: connectionErrorHint(error) }, 'provisioning failed');
  process.exitCode = 1;
}
