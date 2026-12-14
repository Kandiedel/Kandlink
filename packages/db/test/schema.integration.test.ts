import { randomBytes, randomUUID } from 'node:crypto';

import { count, eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';

import { createDatabase } from '../src/client.ts';
import {
  apiKeys,
  clicks,
  linkDailyBreakdowns,
  linkDailyStats,
  links,
  sessions,
  users,
  userTokens,
} from '../src/schema/index.ts';
import { SEED_USERS, seedDevelopmentData } from '../src/seed.ts';

const UNIQUE_VIOLATION = '23505';
const CHECK_VIOLATION = '23514';

// All assertions run as the least-privilege app role, like the real apps.
const connection = createDatabase({ url: inject('databaseUrls').appUrl, applicationName: 'test' });
const { db } = connection;

afterAll(() => connection.close());

/** Resolves to the SQLSTATE of the rejected query (Drizzle may wrap the driver error). */
async function sqlState(query: PromiseLike<unknown>): Promise<string | undefined> {
  try {
    await query;
  } catch (error) {
    for (let current: unknown = error; current instanceof Error; current = current.cause) {
      if ('code' in current && typeof current.code === 'string') {
        return current.code;
      }
    }
    throw error;
  }
  return undefined;
}

const digest = () => randomBytes(32);

async function createUser(overrides: Partial<typeof users.$inferInsert> = {}) {
  const suffix = randomUUID().slice(0, 8);
  const [user] = await db
    .insert(users)
    .values({
      email: `user-${suffix}@example.com`,
      username: `user_${suffix}`,
      passwordHash: '!',
      ...overrides,
    })
    .returning();
  if (user === undefined) {
    throw new Error('insert returned no row');
  }
  return user;
}

describe('users', () => {
  it('get time-ordered UUIDv7 ids', async () => {
    const first = await createUser();
    const second = await createUser();

    expect(first.id[14]).toBe('7');
    expect(second.id > first.id).toBe(true);
  });

  it('treat email addresses case-insensitively for uniqueness', async () => {
    const user = await createUser();

    expect(await sqlState(createUser({ email: user.email.toUpperCase() }))).toBe(UNIQUE_VIOLATION);
  });

  it('reject user names outside the allowed pattern', async () => {
    for (const username of ['Upper', 'ab', 'has space', 'x'.repeat(31), 'dot.ted']) {
      expect(await sqlState(createUser({ username }))).toBe(CHECK_VIOLATION);
    }
  });

  it('reject malformed email addresses', async () => {
    expect(await sqlState(createUser({ email: 'not-an-address' }))).toBe(CHECK_VIOLATION);
  });
});

describe('links', () => {
  async function createLink(values: Partial<typeof links.$inferInsert> & { code: string }) {
    const user = await createUser();
    return db
      .insert(links)
      .values({ userId: user.id, targetUrl: 'https://example.com/', ...values })
      .returning();
  }

  it('accept generated codes and lower-case aliases', async () => {
    expect(await sqlState(createLink({ code: 'Ab3dEf7' }))).toBeUndefined();
    expect(await sqlState(createLink({ code: 'my-alias-1', isAlias: true }))).toBeUndefined();
  });

  it('treat generated codes case-sensitively', async () => {
    expect(await sqlState(createLink({ code: 'Zx8cVb2' }))).toBeUndefined();
    expect(await sqlState(createLink({ code: 'zx8cvb2' }))).toBeUndefined();
    expect(await sqlState(createLink({ code: 'Zx8cVb2' }))).toBe(UNIQUE_VIOLATION);
  });

  it.each([
    ['look-alike characters in generated codes', { code: 'Ab0dEf7' }],
    ['generated codes of the wrong length', { code: 'Ab3dEf' }],
    ['upper-case aliases', { code: 'MyBank', isAlias: true }],
    ['aliases ending with a hyphen', { code: 'alias-', isAlias: true }],
    ['non-http target URLs', { code: 'Qw2eRt4', targetUrl: 'javascript:alert(1)' }],
    [
      'overlong target URLs',
      { code: 'Qw2eRt5', targetUrl: `https://example.com/${'a'.repeat(2048)}` },
    ],
  ])('reject %s', async (_label, values) => {
    expect(await sqlState(createLink(values))).toBe(CHECK_VIOLATION);
  });
});

describe('auth tables', () => {
  it('require 32-byte digests for session ids', async () => {
    const user = await createUser();
    const expiresAt = new Date(Date.now() + 60_000);

    expect(
      await sqlState(
        db.insert(sessions).values({ id: randomBytes(16), userId: user.id, expiresAt }),
      ),
    ).toBe(CHECK_VIOLATION);
    expect(
      await sqlState(db.insert(sessions).values({ id: digest(), userId: user.id, expiresAt })),
    ).toBeUndefined();
  });

  it('require a new email address exactly for email change tokens', async () => {
    const user = await createUser();
    const base = { userId: user.id, expiresAt: new Date(Date.now() + 60_000) };

    expect(
      await sqlState(
        db.insert(userTokens).values({ ...base, purpose: 'email_change_old', tokenHash: digest() }),
      ),
    ).toBe(CHECK_VIOLATION);
    expect(
      await sqlState(
        db.insert(userTokens).values({
          ...base,
          purpose: 'password_reset',
          tokenHash: digest(),
          newEmail: 'new@example.com',
        }),
      ),
    ).toBe(CHECK_VIOLATION);
    expect(
      await sqlState(
        db.insert(userTokens).values({
          ...base,
          purpose: 'email_change_old',
          tokenHash: digest(),
          newEmail: 'new@example.com',
        }),
      ),
    ).toBeUndefined();
  });

  it('require at least one API key scope', async () => {
    const user = await createUser();
    const key = { userId: user.id, name: 'CI', keyHash: digest() };

    expect(
      await sqlState(
        db.insert(apiKeys).values({ ...key, prefix: `kl_${randomUUID()}`, scopes: [] }),
      ),
    ).toBe(CHECK_VIOLATION);
    expect(
      await sqlState(
        db.insert(apiKeys).values({ ...key, prefix: `kl_${randomUUID()}`, scopes: ['read'] }),
      ),
    ).toBeUndefined();
  });
});

describe('account deletion', () => {
  it('removes every row that belongs to the user', async () => {
    const user = await createUser();
    const [link] = await db
      .insert(links)
      .values({ userId: user.id, code: 'Wq3eRt6', targetUrl: 'https://example.com/' })
      .returning();
    if (link === undefined) {
      throw new Error('insert returned no row');
    }
    const inAnHour = new Date(Date.now() + 3_600_000);
    await db.insert(sessions).values({ id: digest(), userId: user.id, expiresAt: inAnHour });
    await db.insert(userTokens).values({
      userId: user.id,
      purpose: 'email_verification',
      tokenHash: digest(),
      expiresAt: inAnHour,
    });
    await db.insert(apiKeys).values({
      userId: user.id,
      name: 'k',
      prefix: `kl_${randomUUID()}`,
      keyHash: digest(),
      scopes: ['read'],
    });
    await db
      .insert(clicks)
      .values({ linkId: link.id, deviceType: 'mobile', visitorHash: digest() });
    await db
      .insert(linkDailyStats)
      .values({ linkId: link.id, day: '2026-01-01', clicks: 1, uniqueVisitors: 1 });
    await db
      .insert(linkDailyBreakdowns)
      .values({ linkId: link.id, day: '2026-01-01', dimension: 'country', value: 'DE', clicks: 1 });

    await db.delete(users).where(eq(users.id, user.id));

    const remaining = await Promise.all([
      db.$count(sessions, eq(sessions.userId, user.id)),
      db.$count(userTokens, eq(userTokens.userId, user.id)),
      db.$count(apiKeys, eq(apiKeys.userId, user.id)),
      db.$count(links, eq(links.userId, user.id)),
      db.$count(clicks, eq(clicks.linkId, link.id)),
      db.$count(linkDailyStats, eq(linkDailyStats.linkId, link.id)),
      db.$count(linkDailyBreakdowns, eq(linkDailyBreakdowns.linkId, link.id)),
    ]);
    expect(remaining).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });
});

describe('development seed', () => {
  it('is idempotent and leaves other accounts untouched', async () => {
    const bystander = await createUser();

    // Only the seed's own clicks: other test files write clicks at the same time.
    const seedClicks = () =>
      db
        .select({ value: count() })
        .from(clicks)
        .innerJoin(links, eq(links.id, clicks.linkId))
        .innerJoin(users, eq(users.id, links.userId))
        .where(
          inArray(
            users.email,
            SEED_USERS.map((user) => user.email),
          ),
        );
    await seedDevelopmentData(db);
    const firstRun = await seedClicks();
    await seedDevelopmentData(db);
    const secondRun = await seedClicks();

    expect(secondRun).toEqual(firstRun);
    expect(await db.$count(users, eq(users.id, bystander.id))).toBe(1);
    for (const seedUser of SEED_USERS) {
      expect(await db.$count(users, eq(users.email, seedUser.email))).toBe(1);
    }
  });

  it('can run concurrently, e.g. from two test files at once', async () => {
    await Promise.all([seedDevelopmentData(db), seedDevelopmentData(db)]);

    for (const seedUser of SEED_USERS) {
      expect(await db.$count(users, eq(users.email, seedUser.email))).toBe(1);
    }
  });
});
