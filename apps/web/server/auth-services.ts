import {
  createAccountService,
  createPwnedPasswordsCheck,
  createSessionService,
  noBreachedPasswordCheck,
} from '@kandlink/core';
import {
  createDatabase,
  createSessionRepository,
  createUserRepository,
  loadDatabaseUrl,
} from '@kandlink/db';
import { parseEnv } from '@kandlink/site-config';
import { z } from 'zod';

import type { AuthServices } from '../app/lib/session.server.ts';
import type { Logger } from '@kandlink/logger';
import type { EnvSource, SiteConfig } from '@kandlink/site-config';

const authEnvSchema = z.object({
  PASSWORD_BREACH_CHECK: z.enum(['on', 'off'], { error: 'must be "on" or "off"' }).default('on'),
});

export interface AppAuthServices {
  readonly services: AuthServices;
  /** Closes the database pool (graceful shutdown). */
  readonly close: () => Promise<void>;
}

/**
 * Connects to PostgreSQL with the least-privilege app role (`DATABASE_URL`) and builds the
 * account and session services. The pool connects lazily, so the app starts even while the
 * database is still coming up; requests that need it fail until it is reachable.
 */
export function createAppAuthServices(
  env: EnvSource,
  site: Pick<SiteConfig, 'brand'>,
  logger: Pick<Logger, 'warn'>,
): AppAuthServices {
  const { PASSWORD_BREACH_CHECK } = parseEnv(authEnvSchema, env);
  const connection = createDatabase({ url: loadDatabaseUrl(env), applicationName: 'web' });
  const breachedPasswords =
    PASSWORD_BREACH_CHECK === 'on'
      ? createPwnedPasswordsCheck({
          onUnavailable: (error) => {
            logger.warn({ err: error }, 'Pwned Passwords unavailable; password accepted');
          },
        })
      : noBreachedPasswordCheck;
  const accounts = createAccountService({
    users: createUserRepository(connection.db),
    breachedPasswords,
    extraReservedUsernames: brandUsernames(site.brand),
  });
  const sessions = createSessionService({ sessions: createSessionRepository(connection.db) });
  return { services: { accounts, sessions }, close: () => connection.close() };
}

/** The product and parent brand must not be taken as usernames by anyone. */
function brandUsernames(brand: SiteConfig['brand']): ReadonlySet<string> {
  return new Set([brand.name, brand.parentName].map((name) => name.toLowerCase()));
}
