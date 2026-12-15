/**
 * In-memory storage for tests of code that uses the account services (unit tests here and
 * in the apps). Never import this from application code.
 */
import { randomUUID } from 'node:crypto';

import { statisticsDimensions } from '../clicks/statistics.ts';
import { utcDay } from '../clicks/visitors.ts';

import type {
  ActiveApiKey,
  ApiKey,
  ApiKeyAuthRepository,
  ApiKeyRepository,
  CreateApiKeyResult,
  NewApiKey,
} from './api-keys.ts';
import type { Argon2Parameters } from './password.ts';
import type { StatisticsDimension } from '../clicks/statistics.ts';
import type { InMemoryClickStatistics, RecordedClick } from '../clicks/testing.ts';
import type { InMemoryLinks } from '../links/testing.ts';
import type { MailQueue } from '../mail/ports.ts';
import type {
  AccountDataRepository,
  AccountExportSource,
  AccountUser,
  CompleteEmailChangeResult,
  EmailChangeStage,
  ExportedLinkDay,
  PendingEmailChange,
  PendingEmailChangeRepository,
  SessionRecord,
  SessionRepository,
  StoredUser,
  UserRepository,
  UserTokenPurpose,
  UserTokenRecord,
  UserTokenRepository,
} from './ports.ts';
import type { Locale } from '@kandlink/i18n';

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

  async changeUsername(userId: string, username: string) {
    const owner = await this.findByUsername(username);
    if (owner !== null && owner.id !== userId) {
      return false;
    }
    this.update(userId, { username });
    return true;
  }

  /** Changes stored fields of a user, as the repositories of the other services do. */
  update(userId: string, changes: Partial<Omit<StoredUser, 'id'>>): void {
    const index = this.rows.findIndex((row) => row.id === userId);
    const row = this.rows[index];
    if (row !== undefined) {
      this.rows[index] = { ...row, ...changes };
    }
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
  useToken(token: StoredToken, removed: readonly UserTokenPurpose[], now: Date) {
    this.rows = this.rows
      .filter(
        (row) => row === token || row.userId !== token.userId || !removed.includes(row.purpose),
      )
      .map((row) => (row === token ? { ...row, usedAt: now } : row));
  }

  /** Removes the user's tokens of the given purposes, used or not. */
  removeAll(userId: string, purposes: readonly UserTokenPurpose[]): void {
    this.rows = this.rows.filter((row) => row.userId !== userId || !purposes.includes(row.purpose));
  }

  openToken(tokenHash: Buffer, purpose: UserTokenPurpose, now: Date) {
    return this.rows.find(
      (row) =>
        row.tokenHash.equals(tokenHash) &&
        row.purpose === purpose &&
        row.usedAt === null &&
        row.expiresAt > now,
    );
  }
}

const emailChangePurposes: readonly UserTokenPurpose[] = ['email_change_old', 'email_change_new'];

/** Pending email changes in memory, with the same rules as the PostgreSQL version. */
export class InMemoryPendingEmailChanges implements PendingEmailChangeRepository {
  readonly rows = new Map<string, PendingEmailChange>();

  private readonly users: InMemoryUsers;
  private readonly tokens: InMemoryUserTokens;

  constructor(users: InMemoryUsers, tokens: InMemoryUserTokens) {
    this.users = users;
    this.tokens = tokens;
  }

  start(change: PendingEmailChange) {
    this.tokens.removeAll(change.userId, emailChangePurposes);
    this.rows.set(change.userId, change);
    return Promise.resolve();
  }

  find(userId: string, now: Date) {
    const change = this.rows.get(userId);
    return Promise.resolve(change !== undefined && change.expiresAt > now ? change : null);
  }

  cancel(userId: string) {
    this.tokens.removeAll(userId, emailChangePurposes);
    this.rows.delete(userId);
    return Promise.resolve();
  }

  openStage(tokenHash: Buffer, now: Date) {
    for (const stage of ['confirm_old', 'confirm_new'] as const) {
      if (this.match(tokenHash, stage, now) !== undefined) {
        return Promise.resolve<EmailChangeStage | null>(stage);
      }
    }
    return Promise.resolve(null);
  }

  confirmOld(tokenHash: Buffer, now: Date, expiresAt: Date) {
    const found = this.match(tokenHash, 'confirm_old', now);
    if (found === undefined) {
      return Promise.resolve(null);
    }
    this.tokens.useToken(found.token, ['email_change_old'], now);
    this.rows.set(found.change.userId, { ...found.change, stage: 'confirm_new', expiresAt });
    return Promise.resolve({ userId: found.change.userId, newEmail: found.change.newEmail });
  }

