import { sql } from 'drizzle-orm';
import {
  bigint,
  char,
  check,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { links } from './links.ts';
import { bytea, isSha256 } from './types.ts';

export const deviceType = pgEnum('device_type', ['desktop', 'mobile', 'tablet', 'other']);

/**
 * Raw click events, kept for a configurable retention period and then aggregated into the
 * daily tables below. No IP address is ever stored: `visitorHash` is a SHA-256 of
 * IP + user agent with a daily rotating salt, usable only to count unique visitors per day.
 */
export const clicks = pgTable(
  'clicks',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    linkId: uuid()
      .notNull()
      .references(() => links.id, { onDelete: 'cascade' }),
    clickedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** Host name of the referrer only, never the full URL. */
    referrerHost: text(),
    /** ISO 3166-1 alpha-2, only when a GeoIP database is configured. */
    country: char({ length: 2 }),
    deviceType: deviceType().notNull(),
    browser: text(),
    os: text(),
    visitorHash: bytea().notNull(),
  },
  (table) => [
    check('clicks_visitor_hash_sha256', isSha256('visitor_hash')),
    check('clicks_referrer_host_length', sql`char_length(${table.referrerHost}) <= 253`),
    check('clicks_country_format', sql`${table.country} ~ '^[A-Z]{2}$'`),
    check('clicks_browser_length', sql`char_length(${table.browser}) <= 50`),
    check('clicks_os_length', sql`char_length(${table.os}) <= 50`),
    index('clicks_link_id_clicked_at_idx').on(table.linkId, table.clickedAt),
    // Used by the retention job to find expired raw data.
    index('clicks_clicked_at_idx').on(table.clickedAt),
  ],
);

/** Clicks and unique visitors per link and day (UTC), kept after raw data expires. */
export const linkDailyStats = pgTable(
  'link_daily_stats',
  {
    linkId: uuid()
      .notNull()
      .references(() => links.id, { onDelete: 'cascade' }),
    day: date({ mode: 'string' }).notNull(),
    clicks: integer().notNull(),
    uniqueVisitors: integer().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.linkId, table.day] }),
    check('link_daily_stats_counts', sql`${table.clicks} >= 0 AND ${table.uniqueVisitors} >= 0`),
  ],
);

export const statDimension = pgEnum('stat_dimension', [
  'referrer',
  'country',
  'device_type',
  'browser',
  'os',
]);

/** Clicks per link, day and value of one dimension, e.g. ("country", "DE") → 12. */
export const linkDailyBreakdowns = pgTable(
  'link_daily_breakdowns',
  {
    linkId: uuid()
      .notNull()
      .references(() => links.id, { onDelete: 'cascade' }),
    day: date({ mode: 'string' }).notNull(),
    dimension: statDimension().notNull(),
    /** Empty string stands for "unknown" (no referrer, no GeoIP match, …). */
    value: text().notNull(),
    clicks: integer().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.linkId, table.day, table.dimension, table.value] }),
    check('link_daily_breakdowns_clicks', sql`${table.clicks} >= 0`),
  ],
);
