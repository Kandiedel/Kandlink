/**
 * What the account services need from storage. `@kandlink/db` implements these with
 * PostgreSQL; unit tests use in-memory versions.
 */

import type { StatisticsDimension } from '../clicks/statistics.ts';
import type { Link } from '../links/ports.ts';
import type { ApiKey } from './api-keys.ts';
import type { Locale } from '@kandlink/i18n';

export type UserRole = 'user' | 'admin';

/** A user as the rest of the application sees it: never with the password hash. */
export interface AccountUser {
  readonly id: string;
  readonly email: string;
  readonly username: string;
  readonly role: UserRole;
  readonly emailVerifiedAt: Date | null;
}

export interface StoredUser extends AccountUser {
  /** Argon2id PHC string. */
  readonly passwordHash: string;
}

export interface NewUser {
  readonly email: string;
  readonly username: string;
  readonly passwordHash: string;
}

export type CreateUserResult =
  | { readonly created: true; readonly user: AccountUser }
  | { readonly created: false; readonly conflict: 'email' | 'username' };

export interface UserRepository {
  findById(id: string): Promise<AccountUser | null>;
  /** With the password hash, for checking the current password before a change. */
  findStoredById(id: string): Promise<StoredUser | null>;
  /** Case-insensitive. */
  findByEmail(email: string): Promise<StoredUser | null>;
  /** Expects a normalized (lower-case) username. */
  findByUsername(username: string): Promise<StoredUser | null>;
  /** Reports unique violations as a conflict instead of throwing. */
  create(user: NewUser): Promise<CreateUserResult>;
  /** Only the hash, as after a rehash on sign-in; sessions stay. */
  updatePasswordHash(userId: string, passwordHash: string): Promise<void>;
  /**
   * In one transaction: sets the new password hash and ends every session of the user, so a
   * changed password locks out whoever else knew the old one.
   */
  replacePassword(userId: string, passwordHash: string): Promise<void>;
  /**
   * Sets a new (normalized) username. Returns `false` when another account has it; the
   * unique index decides, so two accounts racing for the same name cannot both get it.
   */
  changeUsername(userId: string, username: string): Promise<boolean>;
}

export type UserTokenPurpose =
  | 'email_verification'
  | 'password_reset'
  /** Sent to the current address: agrees to the pending email change. */
  | 'email_change_old'
  /** Sent to the new address: proves it and completes the change. */
  | 'email_change_new';

/** A token sent by mail. Only its digest is stored; the token itself is only in the mail. */
export interface UserTokenRecord {
  readonly userId: string;
  readonly purpose: UserTokenPurpose;
  /** SHA-256 digest of the token. */
  readonly tokenHash: Buffer;
  /** The outbox mail that carries the token (see `UserTokenRepository.issue`). */
  readonly mailId: string;
  /**
   * The new address of the email change the token belongs to; set exactly for the
   * `email_change_*` purposes. A token only counts for a pending change to this address.
   */
  readonly newEmail?: string;
  readonly createdAt: Date;
  readonly expiresAt: Date;
}

export interface UserTokenRepository {
  /**
   * Stores a new token and removes the user's open tokens of the same purpose, so only the
   * newest mail works. Tokens issued for the same mail are kept: a delivery attempt may have
   * reached the inbox even though the provider's answer got lost, and its link must work.
   */
  issue(token: UserTokenRecord): Promise<void>;
  /**
   * In one transaction: marks the token as used if it is an unused, unexpired
   * `email_verification` token, removes the user's other verification tokens and confirms
   * the address. Returns the user's ID, or `null` when the token does not qualify.
   */
  verifyEmail(tokenHash: Buffer, now: Date): Promise<string | null>;
  /**
   * Whether the token is an unused, unexpired token of `purpose`, so `verifyEmail` or
   * `resetPassword` would accept it right now. Changes nothing: for showing an expired or
   * replaced link as such before the visitor submits the form.
   */
  isTokenOpen(tokenHash: Buffer, purpose: UserTokenPurpose, now: Date): Promise<boolean>;
  /**
   * In one transaction: marks the token as used if it is an unused, unexpired
   * `password_reset` token, sets the new password hash, confirms the address (the link
   * reached its inbox), removes the user's other reset and verification tokens and ends all
   * of the user's sessions. Returns the user's ID, or `null` when the token does not
   * qualify; then nothing changes.
   */
  resetPassword(tokenHash: Buffer, passwordHash: string, now: Date): Promise<string | null>;
}

/**
 * The two confirmations of an email change, in order. An account whose address was never
 * confirmed starts at `confirm_new`: its current address proves nothing.
 */
export type EmailChangeStage = 'confirm_old' | 'confirm_new';

/** At most one per account; a new request replaces it. */
export interface PendingEmailChange {
  readonly userId: string;
  readonly newEmail: string;
  readonly stage: EmailChangeStage;
  /** The change is dropped when the current stage is not confirmed by then. */
  readonly expiresAt: Date;
}