  async complete(tokenHash: Buffer, now: Date): Promise<CompleteEmailChangeResult | null> {
    const found = this.match(tokenHash, 'confirm_new', now);
    if (found === undefined) {
      return null;
    }
    const { userId, newEmail } = found.change;
    const owner = await this.users.findByEmail(newEmail);
    const user = this.users.byId(userId);
    if (user === undefined || (owner !== null && owner.id !== userId)) {
      await this.cancel(userId);
      return { outcome: 'taken', userId };
    }
    this.tokens.useToken(
      found.token,
      ['email_verification', 'password_reset', 'email_change_old', 'email_change_new'],
      now,
    );
    this.users.update(userId, { email: newEmail, emailVerifiedAt: now });
    this.rows.delete(userId);
    return { outcome: 'changed', userId, previousEmail: user.email, newEmail };
  }

  /** The open token of `stage` and the change it belongs to, if both still match. */
  private match(tokenHash: Buffer, stage: EmailChangeStage, now: Date) {
    const purpose = stage === 'confirm_old' ? 'email_change_old' : 'email_change_new';
    const token = this.tokens.openToken(tokenHash, purpose, now);
    if (token === undefined) {
      return undefined;
    }
    const change = this.rows.get(token.userId);
    if (
      change?.stage !== stage ||
      change.expiresAt <= now ||
      change.newEmail.toLowerCase() !== token.newEmail?.toLowerCase()
    ) {
      return undefined;
    }
    return { token, change };
  }
}

/** API keys in memory, with the same limit and ownership rules as PostgreSQL. */
export class InMemoryApiKeys implements ApiKeyRepository, ApiKeyAuthRepository {
  rows: (ApiKey & { readonly keyHash: Buffer })[] = [];

  private readonly now: () => Date;
  private readonly users: Pick<UserRepository, 'findById'> | undefined;

  /** `users` resolves the account of a key in `findActiveByDigest`. */
  constructor(now: () => Date = () => new Date(), users?: Pick<UserRepository, 'findById'>) {
    this.now = now;
    this.users = users;
  }

  async findActiveByDigest(digest: Buffer): Promise<ActiveApiKey | null> {
    const row = this.rows.find((key) => key.revokedAt === null && key.keyHash.equals(digest));
    const user = row === undefined ? null : await this.users?.findById(row.userId);
    if (row === undefined || user === null || user === undefined) {
      return null;
    }
    return { id: row.id, scopes: row.scopes, lastUsedAt: row.lastUsedAt, user };
  }

  touch(id: string, now: Date, notBefore: Date): Promise<void> {
    const index = this.rows.findIndex(
      (row) => row.id === id && (row.lastUsedAt === null || row.lastUsedAt < notBefore),
    );
    const row = this.rows[index];
    if (row !== undefined) {
      this.rows[index] = { ...row, lastUsedAt: now };
    }
    return Promise.resolve();
  }

  create(key: NewApiKey, maxActive: number): Promise<CreateApiKeyResult> {
    const active = this.rows.filter((row) => row.userId === key.userId && row.revokedAt === null);
    if (active.length >= maxActive) {
      return Promise.resolve({ created: false, reason: 'limitReached' });
    }
    if (this.rows.some((row) => row.prefix === key.prefix)) {
      return Promise.resolve({ created: false, reason: 'prefixTaken' });
    }
    const row = {
      ...key,
      id: randomUUID(),
      lastUsedAt: null,
      createdAt: this.now(),
      revokedAt: null,
    };
    this.rows.push(row);
    return Promise.resolve({ created: true, key: withoutHash(row) });
  }

  listActive(userId: string): Promise<readonly ApiKey[]> {
    return Promise.resolve(
      this.rows
        .filter((row) => row.userId === userId && row.revokedAt === null)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map(withoutHash),
    );
  }

  revokeOwned(userId: string, id: string, now: Date): Promise<boolean> {
    const index = this.rows.findIndex(
      (row) => row.id === id && row.userId === userId && row.revokedAt === null,
    );
    const row = this.rows[index];
    if (row === undefined) {
      return Promise.resolve(false);
    }
    this.rows[index] = { ...row, revokedAt: now };
    return Promise.resolve(true);
  }
}

function withoutHash({ keyHash: _hidden, ...key }: ApiKey & { readonly keyHash: Buffer }): ApiKey {
  return key;
}

