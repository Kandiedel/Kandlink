import { ValidationError } from '../errors.ts';
import { checkEmail, normalizeEmail } from './credentials.ts';
import { defaultArgon2Parameters, verifyPassword } from './password.ts';
import { createSecretToken, digestSecretToken, isSecretToken } from './secret-tokens.ts';

import type {
  EmailChangedMail,
  EmailChangeNewMail,
  EmailChangeOldMail,
  EmailChangeTakenMail,
  MailQueue,
  QueuedAccountMail,
} from '../mail/ports.ts';
import type { EmailError } from './credentials.ts';
import type { Argon2Parameters } from './password.ts';
import type {
  AccountUser,
  EmailChangeStage,
  PendingEmailChangeRepository,
  UserRepository,
  UserTokenRepository,
} from './ports.ts';
import type { Locale } from '@kandlink/i18n';

/**
 * Changing the email address of an account, confirmed by both addresses in turn: first the
 * current one agrees (so a session left open is not enough to take the account over), then
 * the new one proves that it receives mail. Only then does the address change. An account
 * whose address was never confirmed skips the first step, because that address proves
 * nothing and may be mistyped.
 *
 * Whether another account already uses the new address is never shown to the requester:
 * the new address then gets a notice instead of a link, and the change cannot complete.
 * Like the other mail links, tokens exist only in the mails; storage keeps their digests.
 */

export interface EmailChangePolicy {
  /** How long each confirmation link works, and how long each stage waits for it. */
  readonly tokenLifetimeMs: number;
}

export const defaultEmailChangePolicy: EmailChangePolicy = {
  tokenLifetimeMs: 24 * 60 * 60_000,
};

export interface RequestEmailChangeInput {
  readonly newEmail: string;
  readonly currentPassword: string;
  /** Language of the confirmation mails. */
  readonly locale: Locale;
}

export type NewEmailError = EmailError | 'email.unchanged';

/** The current password is checked first; the address only once the password is right. */
export type RequestEmailChangeFieldErrors = Partial<{
  currentPassword: readonly 'password.incorrect'[];
  newEmail: readonly NewEmailError[];
}>;

export interface PendingEmailChangeView {
  readonly newEmail: string;
  readonly stage: EmailChangeStage;
  readonly expiresAt: Date;
}

export type ConfirmEmailChangeResult =
  /** The current address agreed; the link to the new one is on its way. */
  | { readonly outcome: 'confirmedOld'; readonly userId: string }
  /** The new address is the account's address now. */
  | { readonly outcome: 'changed'; readonly userId: string }
  /** Unknown, used, replaced, expired or cancelled link, or the address got taken. */
  | { readonly outcome: 'failed' };

export interface EmailChangeService {
  /**
   * Starts a change, replacing a pending one, and queues the first mail. Throws
   * `ValidationError` with `RequestEmailChangeFieldErrors`.
   */
  request(user: AccountUser, input: RequestEmailChangeInput): Promise<void>;
  pending(user: AccountUser): Promise<PendingEmailChangeView | null>;
  cancel(user: AccountUser): Promise<void>;
  /** Uses a link from either mail. `locale` is the language of the next mail. */
  confirm(token: string, locale: Locale): Promise<ConfirmEmailChangeResult>;
  /** Which confirmation the link gives right now; read-only, like `isOpen` of the others. */
  openStage(token: string): Promise<EmailChangeStage | null>;
}

export interface EmailChangeServiceOptions {
  readonly users: Pick<UserRepository, 'findStoredById' | 'findByEmail'>;
  readonly changes: PendingEmailChangeRepository;
  readonly mail: MailQueue;
  readonly policy?: EmailChangePolicy;
  readonly argon2Parameters?: Argon2Parameters;
  readonly now?: () => Date;
}

