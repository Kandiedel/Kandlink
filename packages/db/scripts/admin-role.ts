/**
 * Gives an account the admin role or takes it away: `pnpm admin:grant <username>` and
 * `pnpm admin:revoke <username>`. Exits with 1 when the account does not exist or the
 * database cannot be reached.
 */
import { parseArgs } from 'node:util';

import { createLogger, logLevelSchema } from '@kandlink/logger';

import { setUserRole } from '../src/admin-role.ts';
import { createDatabase } from '../src/client.ts';
import { loadDatabaseUrl } from '../src/env.ts';
import { connectionErrorHint } from '../src/errors.ts';

const logger = createLogger({
  service: 'admin-role',
  level: logLevelSchema.catch('info').parse(process.env['LOG_LEVEL']),
});

const usage = 'usage: admin-role.ts grant|revoke <username>';

try {
  const { positionals } = parseArgs({ allowPositionals: true });
  const [command, username] = positionals;
  if ((command !== 'grant' && command !== 'revoke') || username === undefined) {
    throw new Error(usage);
  }
  const role = command === 'grant' ? 'admin' : 'user';
  const connection = createDatabase({
    url: loadDatabaseUrl(process.env),
    applicationName: 'admin-role',
    maxConnections: 1,
  });
  try {
    const result = await setUserRole(connection.db, username, role);
    if (result === 'notFound') {
      logger.error({ username }, 'no account with this username');
      process.exitCode = 1;
    } else {
      logger.info(
        { username, role },
        result === 'changed' ? 'role changed' : 'the account has this role already',
      );
    }
  } finally {
    await connection.close();
  }
} catch (error) {
  logger.fatal({ err: error, hint: connectionErrorHint(error, 'app') }, 'changing the role failed');
  process.exitCode = 1;
}
