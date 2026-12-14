import { randomUUID } from 'node:crypto';

import { generateCode } from '@kandlink/core';
import { inArray } from 'drizzle-orm';
import { afterAll, afterEach, describe, expect, inject, it } from 'vitest';

import { createDatabase } from '../src/client.ts';
import { createClickStatisticsRepository } from '../src/repositories/click-statistics.ts';
import { createLinkRepository } from '../src/repositories/links.ts';
import { clicks, linkDailyBreakdowns, linkDailyStats, users } from '../src/schema/index.ts';

const { appUrl } = inject('databaseUrls');

const app = createDatabase({ url: appUrl, applicationName: 'test-statistics' });
const statistics = createClickStatisticsRepository(app.db);
const links = createLinkRepository(app.db);

/** Users of the current test; removing them removes their links, clicks and aggregates. */
const createdUsers: string[] = [];

afterEach(async () => {
  await app.db.delete(users).where(inArray(users.id, createdUsers.splice(0)));
});

afterAll(async () => {
  await app.close();
});

async function createUser(): Promise<string> {
  const suffix = randomUUID().slice(0, 8);
  const [user] = await app.db
    .insert(users)
    .values({
      email: `stats-${suffix}@example.com`,
      username: `stats_${suffix}`,
      passwordHash: '!',
    })
    .returning({ id: users.id });
  createdUsers.push(user?.id ?? '');
  return user?.id ?? '';
}

/** A link of the given user, or of a new one. */
async function createLink(userId?: string): Promise<string> {
  const result = await links.create({
    userId: userId ?? (await createUser()),
    code: generateCode(),
    isAlias: false,
    targetUrl: 'https://example.org/target',
    title: null,
    expiresAt: null,
  });
  if (!result.created) {
    throw new Error('code was taken');
  }
  return result.link.id;
}

interface ClickChanges {
  readonly referrerHost?: string;
  readonly country?: string;
  readonly deviceType?: 'desktop' | 'mobile' | 'tablet' | 'other';
  readonly browser?: string;
  readonly visitor?: number;
}

async function addClick(linkId: string, at: string, changes: ClickChanges = {}): Promise<void> {
  await app.db.insert(clicks).values({
    linkId,
    clickedAt: new Date(at),
    referrerHost: changes.referrerHost ?? null,
    country: changes.country ?? null,
    deviceType: changes.deviceType ?? 'desktop',
    browser: changes.browser ?? null,
    os: null,
    visitorHash: Buffer.alloc(32, changes.visitor ?? 1),
  });
}

/** An aggregated day, as the aggregation job leaves it. */
async function addAggregate(
  linkId: string,
  day: string,
  counts: { clicks: number; uniqueVisitors: number; country: Record<string, number> },
): Promise<void> {
  await app.db
    .insert(linkDailyStats)
    .values({ linkId, day, clicks: counts.clicks, uniqueVisitors: counts.uniqueVisitors });
  await app.db.insert(linkDailyBreakdowns).values(
    Object.entries(counts.country).map(([value, clicks]) => ({
      linkId,
      day,
      dimension: 'country' as const,
      value,
      clicks,
    })),
  );
}

