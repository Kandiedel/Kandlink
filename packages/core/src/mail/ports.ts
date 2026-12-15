/**
 * Outgoing mail: what the domain hands to the mail system, and what that system needs from
 * storage and from the mail provider. Adapters live in `@kandlink/mail` (rendering, Resend,
 * files) and `@kandlink/db` (the outbox).
 */
import type { AccountUser } from '../accounts/ports.ts';
import type { LinkBlockReason } from '../links/ports.ts';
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

/**
 * Sent when a new API key was created, so a key nobody wanted gets noticed. Names no key:
 * the list in the account shows them all.
 */
export interface ApiKeyCreatedMail {
  readonly kind: 'api_key_created';
  readonly username: string;
  /** The API key page of the account, to revoke a key. */
  readonly manageUrl: string;
}

/**
 * Sent to the address of an account right after the account was deleted, so a deletion
 * nobody wanted gets noticed. Sent after the account is gone: it has no account to name.
 */
export interface AccountDeletedMail {
  readonly kind: 'account_deleted';
  /** Creating a new account is all that is left to do; nothing can be restored. */
  readonly signUpUrl: string;
}

/** Sent to the owner when an admin blocked one of their links. */
export interface LinkBlockedMail {
  readonly kind: 'link_blocked';
  readonly username: string;
  /** The short link as people read it, e.g. `short.example/abc1234`. */
  readonly shortLink: string;
  readonly reason: LinkBlockReason;
  /** The link in the dashboard, where it can be deleted. */
  readonly linkUrl: string;
}

/** Sent to the owner when an admin lifted the block of one of their links. */
export interface LinkUnblockedMail {
  readonly kind: 'link_unblocked';
  readonly username: string;
  readonly shortLink: string;
  readonly linkUrl: string;
}

/**
 * Sent to the operators (`ABUSE_REPORT_EMAIL`) when someone reported a link. Names the link
 * and the category only: the description stays in the admin area.
 */
export interface AbuseReportMail {
  readonly kind: 'abuse_report';
  readonly shortLink: string;
  readonly category: LinkBlockReason;
  /** The list of open reports in the admin area. */
  readonly reportsUrl: string;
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
  | EmailChangedMail
  | ApiKeyCreatedMail
  | AccountDeletedMail
  | LinkBlockedMail
  | LinkUnblockedMail
  | AbuseReportMail;

export type MailKind = MailContent['kind'];

/** Kinds sent after the account is gone: they carry their recipient and belong to nobody. */
export type AccountlessMailKind = 'account_deleted';

/** Kinds for the operators of the service: they go to an address from the configuration. */
export type OperatorMailKind = 'abuse_report';

/** Kinds sent while the account exists; deleting the account drops them. */
export type AccountMailKind = Exclude<MailKind, AccountlessMailKind | OperatorMailKind>;

export const mailKinds = [
  'account_exists',
  'email_verification',
  'password_reset',
  'password_changed',
  'email_change_old',
  'email_change_new',
  'email_change_taken',
  'email_changed',
  'api_key_created',
  'account_deleted',
  'link_blocked',
  'link_unblocked',
  'abuse_report',
] as const satisfies readonly MailKind[];

/** Kinds about one link of the account: they carry its ID (`linkId`). */
export const linkMailKinds = [
  'link_blocked',
  'link_unblocked',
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

/** A mail to the current account, or to an address it had (see `recipient`). */
export interface AccountMailRequest {
  readonly kind: AccountMailKind;
  readonly userId: string;
  /** The language the mail is written in, usually the one the visitor used. */
  readonly locale: Locale;
  /**
   * Only for mails to an address the account no longer has (`email_changed`): the address
   * itself, kept until the mail is delivered or given up. All other mails find their
   * recipient through the account at delivery time.
   */
  readonly recipient?: string;
  /** Only for mails about a link (`linkMailKinds`): the link, read at delivery time. */
  readonly linkId?: string;
}

/**
 * A mail about an account that no longer exists (`account_deleted`). It belongs to no
 * account, so it outlives the deletion, and keeps the address it goes to.
 */
export interface AccountlessMailRequest {
  readonly kind: AccountlessMailKind;
  readonly userId: null;
  readonly locale: Locale;
  readonly recipient: string;
}

/**
 * A mail to the operators about something that happened (`abuse_report`). It belongs to no
 * account; the address comes from the configuration when it is sent.
 */
export interface OperatorMailRequest {
  readonly kind: OperatorMailKind;
  readonly userId: null;
  readonly locale: Locale;
  /** The report the mail is about, read at delivery time. */
  readonly abuseReportId: string;
}

export type MailRequest = AccountMailRequest | AccountlessMailRequest | OperatorMailRequest;

/** Queues a mail; delivery happens in the background (see `createMailOutbox`). */
export interface MailQueue {
  enqueue(request: MailRequest): Promise<void>;
}

interface QueuedMailState {
  readonly id: string;
  /** Delivery attempts so far, including the current one. */
  readonly attempts: number;
  /** Whether the per-recipient limit already let this mail through on an earlier attempt. */
  readonly admitted: boolean;
}

/**
 * A queued mail. Holds no token and, except for `recipient` (see `MailRequest`), no
 * address: the recipient is read from the account at delivery time, and links with tokens
 * are created then.
 */
export type QueuedMail = MailRequest & QueuedMailState;
export type QueuedAccountMail = AccountMailRequest & QueuedMailState;
export type QueuedOperatorMail = OperatorMailRequest & QueuedMailState;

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
  readonly [Kind in AccountMailKind]: (
    user: AccountUser,
    mailId: string,
    mail: QueuedAccountMail,
  ) =>
    | Promise<Extract<MailContent, { kind: Kind }> | null>
    | Extract<MailContent, { kind: Kind }>
    | null;
} & {
  /** Mails without an account get only what they carry themselves. */
  readonly [Kind in AccountlessMailKind]: () => Extract<MailContent, { kind: Kind }>;
} & {
  /** Mails to the operators read what they are about; `null` when it is gone. */
  readonly [Kind in OperatorMailKind]: (
    mail: QueuedOperatorMail,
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
      AccountMailKind,
      (user: AccountUser, mail: QueuedAccountMail) => Promise<string | null> | string | null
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
