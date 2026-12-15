import {
  createAbuseReportService,
  createAccountDataService,
  createAccountService,
  createApiKeyService,
  createBlockedDomainService,
  createEmailChangeService,
  createEmailVerificationService,
  createLinkModerationService,
  createLinkService,
  createLinkStatisticsService,
  createPasswordResetService,
  createPwnedPasswordsCheck,
  createSessionService,
  noBreachedPasswordCheck,
} from '@kandlink/core';
import {
  createAbuseReportRepository,
  createAccountDataRepository,
  createApiKeyRepository,
  createBlockedDomainLookup,
  createBlockedDomainRepository,
  createDatabase,
  createClickStatisticsRepository,
  createLinkModerationRepository,
  createLinkRepository,
  createPendingEmailChangeRepository,
  createSessionRepository,
  createUserRepository,
  createUserTokenRepository,
  loadDatabaseUrl,
} from '@kandlink/db';
import { brandNames, parseEnv } from '@kandlink/site-config';
import { z } from 'zod';

import { createAppMail } from './mail.ts';

import type { AuthServices } from '../app/lib/session.server.ts';
import type { LinkCacheInvalidation, MailWorker } from '@kandlink/core';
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
  /** Told about changed links, so the redirect service does not serve them stale. */
  readonly linkCache: LinkCacheInvalidation;
  readonly logger: Pick<Logger, 'info' | 'warn' | 'error'>;
}

/**
 * Connects to PostgreSQL with the least-privilege app role (`DATABASE_URL`) and builds the
 * account, session and link services and the account mails. The pool connects lazily, so the app
 * starts even while the database is still coming up; requests that need it fail until it is
 * reachable.
 */
export function createAppAuthServices({
  env,
  site,
  rateLimiter,
  linkCache,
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
  const emailChanges = createPendingEmailChangeRepository(connection.db);
  // Links whose target is on the configured list count as blocked, like the listed ones.
  const blocklist = { configuredBlockedDomains: site.links.blockedDomains };
  const linkRepository = createLinkRepository(connection.db, blocklist);
  const reportRepository = createAbuseReportRepository(connection.db);
  const mail = createAppMail({
    env,
    site,
    db: connection.db,
    users,
    tokens,
    emailChanges,
    links: linkRepository,
    reports: reportRepository,
    rateLimiter,
    logger,
  });
  const accounts = createAccountService({
    users,
    breachedPasswords,
    mail: mail.queue,
    extraReservedUsernames: brandNames(site.brand),
  });
  const sessions = createSessionService({ sessions: createSessionRepository(connection.db) });
  const emailVerification = createEmailVerificationService({ tokens, mail: mail.queue });
  const passwordReset = createPasswordResetService({
    users,
    tokens,
    breachedPasswords,
    mail: mail.queue,
  });
  const emailChange = createEmailChangeService({
    users,
    changes: emailChanges,
    mail: mail.queue,
  });
  const onLinkCacheError = (error: unknown) => {
    logger.warn(
      { err: error },
      'Link cache could not be updated; the redirect may be stale for a few minutes',
    );
  };
  const links = createLinkService({
    links: linkRepository,
    listedDomains: createBlockedDomainLookup(connection.db),
    policy: { ownHostnames: site.ownHostnames, blockedDomains: site.links.blockedDomains },
    extraReservedAliases: brandNames(site.brand),
    cache: linkCache,
    onCacheError: onLinkCacheError,
  });
  const moderation = createLinkModerationService({
    moderation: createLinkModerationRepository(connection.db, blocklist),
    mail: mail.queue,
    cache: linkCache,
    onCacheError: onLinkCacheError,
  });
  const reports = createAbuseReportService({
    reports: reportRepository,
    mail: mail.queue,
    notifyOperators: site.mail.abuseReportAddress !== null,
  });
  const domains = createBlockedDomainService({
    domains: createBlockedDomainRepository(connection.db),
    ownHostnames: site.ownHostnames,
  });
  const statistics = createLinkStatisticsService({
    links,
    statistics: createClickStatisticsRepository(connection.db),
  });
  const accountData = createAccountDataService({
    data: createAccountDataRepository(connection.db),
    users,
    sessions,
    shortUrl: (code) => `${site.origins.shortLink}/${code}`,
    cache: linkCache,
    onCacheError: (error) => {
      logger.warn(
        { err: error },
        'Link cache could not be updated after an account deletion; redirects may be stale for a few minutes',
      );
    },
  });
  const apiKeys = createApiKeyService({
    keys: createApiKeyRepository(connection.db),
    mail: mail.queue,
    prefix: site.brand.apiKeyPrefix,
  });
  return {
    services: {
      accounts,
      apiKeys,
      accountData: {
        ...accountData,
        async delete(user, input) {
          await accountData.delete(user, input);
          // The deletion queued its notice in the same transaction; send it right away.
          mail.worker.nudge();
        },
      },
      sessions,
      emailVerification,
      passwordReset,
      emailChange,
      links,
      statistics,
      moderation,
      reports,
      domains,
    },
    mailWorker: mail.worker,
    close: () => connection.close(),
  };
}
