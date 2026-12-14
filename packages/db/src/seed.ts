import { createHash } from 'node:crypto';

import { hashPassword } from '@kandlink/core';
import { inArray, or, sql } from 'drizzle-orm';

import { clicks, linkDailyBreakdowns, linkDailyStats, links, users } from './schema/index.ts';

import type { Database } from './client.ts';

/**
 * Password of all seed accounts. Public on purpose: the seed only runs with
 * `NODE_ENV=development` and is meant for signing in to a local database.
 */
export const SEED_PASSWORD = 'local demo password';

export const SEED_USERS = [
  { email: 'demo@example.com', username: 'demo', role: 'user' },
  { email: 'demo-admin@example.com', username: 'demo-admin', role: 'admin' },
] as const;

/** Arbitrary, fixed key for `pg_advisory_xact_lock`; identifies "kandlink development seed". */
const SEED_LOCK_KEY = 4_270_012;

const DAY_MS = 24 * 60 * 60 * 1000;
const REFERRERS = [null, null, 'news.example', 'social.example', 'search.example', 'blog.example'];
const COUNTRIES = [null, 'DE', 'DE', 'US', 'AT', 'CH', 'FR', 'NL'];
const DEVICES = ['desktop', 'desktop', 'mobile', 'mobile', 'mobile', 'tablet', 'other'] as const;
const BROWSERS = ['Firefox', 'Chrome', 'Safari', 'Edge', null];
const SYSTEMS = ['Windows', 'macOS', 'Android', 'iOS', 'Linux', null];

/** Small deterministic PRNG (mulberry32) so that every seed run yields the same data. */
function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function pick<T>(random: () => number, values: readonly T[]): T {
  const value = values[Math.floor(random() * values.length)];
  if (value === undefined) {
    throw new RangeError('cannot pick from an empty list');
  }
  return value;
}

function sha256(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

type SeedLink = Omit<typeof links.$inferInsert, 'userId'>;

/** One link in every state the dashboard has to handle. */
function seedLinks(now: Date): SeedLink[] {
  return [
    {
      code: 'k7xQp2m',
      targetUrl: 'https://docs.example/getting-started',
      title: 'Getting started',
    },
    {
      code: 'Hb4tRw9',
      targetUrl: 'https://shop.example/products/2026?ref=campaign',
      title: 'Product launch',
    },
    { code: 'n8ZcVf3', targetUrl: 'https://video.example/watch?v=abc123' },
    {
      code: 'P3mWq7s',
      targetUrl: 'https://blog.example/2026/12/release-notes',
      title: 'Release notes',
    },
    { code: 'docs', isAlias: true, targetUrl: 'https://docs.example/', title: 'Documentation' },
    {
      code: 'winter-sale',
      isAlias: true,
      targetUrl: 'https://shop.example/sale',
      title: 'Winter sale',
    },
    {
      code: 'Gt6yUe2',
      targetUrl: 'https://event.example/2025',
      title: 'Expired event',
      expiresAt: new Date(now.getTime() - 7 * DAY_MS),
    },
    {
      code: 'Rk9sDa4',
      targetUrl: 'https://old.example/',
      title: 'Disabled link',
      status: 'disabled',
    },
  ];
}

/**
 * Replaces the seed accounts and their data with a fixed, realistic data set for local
 * development: links in every state, 30 days of raw clicks and older daily aggregates with
 * their breakdowns.
 * Idempotent and safe to run concurrently; other accounts keep everything except links that
 * use one of the seed codes.
 */
export async function seedDevelopmentData(db: Database, now = new Date()): Promise<void> {
  const random = createRandom(20_261_211);
  const passwordHash = await hashPassword(SEED_PASSWORD);

  await db.transaction(async (tx) => {
    // Concurrent runs (e.g. two test files at once) would both delete, then both insert the
    // same e-mail addresses, and one of them fails on users_email_unique. The lock makes them
    // run one after another; it is released when the transaction ends.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${SEED_LOCK_KEY})`);

    // By email or username: either can be changed in the account settings, and a seed
    // account that kept its links under a new address would block the links' codes.
    await tx.delete(users).where(
      or(
        inArray(
          users.email,
          SEED_USERS.map((user) => user.email),
        ),
        inArray(
          users.username,
          SEED_USERS.map((user) => user.username),
        ),
      ),
    );

    // The link codes are fixed. If a seed account was renamed in both email and username,
    // it survives the delete above and still holds them, so free the codes explicitly.
    const seedLinkRows = seedLinks(now);
    await tx.delete(links).where(
      inArray(
        links.code,
        seedLinkRows.map((link) => link.code),
      ),
    );

    const [demo] = await tx
      .insert(users)
      .values(
        SEED_USERS.map((user) => ({
          ...user,
          passwordHash,
          emailVerifiedAt: now,
        })),
      )
      .returning({ id: users.id, username: users.username });
    if (demo === undefined) {
      throw new Error('seeding users returned no rows');
    }

    const seededLinks = await tx
      .insert(links)
      .values(seedLinkRows.map((link) => ({ ...link, userId: demo.id })))
      .returning({ id: links.id });

    const clickRows = seededLinks.flatMap((link, linkIndex) =>
      Array.from({ length: 30 }, (_, daysAgo) => {
        const dayStart = now.getTime() - (daysAgo + 1) * DAY_MS;
        const count = Math.floor(random() * (12 - linkIndex));
        return Array.from({ length: Math.max(count, 0) }, () => ({
          linkId: link.id,
          clickedAt: new Date(dayStart + Math.floor(random() * DAY_MS)),
          referrerHost: pick(random, REFERRERS),
          country: pick(random, COUNTRIES),
          deviceType: pick(random, DEVICES),
          browser: pick(random, BROWSERS),
          os: pick(random, SYSTEMS),
          visitorHash: sha256(
            `seed-visitor-${String(Math.floor(random() * 60))}-${String(daysAgo)}`,
          ),
        }));
      }).flat(),
    );
    if (clickRows.length > 0) {
      await tx.insert(clicks).values(clickRows);
    }

    // History older than the raw-data retention period exists only as daily aggregates.
    const aggregateRows = seededLinks.slice(0, 4).flatMap((link) =>
      Array.from({ length: 60 }, (_, offset) => {
        const total = Math.floor(random() * 40);
        return {
          linkId: link.id,
          day: new Date(now.getTime() - (100 + offset) * DAY_MS).toISOString().slice(0, 10),
          clicks: total,
          uniqueVisitors: Math.floor(total * (0.5 + random() / 2)),
        };
      }),
    );
    await tx.insert(linkDailyStats).values(aggregateRows);
    // The breakdowns of each aggregated day add up to its clicks, as the job leaves them.
    const dimensions = [
      ['referrer', REFERRERS],
      ['country', COUNTRIES],
      ['device_type', DEVICES],
      ['browser', BROWSERS],
      ['os', SYSTEMS],
    ] as const;
    const breakdownRows = aggregateRows.flatMap((row) =>
      dimensions.flatMap(([dimension, values]) => {
        const counts = new Map<string, number>();
        for (let click = 0; click < row.clicks; click += 1) {
          const value = pick<string | null>(random, values) ?? '';
          counts.set(value, (counts.get(value) ?? 0) + 1);
        }
        return [...counts].map(([value, count]) => ({
          linkId: row.linkId,
          day: row.day,
          dimension,
          value,
          clicks: count,
        }));
      }),
    );
    if (breakdownRows.length > 0) {
      await tx.insert(linkDailyBreakdowns).values(breakdownRows);
    }
  });
}
