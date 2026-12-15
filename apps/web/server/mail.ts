import {
  createAbuseReportMail,
  createEmailChangeMails,
  createEmailVerificationMail,
  createLinkModerationMails,
  createMailOutbox,
  createPasswordResetMail,
  startMailWorker,
} from '@kandlink/core';
import { connectionErrorHint, createMailOutboxRepository } from '@kandlink/db';
import { createMailerFromEnv, createMailRenderer } from '@kandlink/mail';
import { defineRateLimitRule } from '@kandlink/rate-limit';
import { absoluteUrl } from '@kandlink/site-config';

import type {
  AbuseReportRepository,
  LinkRepository,
  MailEvent,
  MailKind,
  MailQueue,
  MailWorker,
  PendingEmailChangeRepository,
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
  /** Each one needs the password and the per-account limit of the form; a backstop too. */
  email_change_old: defineRateLimitRule({
    name: 'mail-email-change-old',
    limit: 3,
    windowSeconds: 60 * 60,
    whenUnavailable: 'deny',
  }),
  email_change_new: defineRateLimitRule({
    name: 'mail-email-change-new',
    limit: 3,
    windowSeconds: 60 * 60,
    whenUnavailable: 'deny',
  }),
  /** Goes to a stranger's address, so as rarely as the notice for a taken sign-up address. */
  email_change_taken: defineRateLimitRule({
    name: 'mail-email-change-taken',
    limit: 1,
    windowSeconds: 6 * 60 * 60,
    whenUnavailable: 'deny',
  }),
  email_changed: defineRateLimitRule({
    name: 'mail-email-changed',
    limit: 3,
    windowSeconds: 60 * 60,
    whenUnavailable: 'deny',
  }),
  /** Each one needs a signed-in session and the per-account limit of the form; a backstop. */
  api_key_created: defineRateLimitRule({
    name: 'mail-api-key-created',
    limit: 5,
    windowSeconds: 60 * 60,
    whenUnavailable: 'deny',
  }),
  /** One per deleted account; an address can only lose a few accounts in an hour. */
  account_deleted: defineRateLimitRule({
    name: 'mail-account-deleted',
    limit: 3,
    windowSeconds: 60 * 60,
    whenUnavailable: 'deny',
  }),
  /**
   * Only admins trigger these, one per block or unblock. Generous, so an admin who blocks
   * many links of one spammer still has every block told; mails over it are dropped.
   */
  link_blocked: defineRateLimitRule({
    name: 'mail-link-blocked',
    limit: 20,
    windowSeconds: 60 * 60,
    whenUnavailable: 'deny',
  }),
  link_unblocked: defineRateLimitRule({
    name: 'mail-link-unblocked',
    limit: 20,
    windowSeconds: 60 * 60,
    whenUnavailable: 'deny',
  }),
  /**
   * One per stored report, to the operators. The form's limits bound it; this keeps a wave
   * of reports from flooding their inbox. The reports stay in the admin area either way.
   */
  abuse_report: defineRateLimitRule({
    name: 'mail-abuse-report',
    limit: 20,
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
  readonly emailChanges: Pick<PendingEmailChangeRepository, 'find'>;
  /** Read by the mails about blocked links when they are sent. */
  readonly links: Pick<LinkRepository, 'findOwned'>;
  /** Read by the mail about a new report when it is sent. */
  readonly reports: Pick<AbuseReportRepository, 'find'>;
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
  emailChanges,
  links,
  reports,
  rateLimiter,
  logger,
}: AppMailOptions): AppMail {
  const signInUrl = absoluteUrl(site.origins.app, '/login');
  const emailChange = createEmailChangeMails({
    changes: emailChanges,
    tokens,
    confirmUrl: (token) => absoluteUrl(site.origins.app, `/confirm-email-change?token=${token}`),
    signInUrl,
  });
  const outbox = createMailOutbox({
    outbox: createMailOutboxRepository(db),
    users,
    mailer: createMailerFromEnv(env, site),
    render: createMailRenderer({ name: site.brand.name, parentName: site.brand.parentName }),
    prepare: {
      account_exists: (user) => ({
        kind: 'account_exists',
        username: user.username,
        signInUrl,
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
      ...emailChange.prepare,
      api_key_created: (user) => ({
        kind: 'api_key_created',
        username: user.username,
        manageUrl: absoluteUrl(site.origins.app, '/account/api-keys'),
      }),
      account_deleted: () => ({
        kind: 'account_deleted',
        signUpUrl: absoluteUrl(site.origins.app, '/signup'),
      }),
      ...createLinkModerationMails({
        links,
        shortLinkText: (code) => `${site.hosts.shortLink}/${code}`,
        linkUrl: (id) => absoluteUrl(site.origins.app, `/links/${id}`),
      }),
      ...createAbuseReportMail({
        reports,
        shortLinkText: (code) => `${site.hosts.shortLink}/${code}`,
        reportsUrl: absoluteUrl(site.origins.app, '/admin/reports'),
      }),
    },
    recipients: emailChange.recipients,
    operatorAddress: site.mail.abuseReportAddress,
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
