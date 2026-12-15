import { MailDeliveryError } from './ports.ts';

import type { UserRepository } from '../accounts/ports.ts';
import type {
  Mailer,
  MailContent,
  MailKind,
  MailOutboxRepository,
  MailPreparers,
  MailQueue,
  MailRecipients,
  MailRenderer,
  QueuedMail,
  RecipientLimit,
} from './ports.ts';

export interface MailDeliveryPolicy {
  /** Attempts before a mail is given up. */
  readonly maxAttempts: number;
  /** Wait after the first failed attempt; doubles with every further one. */
  readonly firstRetryDelayMs: number;
  readonly maxRetryDelayMs: number;
  /** How long a claimed mail stays hidden from other workers while it is being sent. */
  readonly leaseMs: number;
  /** Mails claimed per round. */
  readonly batchSize: number;
}

/** About 1 + 2 + 4 + … minutes, capped at an hour: roughly 4 hours until giving up. */
export const defaultMailDeliveryPolicy: MailDeliveryPolicy = {
  maxAttempts: 8,
  firstRetryDelayMs: 60_000,
  maxRetryDelayMs: 60 * 60_000,
  leaseMs: 2 * 60_000,
  batchSize: 10,
};

interface MailEventBase {
  readonly id: string;
  readonly kind: MailKind;
  /** `null` for mails about an account that no longer exists. */
  readonly userId: string | null;
}

/** What happened to a queued mail. Contains no address and no content, so it can be logged. */
export type MailEvent =
  | (MailEventBase & { readonly type: 'sent' })
  | (MailEventBase & {
      readonly type: 'skipped';
      readonly reason: 'recipientLimit' | 'accountDeleted' | 'notNeeded';
    })
  | (MailEventBase & {
      readonly type: 'retry';
      readonly attempts: number;
      readonly nextAttemptAt: Date;
      readonly error: unknown;
    })
  | (MailEventBase & {
      readonly type: 'failed';
      readonly attempts: number;
      readonly error: unknown;
    });

export interface MailOutboxOptions {
  readonly outbox: MailOutboxRepository;
  readonly users: Pick<UserRepository, 'findById'>;
  readonly mailer: Mailer;
  readonly render: MailRenderer;
  readonly prepare: MailPreparers;
  /** Account kinds that do not go to the account's current address. */
  readonly recipients?: MailRecipients;
  /**
   * Where mails to the operators go (`ABUSE_REPORT_EMAIL`). Without it they are dropped
   * as not needed.
   */
  readonly operatorAddress?: string | null;
  readonly recipientLimit: RecipientLimit;
  readonly onEvent: (event: MailEvent) => void;
  readonly policy?: MailDeliveryPolicy;
  readonly now?: () => Date;
}

export interface MailOutbox extends MailQueue {
  /** Delivers the mails that are due. Returns how many were claimed. */
  deliverDue(): Promise<number>;
  readonly batchSize: number;
}

/**
 * The transactional outbox for account mails. Requests only store a row; delivery happens
 * later in the background (see `startMailWorker`). Responses therefore never depend on the
 * provider's speed or availability, and failed deliveries are retried with backoff.
 */
export function createMailOutbox({
  outbox,
  users,
  mailer,
  render,
  prepare,
  recipients = {},
  operatorAddress = null,
  recipientLimit,
  onEvent,
  policy = defaultMailDeliveryPolicy,
  now = () => new Date(),
}: MailOutboxOptions): MailOutbox {
  async function deliver(mail: QueuedMail): Promise<void> {
    const base = { id: mail.id, kind: mail.kind, userId: mail.userId };
    try {
      const target = await resolveTarget(mail);
      if ('skipped' in target) {
        await outbox.remove(mail.id);
        onEvent({ ...base, type: 'skipped', reason: target.skipped });
        return;
      }
      if (!mail.admitted) {
        // Counted once per mail: a retry after a provider error must not use up the limit.
        const limit = await recipientLimit(mail.kind, target.to);
        if (limit === 'limited') {
          await outbox.remove(mail.id);
          onEvent({ ...base, type: 'skipped', reason: 'recipientLimit' });
          return;
        }
        if (limit === 'unavailable') {
          throw new MailDeliveryError('recipient_limit_unavailable', true);
        }
        await outbox.admit(mail.id);
      }
      const content = await target.prepare();
      if (content === null) {
        await outbox.remove(mail.id);
        onEvent({ ...base, type: 'skipped', reason: 'notNeeded' });
        return;
      }
      await mailer.send({
        to: target.to,
        idempotencyKey: mail.id,
        ...render(content, mail.locale),
      });
      await outbox.remove(mail.id);
      onEvent({ ...base, type: 'sent' });
    } catch (error) {
      await handleFailure(mail, error);
    }
  }

  /** Where the mail goes and how its content is made, or why it is not sent at all. */
  async function resolveTarget(
    mail: QueuedMail,
  ): Promise<
    | { readonly to: string; readonly prepare: () => Promise<MailContent | null> }
    | { readonly skipped: 'accountDeleted' | 'notNeeded' }
  > {
    if (mail.kind === 'abuse_report') {
      if (operatorAddress === null) {
        return { skipped: 'notNeeded' };
      }
      const prepareForOperators = prepare[mail.kind];
      return { to: operatorAddress, prepare: async () => prepareForOperators(mail) };
    }
    if (mail.userId === null) {
      const prepareAccountless = prepare[mail.kind];
      return { to: mail.recipient, prepare: () => Promise.resolve(prepareAccountless()) };
    }
    const user = await users.findById(mail.userId);
    if (user === null) {
      return { skipped: 'accountDeleted' };
    }
    const resolve = recipients[mail.kind];
    const to = resolve === undefined ? user.email : await resolve(user, mail);
    if (to === null) {
      return { skipped: 'notNeeded' };
    }
    const prepareForAccount = prepare[mail.kind];
    return { to, prepare: async () => prepareForAccount(user, mail.id, mail) };
  }

  async function handleFailure(mail: QueuedMail, error: unknown): Promise<void> {
    const base = { id: mail.id, kind: mail.kind, userId: mail.userId, attempts: mail.attempts };
    const retryable = !(error instanceof MailDeliveryError) || error.retryable;
    if (retryable && mail.attempts < policy.maxAttempts) {
      const nextAttemptAt = new Date(now().getTime() + retryDelayMs(mail.attempts, policy));
      await outbox.reschedule(mail.id, nextAttemptAt);
      onEvent({ ...base, type: 'retry', nextAttemptAt, error });
      return;
    }
    await outbox.remove(mail.id);
    onEvent({ ...base, type: 'failed', error });
  }

  return {
    batchSize: policy.batchSize,

    async enqueue(request) {
      await outbox.add(request, now());
    },

    async deliverDue() {
      const current = now();
      const mails = await outbox.claimDue({
        now: current,
        leaseUntil: new Date(current.getTime() + policy.leaseMs),
        limit: policy.batchSize,
      });
      for (const mail of mails) {
        await deliver(mail);
      }
      return mails.length;
    },
  };
}

/** Exponential backoff after `attempts` failed attempts. */
export function retryDelayMs(attempts: number, policy: MailDeliveryPolicy): number {
  return Math.min(policy.firstRetryDelayMs * 2 ** (attempts - 1), policy.maxRetryDelayMs);
}