export type CompleteEmailChangeResult =
  | {
      readonly outcome: 'changed';
      readonly userId: string;
      readonly previousEmail: string;
      readonly newEmail: string;
    }
  /** Another account got the address in the meantime; the change is dropped. */
  | { readonly outcome: 'taken'; readonly userId: string };

export interface PendingEmailChangeRepository {
  /**
   * Replaces the user's pending change, if any, and removes the tokens of the replaced one,
   * in one transaction.
   */
  start(change: PendingEmailChange): Promise<void>;
  /** The user's pending change, unless it expired at `now`. */
  find(userId: string, now: Date): Promise<PendingEmailChange | null>;
  /** Drops the pending change and its tokens. */
  cancel(userId: string): Promise<void>;
  /**
   * Which confirmation the token would give right now (`confirmOld` or `complete` would
   * accept it), or `null`. Changes nothing: for showing a dead link as such on opening.
   */
  openStage(tokenHash: Buffer, now: Date): Promise<EmailChangeStage | null>;
  /**
   * In one transaction: uses an unused, unexpired `email_change_old` token whose change is
   * still pending at `confirm_old` for the same new address, moves the change to
   * `confirm_new` with the new expiry and removes the other `email_change_old` tokens.
   * Returns the change, or `null` when the token does not qualify; then nothing changes.
   */
  confirmOld(
    tokenHash: Buffer,
    now: Date,
    expiresAt: Date,
  ): Promise<{ readonly userId: string; readonly newEmail: string } | null>;
  /**
   * In one transaction: uses an unused, unexpired `email_change_new` token whose change is
   * pending at `confirm_new` for the same new address, sets the new address as confirmed,
   * drops the change and removes the user's other tokens (confirmation, reset and change
   * links all went to the old address or to this change). `null` when the token does not
   * qualify. When another account has the address by now, nothing changes but the pending
   * change and its tokens are dropped, and the result says `taken`.
   */
  complete(tokenHash: Buffer, now: Date): Promise<CompleteEmailChangeResult | null>;
}

export interface SessionRecord {
  /** SHA-256 digest of the session token. */
  readonly id: Buffer;
  readonly userId: string;
  readonly createdAt: Date;
  readonly lastSeenAt: Date;
  readonly expiresAt: Date;
  readonly userAgentLabel: string | null;
}

export interface SessionRepository {
  create(session: SessionRecord): Promise<void>;
  findWithUser(
    id: Buffer,
  ): Promise<{ readonly session: SessionRecord; readonly user: AccountUser } | null>;
  /** The user's sessions that have not reached their absolute lifetime at `now`. */
  listForUser(userId: string, now: Date): Promise<readonly SessionRecord[]>;
  touch(id: Buffer, lastSeenAt: Date): Promise<void>;
  delete(id: Buffer): Promise<void>;
  /** Ends every session of the user, optionally except one (the current one). */
  deleteAllForUser(userId: string, except?: Buffer): Promise<void>;
}

/** One UTC day of a link: its clicks, unique visitors and clicks per dimension value. */
export interface ExportedLinkDay {
  /** `YYYY-MM-DD` (UTC). */
  readonly day: string;
  readonly clicks: number;
  readonly uniqueVisitors: number;
  readonly breakdowns: readonly {
    readonly dimension: StatisticsDimension;
    /** Empty for "unknown" (no referrer, no GeoIP match, …). */
    readonly value: string;
    readonly clicks: number;
  }[];
}

/** Everything stored about an account that its owner may take along, as read from storage. */
export interface AccountExportSource {
  readonly account: {
    readonly username: string;
    readonly email: string;
    readonly emailVerifiedAt: Date | null;
    readonly createdAt: Date;
  };
  readonly pendingEmailChange: {
    readonly newEmail: string;
    readonly stage: EmailChangeStage;
    readonly expiresAt: Date;
  } | null;
  /** Oldest first, each with its days of clicks, oldest first. */
  readonly links: readonly (Omit<Link, 'targetBlocked'> & {
    readonly days: readonly ExportedLinkDay[];
  })[];
  /** Every key, revoked ones included, oldest first; never the digest. */
  readonly apiKeys: readonly ApiKey[];
}

export interface DeletedAccount {
  /** The codes of the account's links, now retired: cached redirects of them must go. */
  readonly codes: readonly string[];
}

/** Reading out and deleting a whole account. */
export interface AccountDataRepository {
  /**
   * The account, its pending email change and its links with their daily statistics, all
   * from one consistent snapshot. Raw clicks are counted per day; neither they nor visitor
   * hashes leave storage. `null` when the account does not exist.
   */
  readExport(userId: string): Promise<AccountExportSource | null>;
  /**
   * In one transaction: retires the codes of all links of the account, deletes the account
   * with everything that belongs to it (links, clicks, statistics, sessions, tokens, keys,
   * queued mails) and queues the `account_deleted` notice to the address it had. Either all
   * of it happens or nothing. `null` when the account does not exist (any more).
   */
  deleteAccount(
    userId: string,
    notice: { readonly locale: Locale },
  ): Promise<DeletedAccount | null>;
}
