import { randomUUID } from 'node:crypto';

import { generateCode } from '@kandlink/core';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, afterEach, describe, expect, inject, it } from 'vitest';

import { createDatabase } from '../src/client.ts';
import { createClickAggregator } from '../src/repositories/click-aggregation.ts';
import { createLinkRepository } from '../src/repositories/links.ts';
import { clicks, linkDailyBreakdowns, linkDailyStats, users } from '../src/schema/index.ts';

const { appUrl } = inject('databaseUrls');

const app = createDatabase({ url: appUrl, applicationName: 'test-aggregation' });
const aggregator = createClickAggregator(app.db);
const links = createLinkRepository(app.db);

/** Users of the current test; removing them removes their links, clicks and aggregates. */
const createdUsers: string[] = [];
/** The owner of each link created by the current test. */
const owners = new Map<string, string>();

afterEach(async () => {
  await app.db.delete(users).where(inArray(users.id, createdUsers.splice(0)));
  owners.clear();
});

afterAll(async () => {
  await app.close();
});

/*
 * The tests work in years far in the past, so the clicks of other test files (which run in
 * parallel against the same database) are never older than their cutoffs. Each test removes
 * its data afterwards, so the next one starts without leftover raw clicks.
 */

async function createLink(): Promise<string> {
  const suffix = randomUUID().slice(0, 8);
  const [user] = await app.db
    .insert(users)
    .values({ email: `agg-${suffix}@example.com`, username: `agg_${suffix}`, passwordHash: '!' })
    .returning({ id: users.id });
  const result = await links.create({
    userId: user?.id ?? '',
    code: generateCode(),
    isAlias: false,
    targetUrl: 'https://example.org/target',
    title: null,
    expiresAt: null,
  });
  if (!result.created) {
    throw new Error('code was taken');
  }
  createdUsers.push(result.link.userId);
  owners.set(result.link.id, result.link.userId);
  return result.link.id;
}

interface ClickChanges {
  readonly referrerHost?: string | null;
  readonly country?: string | null;
  readonly deviceType?: 'desktop' | 'mobile' | 'tablet' | 'other';
  readonly browser?: string | null;
  readonly os?: string | null;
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
    os: changes.os ?? null,
    visitorHash: Buffer.alloc(32, changes.visitor ?? 1),
  });
}

async function rawClicks(linkIds: readonly string[]) {
  return app.db
    .select()
    .from(clicks)
    .where(inArray(clicks.linkId, [...linkIds]));
}

async function dailyStats(linkId: string) {
  return app.db
    .select({
      day: linkDailyStats.day,
      clicks: linkDailyStats.clicks,
      uniqueVisitors: linkDailyStats.uniqueVisitors,
    })
    .from(linkDailyStats)
    .where(eq(linkDailyStats.linkId, linkId))
    .orderBy(linkDailyStats.day);
}

async function breakdowns(linkId: string, dimension: 'referrer' | 'country' | 'device_type') {
  return app.db
    .select({
      day: linkDailyBreakdowns.day,
      value: linkDailyBreakdowns.value,
      clicks: linkDailyBreakdowns.clicks,
    })
    .from(linkDailyBreakdowns)
    .where(
      and(eq(linkDailyBreakdowns.linkId, linkId), eq(linkDailyBreakdowns.dimension, dimension)),
    )
    .orderBy(linkDailyBreakdowns.day, linkDailyBreakdowns.value);
}

