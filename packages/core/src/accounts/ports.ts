/**
 * What the account services need from storage. `@kandlink/db` implements these with
 * PostgreSQL; unit tests use in-memory versions.
 */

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
}

export type UserTokenPurpose = 'email_verification' | 'password_reset';

/** A token sent by mail. Only its digest is stored; the token itself is only in the mail. */
export interface UserTokenRecord {
  readonly userId: string;
  readonly purpose: UserTokenPurpose;
  /** SHA-256 digest of the token. */
  readonly tokenHash: Buffer;
  /** The outbox mail that carries the token (see `UserTokenRepository.issue`). */
  readonly mailId: string;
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
