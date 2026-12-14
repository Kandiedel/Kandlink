/**
 * In-memory storage for tests of code that uses the account services (unit tests here and
 * in the apps). Never import this from application code.
 */
import { randomUUID } from 'node:crypto';

import type { Argon2Parameters } from './password.ts';
import type {
  AccountUser,
  SessionRecord,
  SessionRepository,
  StoredUser,
  UserRepository,
  UserTokenPurpose,
  UserTokenRecord,
  UserTokenRepository,
} from './ports.ts';

/** Small parameters keep tests fast; production always uses the defaults. */
export const fastArgon2: Argon2Parameters = { memory: 1024, passes: 1, parallelism: 1 };

/** User storage in memory, with the same case rules and unique constraints as PostgreSQL. */
export class InMemoryUsers implements UserRepository {
  readonly rows: StoredUser[] = [];

  findById(id: string) {
    return Promise.resolve(this.byId(id) ?? null);
  }

  findByEmail(email: string) {
    const lower = email.toLowerCase();
    return Promise.resolve(this.rows.find((row) => row.email.toLowerCase() === lower) ?? null);
  }

  findByUsername(username: string) {
    return Promise.resolve(this.rows.find((row) => row.username === username) ?? null);
  }

  async create(user: { email: string; username: string; passwordHash: string }) {
    if ((await this.findByEmail(user.email)) !== null) {
      return { created: false, conflict: 'email' } as const;
    }
    if ((await this.findByUsername(user.username)) !== null) {
      return { created: false, conflict: 'username' } as const;
    }
    const row: StoredUser = {
      id: randomUUID(),
      role: 'user',
      emailVerifiedAt: null,
      ...user,
    };
    this.rows.push(row);
    const { passwordHash: _hidden, ...publicUser } = row;
    return { created: true, user: publicUser } as const;
  }

  /** The user without the password hash, as sessions resolve it. */
  byId(id: string): AccountUser | undefined {
    const row = this.rows.find((candidate) => candidate.id === id);
    if (row === undefined) {
      return undefined;
    }
    const { passwordHash: _hidden, ...user } = row;
    return user;
  }

  /** Sets the confirmation time unless the address is already confirmed. */
  confirmEmail(userId: string, at: Date): void {
    const index = this.rows.findIndex((row) => row.id === userId);
    const row = this.rows[index];
    if (row !== undefined) {
      this.rows[index] = { ...row, emailVerifiedAt: row.emailVerifiedAt ?? at };
    }
  }

  findStoredById(id: string) {
    return Promise.resolve(this.rows.find((row) => row.id === id) ?? null);
  }

  /** Ends the sessions of the storage that `attachSessions` connected. */
  async replacePassword(userId: string, passwordHash: string) {
    await this.updatePasswordHash(userId, passwordHash);
    await this.sessions?.deleteAllForUser(userId);
  }

  private sessions: InMemorySessions | undefined;

  /** Connects the session storage that a password change clears. */
  attachSessions(sessions: InMemorySessions): void {
    this.sessions = sessions;
  }

  updatePasswordHash(userId: string, passwordHash: string) {
    const index = this.rows.findIndex((row) => row.id === userId);
    const row = this.rows[index];
    if (row !== undefined) {
      this.rows[index] = { ...row, passwordHash };
    }
    return Promise.resolve();
  }
}

/** Session storage in memory; resolves users through the given user storage. */
export class InMemorySessions implements SessionRepository {
  readonly rows = new Map<string, SessionRecord>();

  private readonly users: InMemoryUsers;

  constructor(users: InMemoryUsers) {
    this.users = users;
    users.attachSessions(this);
  }

  create(session: SessionRecord) {
    this.rows.set(session.id.toString('hex'), session);
    return Promise.resolve();
  }

  findWithUser(id: Buffer) {
    const session = this.rows.get(id.toString('hex'));
    const user = session === undefined ? undefined : this.users.byId(session.userId);
    return Promise.resolve(session === undefined || user === undefined ? null : { session, user });
  }

  listForUser(userId: string, now: Date) {
    return Promise.resolve(
      [...this.rows.values()].filter(
        (session) => session.userId === userId && session.expiresAt > now,
      ),
    );
  }

  touch(id: Buffer, lastSeenAt: Date) {
    const key = id.toString('hex');
    const session = this.rows.get(key);
    if (session !== undefined) {
      this.rows.set(key, { ...session, lastSeenAt });
    }
    return Promise.resolve();
  }

  delete(id: Buffer) {
    this.rows.delete(id.toString('hex'));
    return Promise.resolve();
  }

  deleteAllForUser(userId: string, except?: Buffer) {
    const keep = except?.toString('hex');
    for (const [key, session] of this.rows) {
      if (session.userId === userId && key !== keep) {
        this.rows.delete(key);
      }
    }
    return Promise.resolve();
  }
}

interface StoredToken extends UserTokenRecord {
  readonly usedAt: Date | null;
}

/** Email tokens in memory, with the same rules as the PostgreSQL version. */
export class InMemoryUserTokens implements UserTokenRepository {
  rows: StoredToken[] = [];

  private readonly users: InMemoryUsers;
  private readonly sessions: InMemorySessions;

  /** A password reset changes the user and ends the sessions in the given storage. */
  constructor(users: InMemoryUsers, sessions: InMemorySessions) {
    this.users = users;
    this.sessions = sessions;
  }

  issue(token: UserTokenRecord) {
    this.rows = this.rows.filter(
      (row) =>
        !(
          row.userId === token.userId &&
          row.purpose === token.purpose &&
          row.usedAt === null &&
          row.mailId !== token.mailId
        ),
    );
    this.rows.push({ ...token, usedAt: null });
    return Promise.resolve();
  }

  isTokenOpen(tokenHash: Buffer, purpose: UserTokenPurpose, now: Date) {
    return Promise.resolve(this.openToken(tokenHash, purpose, now) !== undefined);
  }

  verifyEmail(tokenHash: Buffer, now: Date) {
    const token = this.openToken(tokenHash, 'email_verification', now);
    if (token === undefined) {
      return Promise.resolve(null);
    }
    this.useToken(token, ['email_verification'], now);
    this.users.confirmEmail(token.userId, now);
    return Promise.resolve(token.userId);
  }

  async resetPassword(tokenHash: Buffer, passwordHash: string, now: Date) {
    const token = this.openToken(tokenHash, 'password_reset', now);
    if (token === undefined) {
      return null;
    }
    this.useToken(token, ['password_reset', 'email_verification'], now);
    await this.users.updatePasswordHash(token.userId, passwordHash);
    this.users.confirmEmail(token.userId, now);
    await this.sessions.deleteAllForUser(token.userId);
    return token.userId;
  }

  /** Marks `token` as used and removes the user's other tokens of the given purposes. */
  private useToken(token: StoredToken, removed: readonly UserTokenPurpose[], now: Date) {
    this.rows = this.rows
      .filter(
        (row) => row === token || row.userId !== token.userId || !removed.includes(row.purpose),
      )
      .map((row) => (row === token ? { ...row, usedAt: now } : row));
  }

  private openToken(tokenHash: Buffer, purpose: UserTokenPurpose, now: Date) {
    return this.rows.find(
      (row) =>
        row.tokenHash.equals(tokenHash) &&
        row.purpose === purpose &&
        row.usedAt === null &&
        row.expiresAt > now,
    );
  }
}
