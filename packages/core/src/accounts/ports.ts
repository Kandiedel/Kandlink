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
  /** Case-insensitive. */
  findByEmail(email: string): Promise<StoredUser | null>;
  /** Expects a normalized (lower-case) username. */
  findByUsername(username: string): Promise<StoredUser | null>;
  /** Reports unique violations as a conflict instead of throwing. */
  create(user: NewUser): Promise<CreateUserResult>;
  updatePasswordHash(userId: string, passwordHash: string): Promise<void>;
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
  touch(id: Buffer, lastSeenAt: Date): Promise<void>;
  delete(id: Buffer): Promise<void>;
  /** Ends every session of the user, optionally except one (the current one). */
  deleteAllForUser(userId: string, except?: Buffer): Promise<void>;
}
