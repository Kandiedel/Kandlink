import {
  createEmailVerificationMail,
  createMailOutbox,
  createPasswordResetMail,
  startMailWorker,
} from '@kandlink/core';
import { connectionErrorHint, createMailOutboxRepository } from '@kandlink/db';
import { createMailerFromEnv, createMailRenderer } from '@kandlink/mail';
import { defineRateLimitRule } from '@kandlink/rate-limit';
import { absoluteUrl } from '@kandlink/site-config';

import type {
  MailEvent,
  MailKind,
  MailQueue,
  MailWorker,
  UserRepository,
  UserTokenRepository,
} from '@kandlink/core';
import type { Database } from '@kandlink/db';
import type { Logger } from '@kandlink/logger';
import type { RateLimiter, RateLimitRule } from '@kandlink/rate-limit';
import type { EnvSource, SiteConfig } from '@kandlink/site-config';

/**
 * Mails per recipient address, whoever triggers them and from wherever. Counted when a mail
 * is about to be sent; mails over the limit are dropped silently, so the visible answer of
 * a form never changes. Without Valkey the mails wait in the outbox until it is back.
 */
export const recipientLimits = {
  account_exists: defineRateLimitRule({
    name: 'mail-account-exists',
    limit: 1,
    windowSeconds: 6 * 60 * 60,
    whenUnavailable: 'deny',
  }),
  email_verification: defineRateLimitRule({
    name: 'mail-email-verification',
    limit: 3,
    windowSeconds: 60 * 60,
    whenUnavailable: 'deny',
  }),
  password_reset: defineRateLimitRule({
    name: 'mail-password-reset',
    limit: 3,
    windowSeconds: 60 * 60,
    whenUnavailable: 'deny',
  }),
  /** Follows a used reset link, so the reset limit already bounds it; this is a backstop. */
  password_changed: defineRateLimitRule({
    name: 'mail-password-changed',
    limit: 3,
    windowSeconds: 60 * 60,
    whenUnavailable: 'deny',
  }),
} as const satisfies Record<MailKind, RateLimitRule>;

export interface AppMail {
  /** Queues a mail and wakes the worker of this process. */
  readonly queue: MailQueue;
  readonly worker: MailWorker;
}

export interface AppMailOptions {
  readonly env: EnvSource;
  readonly site: SiteConfig;
  readonly db: Database;
  readonly users: Pick<UserRepository, 'findById'>;
  readonly tokens: Pick<UserTokenRepository, 'issue'>;
  readonly rateLimiter: RateLimiter;
  readonly logger: Pick<Logger, 'info' | 'warn' | 'error'>;
}

/**
 * Account mails of the web app: the outbox in PostgreSQL, the provider from `MAIL_PROVIDER`
 * (validated here, at startup) and a background worker in this process.
 */
export function createAppMail({
  env,
  site,
  db,
  users,
  tokens,
  rateLimiter,
  logger,
}: AppMailOptions): AppMail {
  const outbox = createMailOutbox({
    outbox: createMailOutboxRepository(db),
    users,
    mailer: createMailerFromEnv(env, site),
    render: createMailRenderer({ name: site.brand.name, parentName: site.brand.parentName }),
    prepare: {
      account_exists: (user) => ({
        kind: 'account_exists',
        username: user.username,
        signInUrl: absoluteUrl(site.origins.app, '/login'),
      }),
      email_verification: createEmailVerificationMail({
        tokens,
        verifyUrl: (token) => absoluteUrl(site.origins.app, `/verify-email?token=${token}`),
      }),
      password_reset: createPasswordResetMail({
        tokens,
        resetUrl: (token) => absoluteUrl(site.origins.app, `/reset-password?token=${token}`),
      }),
      password_changed: (user) => ({
        kind: 'password_changed',
        username: user.username,
        resetUrl: absoluteUrl(site.origins.app, '/forgot-password'),
      }),
    },
    recipientLimit: async (kind, recipient) => {
      // Case does not make a different inbox. The limiter stores only an HMAC of it.
      const decision = await rateLimiter.check(recipientLimits[kind], recipient.toLowerCase());
      return decision.allowed ? 'allowed' : decision.reason;
    },
    onEvent: (event) => {
      logMailEvent(logger, event);
    },
  });
  const worker = startMailWorker(outbox, {
    onError: (error) => {
      logger.error(
        { err: error, hint: connectionErrorHint(error, 'app') },
        'Mail delivery round failed',
      );
    },
  });
  return {
    worker,
    queue: {
      async enqueue(request) {
        await outbox.enqueue(request);
        worker.nudge();
      },
    },
  };
}

/** Logs what happened to a mail: IDs and kinds only, never the address or the content. */
function logMailEvent(logger: Pick<Logger, 'info' | 'warn' | 'error'>, event: MailEvent): void {
  const fields = { mailId: event.id, kind: event.kind, userId: event.userId };
  switch (event.type) {
    case 'sent':
      logger.info(fields, 'Mail sent');
      break;
    case 'skipped':
      logger.info({ ...fields, reason: event.reason }, 'Mail skipped');
      break;
    case 'retry':
      logger.warn(
        {
          ...fields,
          err: event.error,
          attempts: event.attempts,
          nextAttemptAt: event.nextAttemptAt,
        },
        'Mail delivery failed; retrying later',
      );
      break;
    case 'failed':
      logger.error(
        { ...fields, err: event.error, attempts: event.attempts },
        'Mail delivery failed; giving up',
      );
      break;
  }
}
