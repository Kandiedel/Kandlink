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