describe('click aggregation', () => {
  it('turns every UTC day before the cutoff into aggregates and removes its raw clicks', async () => {
    const link = await createLink();
    const other = await createLink();
    // 1991-03-01 and 1991-03-02 (UTC) are aggregated; 1991-03-03 is the first day kept raw.
    await addClick(link, '1991-03-01T00:00:00Z', { visitor: 1, referrerHost: 'news.example' });
    await addClick(link, '1991-03-01T23:59:59.999Z', { visitor: 1, country: 'DE' });
    await addClick(link, '1991-03-01T12:00:00Z', {
      visitor: 2,
      referrerHost: 'news.example',
      deviceType: 'mobile',
      browser: 'Safari',
      os: 'iOS',
    });
    await addClick(link, '1991-03-02T08:00:00Z', { visitor: 3 });
    await addClick(other, '1991-03-02T09:00:00Z', { visitor: 3 });
    await addClick(link, '1991-03-03T00:00:00Z', { visitor: 4 });

    const result = await aggregator.aggregateBefore('1991-03-03');

    expect(result).toEqual({ days: 2, clicks: 5, busy: false });
    expect(await dailyStats(link)).toEqual([
      { day: '1991-03-01', clicks: 3, uniqueVisitors: 2 },
      { day: '1991-03-02', clicks: 1, uniqueVisitors: 1 },
    ]);
    expect(await dailyStats(other)).toEqual([{ day: '1991-03-02', clicks: 1, uniqueVisitors: 1 }]);
    // Unknown values are stored as an empty string.
    expect(await breakdowns(link, 'referrer')).toEqual([
      { day: '1991-03-01', value: '', clicks: 1 },
      { day: '1991-03-01', value: 'news.example', clicks: 2 },
      { day: '1991-03-02', value: '', clicks: 1 },
    ]);
    expect(await breakdowns(link, 'country')).toEqual([
      { day: '1991-03-01', value: '', clicks: 2 },
      { day: '1991-03-01', value: 'DE', clicks: 1 },
      { day: '1991-03-02', value: '', clicks: 1 },
    ]);
    expect(await breakdowns(link, 'device_type')).toEqual([
      { day: '1991-03-01', value: 'desktop', clicks: 2 },
      { day: '1991-03-01', value: 'mobile', clicks: 1 },
      { day: '1991-03-02', value: 'desktop', clicks: 1 },
    ]);
    // Only the clicks of the kept day are still raw.
    const raw = await rawClicks([link, other]);
    expect(raw.map((click) => click.clickedAt.toISOString())).toEqual(['1991-03-03T00:00:00.000Z']);
  });

  it('counts each click once: a second run finds nothing, a late click is added', async () => {
    const link = await createLink();
    await addClick(link, '1992-05-10T10:00:00Z', { visitor: 1 });
    await addClick(link, '1992-05-10T11:00:00Z', { visitor: 2 });
    expect(await aggregator.aggregateBefore('1992-05-11')).toEqual({
      days: 1,
      clicks: 2,
      busy: false,
    });
    expect(await aggregator.aggregateBefore('1992-05-11')).toEqual({
      days: 0,
      clicks: 0,
      busy: false,
    });

    await addClick(link, '1992-05-10T23:00:00Z', { visitor: 3, referrerHost: 'late.example' });
    await aggregator.aggregateBefore('1992-05-11');
    expect(await dailyStats(link)).toEqual([{ day: '1992-05-10', clicks: 3, uniqueVisitors: 3 }]);
    expect(await breakdowns(link, 'referrer')).toEqual([
      { day: '1992-05-10', value: '', clicks: 2 },
      { day: '1992-05-10', value: 'late.example', clicks: 1 },
    ]);
    expect(await rawClicks([link])).toEqual([]);
  });

  it('keeps the total the same for readers: raw clicks plus aggregates', async () => {
    const link = await createLink();
    for (const at of ['1993-01-01T01:00:00Z', '1993-01-02T01:00:00Z', '1993-01-03T01:00:00Z']) {
      await addClick(link, at);
    }
    const total = async () => {
      const page = await links.pageOwned(owners.get(link) ?? '', {
        search: null,
        state: 'all',
        sort: 'newest',
        offset: 0,
        limit: 25,
        now: new Date('1993-01-04T00:00:00Z'),
        trendSince: new Date('1993-01-01T00:00:00Z'),
      });
      return page.links.find((listed) => listed.id === link)?.clicks;
    };
    expect(await total()).toBe(3);
    await aggregator.aggregateBefore('1993-01-03');
    expect(await total()).toBe(3);
  });

  it('stops without changes while another run holds the lock', async () => {
    const link = await createLink();
    await addClick(link, '1994-07-01T10:00:00Z');
    const holder = createDatabase({ url: appUrl, applicationName: 'test-lock' });
    try {
      const client = await holder.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query("SELECT pg_advisory_xact_lock(hashtext('clicks:aggregate'))");
        expect(await aggregator.aggregateBefore('1994-07-02')).toEqual({
          days: 0,
          clicks: 0,
          busy: true,
        });
        await client.query('COMMIT');
      } finally {
        client.release();
      }
    } finally {
      await holder.close();
    }
    expect(await rawClicks([link])).toHaveLength(1);
    expect(await aggregator.aggregateBefore('1994-07-02')).toMatchObject({ days: 1, clicks: 1 });
  });

  it('rejects a cutoff that is not a day', async () => {
    await expect(aggregator.aggregateBefore("1990-01-01'; DROP TABLE clicks; --")).rejects.toThrow(
      RangeError,
    );
  });
});
