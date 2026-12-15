import { describe, expect, it } from 'vitest';

import {
  breakdownSize,
  createLinkService,
  createLinkStatisticsService,
  NotFoundError,
  parseStatisticsRange,
  planBuckets,
  windowOf,
} from '../../src/index.ts';
import { InMemoryClickStatistics, InMemoryLinks } from '../../src/testing.ts';

import type { AccountUser, StatisticsRange } from '../../src/index.ts';

const hourMs = 3_600_000;
const dayMs = 24 * hourMs;

function user(id: string): AccountUser {
  return {
    id,
    email: `${id}@example.org`,
    username: id,
    role: 'user',
    emailVerifiedAt: new Date(Date.UTC(2025, 0, 1)),
  };
}

const finn = user('00000000-0000-4000-8000-000000000001');
const mallory = user('00000000-0000-4000-8000-000000000002');
/** Thursday, 14:35 UTC. */
const now = new Date(Date.UTC(2026, 11, 17, 14, 35));

async function setup({ createdAt = new Date(now.getTime() - 3 * dayMs) } = {}) {
  let clock = createdAt.getTime();
  const links = new InMemoryLinks(() => new Date(clock));
  const linkService = createLinkService({
    links,
    listedDomains: links,
    policy: { ownHostnames: ['short.example'], blockedDomains: [] },
  });
  const link = await linkService.create(finn, { targetUrl: 'https://example.com/' });
  clock = now.getTime();
  const statistics = new InMemoryClickStatistics();
  const service = createLinkStatisticsService({
    links: linkService,
    statistics,
    now: () => now,
  });
  const click = (at: number, details: { visitor?: string; country?: string } = {}) => {
    statistics.add({
      linkId: link.id,
      clickedAt: new Date(at),
      visitor: details.visitor ?? 'a',
      deviceType: 'mobile',
      ...(details.country === undefined ? {} : { country: details.country }),
    });
  };
  return { link, service, statistics, click };
}

describe('statistics ranges', () => {
  it('reads the range from the URL and falls back to 30 days', () => {
    expect(parseStatisticsRange('24h')).toBe('24h');
    expect(parseStatisticsRange('all')).toBe('all');
    expect(parseStatisticsRange(null)).toBe('30d');
    expect(parseStatisticsRange('365d')).toBe('30d');
  });

  it('reads the last 24 hours per hour and the other ranges per UTC day', () => {
    expect(windowOf('24h', now)).toEqual({
      unit: 'hour',
      since: new Date(Date.UTC(2026, 11, 16, 15)),
    });
    expect(windowOf('7d', now)).toEqual({ unit: 'day', sinceDay: '2026-12-11' });
    expect(windowOf('30d', now)).toEqual({ unit: 'day', sinceDay: '2026-11-18' });
    expect(windowOf('all', now)).toEqual({ unit: 'day', sinceDay: null });
  });

  it('shows "all time" per day since the first click, but at least a week', () => {
    const plan = (createdAt: Date, periods: { period: string; clicks: number }[] = []) =>
      planBuckets('all', windowOf('all', now), now, createdAt, periods);
    expect(plan(now)).toEqual({
      unit: 'day',
      first: Date.UTC(2026, 11, 11),
      count: 7,
    });
    expect(plan(now, [{ period: '2026-11-01', clicks: 1 }])).toMatchObject({
      unit: 'day',
      first: Date.UTC(2026, 10, 1),
      count: 47,
    });
  });

  it('shows "all time" per week from Monday once it spans more than 92 days', () => {
    const plan = planBuckets('all', windowOf('all', now), now, new Date(Date.UTC(2026, 0, 1)), []);
    // 2026-01-01 is a Thursday; its week starts on Monday, 2025-12-29.
    expect(plan.unit).toBe('week');
    expect(plan.first).toBe(Date.UTC(2025, 11, 29));
    expect(plan.count).toBe(51);
  });
});

