import { randomUUID } from 'node:crypto';

import { generateCode } from '@kandlink/core';
import { eq, inArray, isNull } from 'drizzle-orm';
import { afterAll, afterEach, describe, expect, inject, it } from 'vitest';

import { createDatabase } from '../src/client.ts';
import { createAccountDataRepository } from '../src/repositories/account-data.ts';
import { createLinkRepository } from '../src/repositories/links.ts';
import {
  clicks,
  linkDailyBreakdowns,
  linkDailyStats,
  links as linkTable,
  mailOutbox,
  pendingEmailChanges,
  retiredCodes,
  sessions,
  users,
} from '../src/schema/index.ts';

// Runs as the least-privilege app role, like the web app.
const app = createDatabase({ url: inject('databaseUrls').appUrl, applicationName: 'test' });
const { db } = app;
const data = createAccountDataRepository(db);
const links = createLinkRepository(db);

/** Accounts a test left behind; deleted accounts are already gone. */
const createdUsers: string[] = [];

afterEach(async () => {
  await db.delete(users).where(inArray(users.id, createdUsers.splice(0)));
});

afterAll(() => app.close());

async function createUser() {
  const suffix = randomUUID().slice(0, 8);
  const email = `Data-${suffix}@Example.com`;
  const [user] = await db
    .insert(users)
    .values({ email, username: `data_${suffix}`, passwordHash: '!' })
    .returning({ id: users.id, username: users.username, createdAt: users.createdAt });
  if (user === undefined) {
    throw new Error('insert returned no row');
  }
  createdUsers.push(user.id);
  return { ...user, email };
}

async function createLink(userId: string, code = generateCode()) {
  const result = await links.create({
    userId,
    code,
    isAlias: false,
    targetUrl: 'https://example.org/',
    title: 'Example',
    expiresAt: null,
  });
  if (!result.created) {
    throw new Error('code was taken');
  }
  return result.link;
}

async function addClick(
  linkId: string,
  at: string,
  { visitor = 1, country = null }: { visitor?: number; country?: string | null } = {},
) {
  await db.insert(clicks).values({
    linkId,
    clickedAt: new Date(at),
    referrerHost: null,
    country,
    deviceType: 'mobile',
    browser: 'Firefox',
    os: null,
    visitorHash: Buffer.alloc(32, visitor),
  });
}

async function noticesTo(email: string) {
  return db
    .select({ kind: mailOutbox.kind, locale: mailOutbox.locale, recipient: mailOutbox.recipient })
    .from(mailOutbox)
    .where(isNull(mailOutbox.userId))
    .then((rows) => rows.filter((row) => row.recipient === email));
}

describe('account export with PostgreSQL', () => {
  it('reads the account and its links with raw and aggregated days together', async () => {
    const user = await createUser();
    const link = await createLink(user.id);
    await addClick(link.id, '2026-03-02T10:00:00Z', { visitor: 1, country: 'DE' });
    await addClick(link.id, '2026-03-02T11:00:00Z', { visitor: 1 });
    await addClick(link.id, '2026-03-03T09:00:00Z', { visitor: 2 });
    // A day aggregated earlier, plus a late raw click of the same day.
    await db
      .insert(linkDailyStats)
      .values({ linkId: link.id, day: '2026-03-01', clicks: 5, uniqueVisitors: 4 });
    await db.insert(linkDailyBreakdowns).values({
      linkId: link.id,
      day: '2026-03-01',
      dimension: 'country',
      value: 'AT',
      clicks: 5,
    });
    await addClick(link.id, '2026-03-01T23:00:00Z', { visitor: 3, country: 'AT' });
    await db.insert(pendingEmailChanges).values({
      userId: user.id,
      newEmail: 'next@example.com',
      stage: 'confirm_old',
      expiresAt: new Date(Date.now() + 60_000),
    });

    const exported = await data.readExport(user.id);

    expect(exported?.account).toEqual({
      username: user.username,
      email: user.email,
      emailVerifiedAt: null,
      createdAt: user.createdAt,
    });
    expect(exported?.pendingEmailChange).toMatchObject({
      newEmail: 'next@example.com',
      stage: 'confirm_old',
    });
    expect(exported?.links).toHaveLength(1);
    const days = exported?.links[0]?.days ?? [];
    expect(
      days.map(({ day, clicks: count, uniqueVisitors }) => [day, count, uniqueVisitors]),
    ).toEqual([
      ['2026-03-01', 6, 5],
      ['2026-03-02', 2, 1],
      ['2026-03-03', 1, 1],
    ]);
    const countries = (day: number) =>
      days[day]?.breakdowns
        .filter((entry) => entry.dimension === 'country')
        .map(({ value, clicks: count }) => [value, count])
        .sort();
    expect(countries(0)).toEqual([['AT', 6]]);
    expect(countries(1)).toEqual([
      ['', 1],
      ['DE', 1],
    ]);
    expect(days[1]?.breakdowns).toContainEqual({
      dimension: 'device_type',
      value: 'mobile',
      clicks: 2,
    });
  });

  it('reads only the own links, and nothing for an unknown account', async () => {
    const owner = await createUser();
    const other = await createUser();
    await createLink(owner.id);
    const foreign = await createLink(other.id);
    await addClick(foreign.id, '2026-03-02T10:00:00Z');

    const exported = await data.readExport(owner.id);

    expect(exported?.links.map((link) => link.userId)).toEqual([owner.id]);
    expect(exported?.links[0]?.days).toEqual([]);
    expect(await data.readExport(randomUUID())).toBeNull();
  });
});

