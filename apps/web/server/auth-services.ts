import {
  createAccountService,
  createEmailVerificationService,
  createPasswordResetService,
  createPwnedPasswordsCheck,
  createSessionService,
  noBreachedPasswordCheck,
} from '@kandlink/core';
import {
  createDatabase,
  createSessionRepository,
  createUserRepository,
  createUserTokenRepository,
  loadDatabaseUrl,
} from '@kandlink/db';
import { parseEnv } from '@kandlink/site-config';
import { z } from 'zod';

import { createAppMail } from './mail.ts';

import type { AuthServices } from '../app/lib/session.server.ts';
import type { MailWorker } from '@kandlink/core';
import type { Logger } from '@kandlink/logger';
import type { RateLimiter } from '@kandlink/rate-limit';
import type { EnvSource, SiteConfig } from '@kandlink/site-config';

const authEnvSchema = z.object({
  PASSWORD_BREACH_CHECK: z.enum(['on', 'off'], { error: 'must be "on" or "off"' }).default('on'),
});

export interface AppAuthServices {
  readonly services: AuthServices;
  /** The background worker that delivers account mails. */
  readonly mailWorker: MailWorker;
  /** Closes the database pool (graceful shutdown, after stopping the mail worker). */
  readonly close: () => Promise<void>;
}

export interface AppAuthServicesOptions {
  readonly env: EnvSource;
  readonly site: SiteConfig;
  readonly rateLimiter: RateLimiter;
  readonly logger: Pick<Logger, 'info' | 'warn' | 'error'>;
}

/**
 * Connects to PostgreSQL with the least-privilege app role (`DATABASE_URL`) and builds the
 * account and session services and the account mails. The pool connects lazily, so the app
 * starts even while the database is still coming up; requests that need it fail until it is
 * reachable.
 */
export function createAppAuthServices({
  env,
  site,
  rateLimiter,
  logger,
}: AppAuthServicesOptions): AppAuthServices {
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
  const users = createUserRepository(connection.db);
  const tokens = createUserTokenRepository(connection.db);
  const mail = createAppMail({ env, site, db: connection.db, users, tokens, rateLimiter, logger });
  const accounts = createAccountService({
    users,
    breachedPasswords,
    mail: mail.queue,
    extraReservedUsernames: brandUsernames(site.brand),
  });
  const sessions = createSessionService({ sessions: createSessionRepository(connection.db) });
  const emailVerification = createEmailVerificationService({ tokens, mail: mail.queue });
  const passwordReset = createPasswordResetService({
    users,
    tokens,
    breachedPasswords,
    mail: mail.queue,
  });
  return {
    services: { accounts, sessions, emailVerification, passwordReset },
    mailWorker: mail.worker,
    close: () => connection.close(),
  };
}

/** The product and parent brand must not be taken as usernames by anyone. */
function brandUsernames(brand: SiteConfig['brand']): ReadonlySet<string> {
  return new Set([brand.name, brand.parentName].map((name) => name.toLowerCase()));
}