describe('link statistics', () => {
  it('counts the clicks of the last 24 hours per hour', async () => {
    const { link, service, click } = await setup();
    click(now.getTime() - 10 * 60_000);
    click(now.getTime() - 2 * hourMs, { visitor: 'b' });
    click(now.getTime() - 2 * hourMs - 60_000, { visitor: 'b' });
    click(now.getTime() - 30 * hourMs);
    const stats = await service.get(finn, link.id, '24h');
    expect(stats.unit).toBe('hour');
    expect(stats.clicks).toBe(3);
    expect(stats.uniqueVisitors).toBe(2);
    expect(stats.buckets).toHaveLength(24);
    expect(stats.buckets[0]?.start).toBe('2026-12-16T15:00:00.000Z');
    expect(stats.buckets.at(-1)).toEqual({ start: '2026-12-17T14:00:00.000Z', clicks: 1 });
    expect(stats.buckets.at(-3)).toEqual({ start: '2026-12-17T12:00:00.000Z', clicks: 2 });
    expect(stats.buckets.reduce((sum, bucket) => sum + bucket.clicks, 0)).toBe(3);
  });

  it('fills every day of the range, empty ones included', async () => {
    const { link, service, click } = await setup();
    click(now.getTime());
    click(now.getTime() - 6 * dayMs);
    click(now.getTime() - 7 * dayMs);
    const stats = await service.get(finn, link.id, '7d');
    expect(stats.buckets.map((bucket) => bucket.clicks)).toEqual([1, 0, 0, 0, 0, 0, 1]);
    expect(stats.buckets[0]?.start).toBe('2026-12-11T00:00:00.000Z');
    expect(stats.clicks).toBe(2);
  });

  it('adds up unique visitors per day: the same visitor on two days counts twice', async () => {
    const { link, service, click } = await setup();
    click(now.getTime());
    click(now.getTime() - 1000);
    click(now.getTime() - dayMs);
    const stats = await service.get(finn, link.id, '30d');
    expect(stats.clicks).toBe(3);
    expect(stats.uniqueVisitors).toBe(2);
  });

  it('breaks clicks down with the most frequent values first and the rest as other', async () => {
    const { link, service, click } = await setup();
    const countries = ['DE', 'DE', 'DE', 'AT', 'AT', undefined, 'CH', 'FR', 'IT', 'NL', 'PL'];
    countries.push('BE', 'CZ', 'DK');
    for (const country of countries) {
      click(now.getTime(), country === undefined ? {} : { country });
    }
    const { breakdowns } = await service.get(finn, link.id, '7d');
    expect(breakdowns.country.top).toHaveLength(breakdownSize);
    expect(breakdowns.country.top.slice(0, 3)).toEqual([
      { value: 'DE', clicks: 3 },
      { value: 'AT', clicks: 2 },
      { value: 'BE', clicks: 1 },
    ]);
    expect(breakdowns.country.otherClicks).toBe(countries.length - 3 - 2 - 6);
    expect(breakdowns.country.top.some((entry) => entry.value === '')).toBe(false);
    expect(breakdowns.device_type).toEqual({
      top: [{ value: 'mobile', clicks: countries.length }],
      otherClicks: 0,
    });
  });

  it('is empty for a link without clicks', async () => {
    const { link, service } = await setup();
    const stats = await service.get(finn, link.id, 'all');
    expect(stats).toMatchObject({ clicks: 0, uniqueVisitors: 0, unit: 'day' });
    expect(stats.buckets.every((bucket) => bucket.clicks === 0)).toBe(true);
    expect(stats.breakdowns.referrer).toEqual({ top: [], otherClicks: 0 });
  });

  it.each<StatisticsRange>(['24h', '7d', '30d', 'all'])(
    'reports a foreign link like a missing one (%s)',
    async (range) => {
      const { link, service, click } = await setup();
      click(now.getTime());
      await expect(service.get(mallory, link.id, range)).rejects.toBeInstanceOf(NotFoundError);
      await expect(
        service.get(finn, '00000000-0000-4000-8000-00000000ffff', range),
      ).rejects.toBeInstanceOf(NotFoundError);
      await expect(service.get(finn, 'not-an-id', range)).rejects.toBeInstanceOf(NotFoundError);
    },
  );
});

describe('account statistics', () => {
  function overviewSetup() {
    const links = new InMemoryLinks(() => now);
    const linkService = createLinkService({
      links,
      listedDomains: links,
      policy: { ownHostnames: ['short.example'], blockedDomains: [] },
    });
    const statistics = new InMemoryClickStatistics(links);
    const service = createLinkStatisticsService({
      links: linkService,
      statistics,
      now: () => now,
    });
    const create = (owner: AccountUser, title: string | null = null) =>
      linkService.create(owner, {
        targetUrl: 'https://example.com/',
        ...(title === null ? {} : { title }),
      });
    const click = (linkId: string, at: number, visitor = 'a') => {
      statistics.add({ linkId, clickedAt: new Date(at), visitor, deviceType: 'desktop' });
    };
    return { service, create, click };
  }

  it('adds up the clicks of all own links and lists the most clicked ones', async () => {
    const { service, create, click } = overviewSetup();
    const first = await create(finn, 'First');
    const second = await create(finn);
    const quiet = await create(finn);
    const foreign = await create(mallory);
    click(first.id, now.getTime());
    click(second.id, now.getTime(), 'b');
    click(second.id, now.getTime() - dayMs, 'b');
    click(foreign.id, now.getTime());
    click(foreign.id, now.getTime());
    const stats = await service.overview(finn, '7d');
    expect(stats.clicks).toBe(3);
    expect(stats.uniqueVisitors).toBe(3);
    expect(stats.buckets.map((bucket) => bucket.clicks)).toEqual([0, 0, 0, 0, 0, 1, 2]);
    expect(stats.topLinks).toEqual([
      { id: second.id, code: second.code, title: null, clicks: 2 },
      { id: first.id, code: first.code, title: 'First', clicks: 1 },
    ]);
    expect(stats.topLinks.some((link) => link.id === quiet.id || link.id === foreign.id)).toBe(
      false,
    );
  });

  it('counts only the clicks of the range for the top links', async () => {
    const { service, create, click } = overviewSetup();
    const old = await create(finn);
    const recent = await create(finn);
    click(old.id, now.getTime() - 3 * dayMs);
    click(old.id, now.getTime() - 3 * dayMs);
    click(recent.id, now.getTime() - hourMs);
    const day = await service.overview(finn, '24h');
    expect(day.topLinks.map((link) => link.id)).toEqual([recent.id]);
    const week = await service.overview(finn, '7d');
    expect(week.topLinks.map((link) => link.id)).toEqual([old.id, recent.id]);
  });

  it('is empty for an account without clicks', async () => {
    const { service } = overviewSetup();
    const stats = await service.overview(mallory, 'all');
    expect(stats).toMatchObject({ clicks: 0, uniqueVisitors: 0, topLinks: [] });
    expect(stats.buckets).toHaveLength(7);
  });
});
