/**
 * Outgoing mail: what the domain hands to the mail system, and what that system needs from
 * storage and from the mail provider. Adapters live in `@kandlink/mail` (rendering, Resend,
 * files) and `@kandlink/db` (the outbox).
 */
import type { AccountUser } from '../accounts/ports.ts';
import type { Locale } from '@kandlink/i18n';

/** Sent to the owner of an address that someone tried to sign up with again. */
export interface AccountExistsMail {
  readonly kind: 'account_exists';
  readonly username: string;
  readonly signInUrl: string;
}

/** Sent after sign-up and on request: the link that confirms the address. */
export interface EmailVerificationMail {
  readonly kind: 'email_verification';
  readonly username: string;
  readonly verifyUrl: string;
  readonly validForHours: number;
}

/** Sent on request from the "forgot password" page: the link to choose a new password. */
export interface PasswordResetMail {
  readonly kind: 'password_reset';
  readonly username: string;
  readonly resetUrl: string;
  readonly validForMinutes: number;
}

/** Sent after a password reset, so the owner notices a reset they did not make. */
export interface PasswordChangedMail {
  readonly kind: 'password_changed';
  readonly username: string;
  /** The "forgot password" page, to take the account back. */
  readonly resetUrl: string;
}

/** Sent to the current address first: confirms that its owner wants to move to `newEmail`. */
export interface EmailChangeOldMail {
  readonly kind: 'email_change_old';
  readonly username: string;
  readonly newEmail: string;
  readonly confirmUrl: string;
  readonly validForHours: number;
}

/** Sent to the new address once the old one agreed (or was never confirmed). */
export interface EmailChangeNewMail {
  readonly kind: 'email_change_new';
  readonly username: string;
  readonly confirmUrl: string;
  readonly validForHours: number;
}

/**
 * Sent to the new address instead of the link when another account already uses it. Names
 * no account: the requester learns nothing, the owner of the address learns that someone
 * tried and that nothing changed.
 */
export interface EmailChangeTakenMail {
  readonly kind: 'email_change_taken';
  readonly signInUrl: string;
}

/** Sent to the previous address after the change, so a change nobody wanted gets noticed. */
export interface EmailChangedMail {
  readonly kind: 'email_changed';
  readonly username: string;
  readonly newEmail: string;
  readonly signInUrl: string;
}

/** Everything a template needs, by kind. Links are absolute URLs. */
export type MailContent =
  | AccountExistsMail
  | EmailVerificationMail
  | PasswordResetMail
  | PasswordChangedMail
  | EmailChangeOldMail
  | EmailChangeNewMail
  | EmailChangeTakenMail
  | EmailChangedMail;

export type MailKind = MailContent['kind'];

export const mailKinds = [
  'account_exists',
  'email_verification',
  'password_reset',
  'password_changed',
  'email_change_old',
  'email_change_new',
  'email_change_taken',
  'email_changed',
] as const satisfies readonly MailKind[];

export interface RenderedMail {
  readonly subject: string;
  readonly html: string;
  readonly text: string;
}

export type MailRenderer = (content: MailContent, locale: Locale) => RenderedMail;

export interface OutgoingMail extends RenderedMail {
  readonly to: string;
  /** Stable per outbox entry, so a provider can drop a duplicate after a lost response. */
  readonly idempotencyKey: string;
}

export interface Mailer {
  /** Resolves once the provider accepted the mail. Throws `MailDeliveryError` otherwise. */
  send(mail: OutgoingMail): Promise<void>;
}

/**
 * The provider did not accept a mail. `retryable` errors (outages, rate limits, a wrong API
 * key that an operator can fix) are tried again later; others (an invalid message) never
 * succeed and are dropped.
 */
export class MailDeliveryError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(code: string, retryable: boolean, options?: ErrorOptions) {
    super(`Mail delivery failed: ${code}`, options);
    this.name = 'MailDeliveryError';
    this.code = code;
    this.retryable = retryable;
  }
}

export interface MailRequest {
  readonly kind: MailKind;
  readonly userId: string;
  /** The language the mail is written in, usually the one the visitor used. */
  readonly locale: Locale;
  /**
   * Only for mails to an address the account no longer has (`email_changed`): the address
   * itself, kept until the mail is delivered or given up. All other mails find their
   * recipient through the account at delivery time.
   */
  readonly recipient?: string;
}

/** Queues a mail; delivery happens in the background (see `createMailOutbox`). */
export interface MailQueue {
  enqueue(request: MailRequest): Promise<void>;
}

/**
 * A queued mail. Holds no token and, except for `recipient` (see `MailRequest`), no
 * address: the recipient is read from the account at delivery time, and links with tokens
 * are created then.
 */
export interface QueuedMail extends MailRequest {
  readonly id: string;
  /** Delivery attempts so far, including the current one. */
  readonly attempts: number;
  /** Whether the per-recipient limit already let this mail through on an earlier attempt. */
  readonly admitted: boolean;
}

export interface MailOutboxRepository {
  add(request: MailRequest, now: Date): Promise<void>;
  /**
   * Takes up to `limit` due mails for delivery: counts the attempt and hides them from other
   * workers until `leaseUntil`, so several app instances never send the same mail.
   */
  claimDue(options: {
    readonly now: Date;
    readonly leaseUntil: Date;
    readonly limit: number;
  }): Promise<QueuedMail[]>;
  remove(id: string): Promise<void>;
  reschedule(id: string, nextAttemptAt: Date): Promise<void>;
  /** Records that the per-recipient limit let the mail through, so retries skip the check. */
  admit(id: string): Promise<void>;
}

/**
 * Turns a queued mail into the content of its template, e.g. by creating a token link.
 * `null` means the mail is no longer needed (e.g. the address was confirmed meanwhile).
 */
export type MailPreparers = {
  readonly [Kind in MailKind]: (
    user: AccountUser,
    mailId: string,
  ) =>
    | Promise<Extract<MailContent, { kind: Kind }> | null>
    | Extract<MailContent, { kind: Kind }>
    | null;
};

/**
 * Where a mail goes when it is not the account's current address: the requested new
 * address of an email change, or the address stored with the mail. `null` means there is
 * nobody to send it to any more (e.g. the change was cancelled); the mail is dropped.
 */
export type MailRecipients = Readonly<
  Partial<
    Record<
      MailKind,
      (user: AccountUser, mail: QueuedMail) => Promise<string | null> | string | null
    >
  >
>;

/**
 * Limits mails per recipient address, independent of who triggered them, so nobody can
 * flood a stranger's inbox. `unavailable` means the limit cannot be checked right now.
 */
export type RecipientLimit = (
  kind: MailKind,
  recipient: string,
) => Promise<'allowed' | 'limited' | 'unavailable'>;