describe('click statistics', () => {
  it('counts raw clicks per UTC hour since an instant', async () => {
    const linkId = await createLink();
    await addClick(linkId, '2026-12-17T13:59:00Z');
    await addClick(linkId, '2026-12-17T14:10:00Z', { visitor: 2 });
    await addClick(linkId, '2026-12-17T14:20:00Z', { visitor: 2 });
    await addClick(linkId, '2026-12-16T12:00:00Z');
    const stats = await statistics.read(
      { linkId },
      {
        unit: 'hour',
        since: new Date('2026-12-16T15:00:00Z'),
      },
    );
    expect(stats.clicks).toBe(3);
    expect(stats.uniqueVisitors).toBe(2);
    expect(stats.periods).toEqual([
      { period: '2026-12-17T13', clicks: 1 },
      { period: '2026-12-17T14', clicks: 2 },
    ]);
  });

  it('adds raw clicks and daily aggregates per UTC day', async () => {
    const linkId = await createLink();
    await addAggregate(linkId, '2026-09-01', { clicks: 5, uniqueVisitors: 4, country: { DE: 5 } });
    await addAggregate(linkId, '2026-12-10', {
      clicks: 3,
      uniqueVisitors: 2,
      country: { DE: 1, '': 2 },
    });
    // A late click of an aggregated day stays raw until the next run.
    await addClick(linkId, '2026-12-10T08:00:00Z', { country: 'AT' });
    await addClick(linkId, '2026-12-17T23:59:59Z', { country: 'DE', visitor: 3 });
    await addClick(linkId, '2026-12-18T00:00:00Z', { visitor: 3 });

    const recent = await statistics.read({ linkId }, { unit: 'day', sinceDay: '2026-12-10' });
    expect(recent.clicks).toBe(6);
    expect(recent.uniqueVisitors).toBe(2 + 1 + 1 + 1);
    expect(recent.periods).toEqual([
      { period: '2026-12-10', clicks: 4 },
      { period: '2026-12-17', clicks: 1 },
      { period: '2026-12-18', clicks: 1 },
    ]);
    const country = recent.breakdowns.filter((row) => row.dimension === 'country');
    expect(country).toHaveLength(3);
    expect(country).toEqual(
      expect.arrayContaining([
        { dimension: 'country', value: 'DE', clicks: 2 },
        { dimension: 'country', value: 'AT', clicks: 1 },
        { dimension: 'country', value: '', clicks: 3 },
      ]),
    );

    const all = await statistics.read({ linkId }, { unit: 'day', sinceDay: null });
    expect(all.clicks).toBe(11);
    expect(all.periods[0]).toEqual({ period: '2026-09-01', clicks: 5 });
  });

  it('breaks raw clicks down by every dimension, unknown values as empty strings', async () => {
    const linkId = await createLink();
    await addClick(linkId, '2026-12-17T10:00:00Z', {
      referrerHost: 'news.example.org',
      deviceType: 'mobile',
      browser: 'Safari',
    });
    await addClick(linkId, '2026-12-17T11:00:00Z');
    const { breakdowns } = await statistics.read(
      { linkId },
      { unit: 'day', sinceDay: '2026-12-17' },
    );
    const sorted = [...breakdowns].sort((a, b) =>
      `${a.dimension}|${a.value}`.localeCompare(`${b.dimension}|${b.value}`),
    );
    expect(sorted).toEqual([
      { dimension: 'browser', value: '', clicks: 1 },
      { dimension: 'browser', value: 'Safari', clicks: 1 },
      { dimension: 'country', value: '', clicks: 2 },
      { dimension: 'device_type', value: 'desktop', clicks: 1 },
      { dimension: 'device_type', value: 'mobile', clicks: 1 },
      { dimension: 'os', value: '', clicks: 2 },
      { dimension: 'referrer', value: '', clicks: 1 },
      { dimension: 'referrer', value: 'news.example.org', clicks: 1 },
    ]);
  });

  it('reads only the given link', async () => {
    const linkId = await createLink();
    const other = await createLink();
    await addClick(other, '2026-12-17T10:00:00Z');
    await addAggregate(other, '2026-09-01', { clicks: 5, uniqueVisitors: 4, country: { DE: 5 } });
    expect(await statistics.read({ linkId }, { unit: 'day', sinceDay: null })).toEqual({
      clicks: 0,
      uniqueVisitors: 0,
      periods: [],
      breakdowns: [],
    });
  });

  it('refuses a malformed day', async () => {
    await expect(
      statistics.read({ linkId: randomUUID() }, { unit: 'day', sinceDay: "2026-12-01' OR 1=1" }),
    ).rejects.toThrow(RangeError);
  });
});

describe('account statistics', () => {
  it('adds up the clicks of all links of the user and of no one else', async () => {
    const userId = await createUser();
    const first = await createLink(userId);
    const second = await createLink(userId);
    const foreign = await createLink();
    await addClick(first, '2026-12-17T10:00:00Z');
    await addClick(second, '2026-12-17T11:00:00Z', { visitor: 2 });
    await addAggregate(second, '2026-09-01', { clicks: 5, uniqueVisitors: 4, country: { DE: 5 } });
    await addClick(foreign, '2026-12-17T10:00:00Z');
    await addAggregate(foreign, '2026-09-01', { clicks: 7, uniqueVisitors: 7, country: { AT: 7 } });

    const all = await statistics.read({ userId }, { unit: 'day', sinceDay: null });
    expect(all.clicks).toBe(7);
    expect(all.uniqueVisitors).toBe(2 + 4);
    expect(all.periods).toEqual([
      { period: '2026-09-01', clicks: 5 },
      { period: '2026-12-17', clicks: 2 },
    ]);
    expect(all.breakdowns.some((row) => row.value === 'AT')).toBe(false);

    const hours = await statistics.read(
      { userId },
      { unit: 'hour', since: new Date('2026-12-17T00:00:00Z') },
    );
    expect(hours.clicks).toBe(2);
  });

  it('lists the most clicked links of the user in the window', async () => {
    const userId = await createUser();
    const busy = await createLink(userId);
    const quiet = await createLink(userId);
    await createLink(userId);
    const foreign = await createLink();
    await addClick(quiet, '2026-12-17T10:00:00Z');
    await addAggregate(busy, '2026-09-01', { clicks: 5, uniqueVisitors: 4, country: { DE: 5 } });
    await addClick(foreign, '2026-12-17T10:00:00Z');
    await addClick(foreign, '2026-12-17T10:00:00Z');

    const all = await statistics.topLinks(userId, { unit: 'day', sinceDay: null }, 5);
    expect(all.map((link) => [link.id, link.clicks])).toEqual([
      [busy, 5],
      [quiet, 1],
    ]);
    expect(all[0]).toMatchObject({ title: null });

    const recent = await statistics.topLinks(userId, { unit: 'day', sinceDay: '2026-12-01' }, 5);
    expect(recent.map((link) => link.id)).toEqual([quiet]);
    expect(await statistics.topLinks(userId, { unit: 'day', sinceDay: null }, 1)).toHaveLength(1);
  });
});