export function createEmailChangeService({
  users,
  changes,
  mail,
  policy = defaultEmailChangePolicy,
  argon2Parameters = defaultArgon2Parameters,
  now = () => new Date(),
}: EmailChangeServiceOptions): EmailChangeService {
  const stageExpiry = (from: Date) => new Date(from.getTime() + policy.tokenLifetimeMs);

  /** The mail to the new address: the link, or the notice when it belongs to someone else. */
  async function queueNewAddressMail(userId: string, newEmail: string, locale: Locale) {
    const owner = await users.findByEmail(newEmail);
    const kind = owner !== null && owner.id !== userId ? 'email_change_taken' : 'email_change_new';
    await mail.enqueue({ kind, userId, locale });
  }

  return {
    async request(account, { newEmail: rawEmail, currentPassword, locale }) {
      const user = await users.findStoredById(account.id);
      const current =
        user === null
          ? { valid: false }
          : await verifyPassword(user.passwordHash, currentPassword, argon2Parameters);
      if (user === null || !current.valid) {
        throw new ValidationError({ currentPassword: ['password.incorrect'] });
      }
      const newEmail = normalizeEmail(rawEmail);
      const emailError = checkEmail(newEmail);
      if (emailError !== undefined) {
        throw new ValidationError({ newEmail: [emailError] });
      }
      if (newEmail.toLowerCase() === user.email.toLowerCase()) {
        throw new ValidationError({ newEmail: ['email.unchanged'] });
      }
      const stage: EmailChangeStage = user.emailVerifiedAt === null ? 'confirm_new' : 'confirm_old';
      await changes.start({ userId: user.id, newEmail, stage, expiresAt: stageExpiry(now()) });
      if (stage === 'confirm_old') {
        await mail.enqueue({ kind: 'email_change_old', userId: user.id, locale });
      } else {
        await queueNewAddressMail(user.id, newEmail, locale);
      }
    },

    async pending(user) {
      const change = await changes.find(user.id, now());
      return change === null
        ? null
        : { newEmail: change.newEmail, stage: change.stage, expiresAt: change.expiresAt };
    },

    async cancel(user) {
      await changes.cancel(user.id);
    },

    async confirm(token, locale) {
      if (!isSecretToken(token)) {
        return { outcome: 'failed' };
      }
      const digest = digestSecretToken(token);
      const current = now();
      const agreed = await changes.confirmOld(digest, current, stageExpiry(current));
      if (agreed !== null) {
        await queueNewAddressMail(agreed.userId, agreed.newEmail, locale);
        return { outcome: 'confirmedOld', userId: agreed.userId };
      }
      const completed = await changes.complete(digest, current);
      if (completed?.outcome !== 'changed') {
        return { outcome: 'failed' };
      }
      await mail.enqueue({
        kind: 'email_changed',
        userId: completed.userId,
        locale,
        recipient: completed.previousEmail,
      });
      return { outcome: 'changed', userId: completed.userId };
    },

    async openStage(token) {
      return isSecretToken(token) ? changes.openStage(digestSecretToken(token), now()) : null;
    },
  };
}

export interface EmailChangeMailsOptions {
  readonly changes: Pick<PendingEmailChangeRepository, 'find'>;
  readonly tokens: Pick<UserTokenRepository, 'issue'>;
  /** The absolute address of the confirmation page for a token. */
  readonly confirmUrl: (token: string) => string;
  /** The absolute address of the sign-in page. */
  readonly signInUrl: string;
  readonly policy?: EmailChangePolicy;
  readonly now?: () => Date;
}

/**
 * The outbox preparers and recipients of the email change mails. The link mails are only
 * sent while their stage is pending, so a cancelled or replaced change sends nothing more;
 * the mails to the new address find it in the pending change, not in the outbox.
 */
export function createEmailChangeMails({
  changes,
  tokens,
  confirmUrl,
  signInUrl,
  policy = defaultEmailChangePolicy,
  now = () => new Date(),
}: EmailChangeMailsOptions) {
  const validForHours = Math.round(policy.tokenLifetimeMs / 3_600_000);

  async function pendingAt(userId: string, stage: EmailChangeStage) {
    const change = await changes.find(userId, now());
    return change?.stage === stage ? change : null;
  }

  async function issueLink(user: AccountUser, mailId: string, stage: EmailChangeStage) {
    const change = await pendingAt(user.id, stage);
    if (change === null) {
      return null;
    }
    const { token, digest } = createSecretToken();
    const createdAt = now();
    await tokens.issue({
      userId: user.id,
      purpose: stage === 'confirm_old' ? 'email_change_old' : 'email_change_new',
      tokenHash: digest,
      mailId,
      newEmail: change.newEmail,
      createdAt,
      expiresAt: new Date(createdAt.getTime() + policy.tokenLifetimeMs),
    });
    return { newEmail: change.newEmail, confirmUrl: confirmUrl(token) };
  }

  const toNewAddress = async (user: AccountUser) =>
    (await pendingAt(user.id, 'confirm_new'))?.newEmail ?? null;

  return {
    prepare: {
      email_change_old: async (user: AccountUser, mailId: string) => {
        const link = await issueLink(user, mailId, 'confirm_old');
        return link === null
          ? null
          : ({
              kind: 'email_change_old',
              username: user.username,
              newEmail: link.newEmail,
              confirmUrl: link.confirmUrl,
              validForHours,
            } satisfies EmailChangeOldMail);
      },
      email_change_new: async (user: AccountUser, mailId: string) => {
        const link = await issueLink(user, mailId, 'confirm_new');
        return link === null
          ? null
          : ({
              kind: 'email_change_new',
              username: user.username,
              confirmUrl: link.confirmUrl,
              validForHours,
            } satisfies EmailChangeNewMail);
      },
      email_change_taken: (): EmailChangeTakenMail => ({ kind: 'email_change_taken', signInUrl }),
      email_changed: (user: AccountUser): EmailChangedMail => ({
        kind: 'email_changed',
        username: user.username,
        newEmail: user.email,
        signInUrl,
      }),
    },
    recipients: {
      email_change_new: toNewAddress,
      email_change_taken: toNewAddress,
      email_changed: (_user: AccountUser, mail: QueuedAccountMail) => mail.recipient ?? null,
    },
  };
}