describe('account deletion with PostgreSQL', () => {
  it('deletes everything of the account, retires its codes and queues the notice', async () => {
    const user = await createUser();
    const other = await createUser();
    const first = await createLink(user.id);
    const second = await createLink(user.id);
    const foreign = await createLink(other.id);
    await addClick(first.id, '2026-03-02T10:00:00Z');
    await addClick(foreign.id, '2026-03-02T10:00:00Z');
    await db.insert(sessions).values({
      id: Buffer.alloc(32, randomUUID().charCodeAt(0)),
      userId: user.id,
      expiresAt: new Date(Date.now() + 60_000),
    });
    await db.insert(mailOutbox).values({ kind: 'password_changed', userId: user.id, locale: 'en' });

    const deleted = await data.deleteAccount(user.id, { locale: 'de' });

    expect([...(deleted?.codes ?? [])].sort()).toEqual([first.code, second.code].sort());
    expect(await db.select().from(users).where(eq(users.id, user.id))).toEqual([]);
    expect(await db.select().from(linkTable).where(eq(linkTable.userId, user.id))).toEqual([]);
    expect(await db.select().from(clicks).where(eq(clicks.linkId, first.id))).toEqual([]);
    expect(await db.select().from(sessions).where(eq(sessions.userId, user.id))).toEqual([]);
    expect(await db.select().from(mailOutbox).where(eq(mailOutbox.userId, user.id))).toEqual([]);
    const retired = await db
      .select({ code: retiredCodes.code })
      .from(retiredCodes)
      .where(inArray(retiredCodes.code, [first.code, second.code]));
    expect(retired).toHaveLength(2);
    expect(await noticesTo(user.email)).toEqual([
      { kind: 'account_deleted', locale: 'de', recipient: user.email },
    ]);
    // The other account keeps everything.
    expect(await db.select().from(clicks).where(eq(clicks.linkId, foreign.id))).toHaveLength(1);
    expect(await links.findOwned(other.id, foreign.id)).not.toBeNull();
    await db.delete(mailOutbox).where(eq(mailOutbox.recipient, user.email));
  });

  it('never gives a code of a deleted account to a new link', async () => {
    const user = await createUser();
    const other = await createUser();
    const link = await createLink(user.id);
    await data.deleteAccount(user.id, { locale: 'en' });

    const reused = await links.create({
      userId: other.id,
      code: link.code,
      isAlias: false,
      targetUrl: 'https://example.org/',
      title: null,
      expiresAt: null,
    });

    expect(reused.created).toBe(false);
    await db.delete(mailOutbox).where(eq(mailOutbox.recipient, user.email));
  });

  it('keeps a code from slipping into another account while the deletion runs', async () => {
    const user = await createUser();
    const other = await createUser();
    const link = await createLink(user.id);
    // Both at once: the creation waits for the deletion's lock and then sees the code retired.
    const [, reused] = await Promise.all([
      data.deleteAccount(user.id, { locale: 'en' }),
      links.create({
        userId: other.id,
        code: link.code,
        isAlias: false,
        targetUrl: 'https://example.org/',
        title: null,
        expiresAt: null,
      }),
    ]);
    expect(reused.created).toBe(false);
    await db.delete(mailOutbox).where(eq(mailOutbox.recipient, user.email));
  });

  it('deletes an account without links, and reports an account that is gone', async () => {
    const user = await createUser();

    expect(await data.deleteAccount(user.id, { locale: 'en' })).toEqual({ codes: [] });
    expect(await data.deleteAccount(user.id, { locale: 'en' })).toBeNull();
    expect(await noticesTo(user.email)).toHaveLength(1);
    await db.delete(mailOutbox).where(eq(mailOutbox.recipient, user.email));
  });
});