export interface InMemoryAccountDataOptions {
  readonly users: InMemoryUsers;
  readonly sessions: InMemorySessions;
  readonly tokens: InMemoryUserTokens;
  readonly emailChanges: InMemoryPendingEmailChanges;
  readonly links: InMemoryLinks;
  readonly clicks: InMemoryClickStatistics;
  readonly apiKeys?: InMemoryApiKeys;
  readonly mail: MailQueue;
  /** When the accounts were created; storage keeps this, the in-memory users do not. */
  readonly createdAt?: Date;
}

/**
 * Export and deletion over the other in-memory stores. Raw clicks become days and
 * breakdowns like in PostgreSQL; deletion removes the same rows and queues the same notice.
 */
export class InMemoryAccountData implements AccountDataRepository {
  private readonly stores: InMemoryAccountDataOptions;

  constructor(stores: InMemoryAccountDataOptions) {
    this.stores = stores;
  }

  readExport(userId: string): Promise<AccountExportSource | null> {
    const { users, emailChanges, links, clicks, apiKeys, createdAt = new Date(0) } = this.stores;
    const user = users.rows.find((row) => row.id === userId);
    if (user === undefined) {
      return Promise.resolve(null);
    }
    const change = emailChanges.rows.get(userId);
    return Promise.resolve({
      account: {
        username: user.username,
        email: user.email,
        emailVerifiedAt: user.emailVerifiedAt,
        createdAt,
      },
      pendingEmailChange:
        change === undefined
          ? null
          : { newEmail: change.newEmail, stage: change.stage, expiresAt: change.expiresAt },
      links: links.rows
        .filter((link) => link.userId === userId)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map((link) => ({
          ...link,
          days: daysOf(clicks.clicks.filter((click) => click.linkId === link.id)),
        })),
      apiKeys: (apiKeys?.rows ?? [])
        .filter((key) => key.userId === userId)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map(withoutHash),
    });
  }

  async deleteAccount(userId: string, notice: { readonly locale: Locale }) {
    const { users, sessions, tokens, emailChanges, links, clicks, apiKeys, mail } = this.stores;
    const index = users.rows.findIndex((row) => row.id === userId);
    const user = users.rows[index];
    if (user === undefined) {
      return null;
    }
    const owned = links.rows.filter((link) => link.userId === userId);
    const ownedIds = new Set(owned.map((link) => link.id));
    for (const link of owned) {
      links.retiredCodes.add(link.code);
    }
    links.rows = links.rows.filter((link) => !ownedIds.has(link.id));
    clicks.clicks.splice(
      0,
      clicks.clicks.length,
      ...clicks.clicks.filter((click) => !ownedIds.has(click.linkId)),
    );
    await sessions.deleteAllForUser(userId);
    tokens.rows = tokens.rows.filter((row) => row.userId !== userId);
    emailChanges.rows.delete(userId);
    if (apiKeys !== undefined) {
      apiKeys.rows = apiKeys.rows.filter((key) => key.userId !== userId);
    }
    users.rows.splice(index, 1);
    await mail.enqueue({
      kind: 'account_deleted',
      userId: null,
      locale: notice.locale,
      recipient: user.email,
    });
    return { codes: owned.map((link) => link.code) };
  }
}

const breakdownFields = {
  referrer: 'referrer',
  country: 'country',
  device_type: 'deviceType',
  browser: 'browser',
  os: 'os',
} as const satisfies Record<StatisticsDimension, keyof RecordedClick>;

function daysOf(clicks: readonly RecordedClick[]): ExportedLinkDay[] {
  const byDay = new Map<string, RecordedClick[]>();
  for (const click of clicks) {
    const day = utcDay(click.clickedAt);
    byDay.set(day, [...(byDay.get(day) ?? []), click]);
  }
  return [...byDay]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, ofDay]) => {
      const counts = new Map<
        string,
        { dimension: StatisticsDimension; value: string; clicks: number }
      >();
      for (const click of ofDay) {
        for (const dimension of statisticsDimensions) {
          const value =
            click[breakdownFields[dimension]] ?? (dimension === 'device_type' ? 'other' : '');
          const key = `${dimension}\u0000${value}`;
          const entry = counts.get(key) ?? { dimension, value, clicks: 0 };
          counts.set(key, { ...entry, clicks: entry.clicks + 1 });
        }
      }
      return {
        day,
        clicks: ofDay.length,
        uniqueVisitors: new Set(ofDay.map((click) => click.visitor)).size,
        breakdowns: [...counts.values()],
      };
    });
}
