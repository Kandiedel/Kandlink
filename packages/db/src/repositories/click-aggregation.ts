import { sql } from 'drizzle-orm';

import type { Database } from '../client.ts';
import type { ClickAggregator } from '@kandlink/core';

/** Key of the transaction lock that lets only one aggregation work at a time. */
const AGGREGATION_LOCK = sql`hashtext('clicks:aggregate')`;

/** A day of a large link can hold many clicks; the pool's default timeout is for requests. */
const DAY_STATEMENT_TIMEOUT = '5min';

const dayPattern = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Turns raw clicks into daily aggregates (`link_daily_stats` and `link_daily_breakdowns`)
 * and removes them, one UTC day per transaction.
 *
 * Removing and counting happen in one statement: the rows counted are exactly the rows
 * deleted (`DELETE … RETURNING`), so a click that arrives while a day is aggregated is either
 * counted and removed, or stays raw for the next run. A day is never counted twice.
 * Aggregates are added to existing ones, so a late click of a day that was aggregated before
 * is added on the next run.
 */
export function createClickAggregator(db: Database): ClickAggregator {
  return {
    async aggregateBefore(cutoffDay) {
      if (!dayPattern.test(cutoffDay)) {
        throw new RangeError(`cutoffDay must be YYYY-MM-DD, got ${cutoffDay}`);
      }
      const cutoff = `${cutoffDay}T00:00:00Z`;
      const result = { days: 0, clicks: 0, busy: false };
      for (;;) {
        // The oldest day first: an interrupted run leaves no gap behind.
        const day = await oldestRawDayBefore(db, cutoff);
        if (day === null) {
          return result;
        }
        const aggregated = await aggregateDay(db, day);
        if (aggregated === null) {
          return { ...result, busy: true };
        }
        result.days += 1;
        result.clicks += aggregated;
      }
    },
  };
}

async function oldestRawDayBefore(db: Database, cutoff: string): Promise<string | null> {
  const rows = await db.execute<{ day: string }>(sql`
    SELECT to_char(min(clicked_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day
      FROM clicks
     WHERE clicked_at < ${cutoff}::timestamptz
  `);
  return rows.rows[0]?.day ?? null;
}

/** Aggregates one UTC day; `null` when another run holds the lock. */
async function aggregateDay(db: Database, day: string): Promise<number | null> {
  return db.transaction(async (tx) => {
    const lock = await tx.execute<{ locked: boolean }>(
      sql`SELECT pg_try_advisory_xact_lock(${AGGREGATION_LOCK}) AS locked`,
    );
    if (lock.rows[0]?.locked !== true) {
      return null;
    }
    await tx.execute(sql.raw(`SET LOCAL statement_timeout = '${DAY_STATEMENT_TIMEOUT}'`));
    const start = `${day}T00:00:00Z`;
    const counted = await tx.execute<{ clicks: number }>(sql`
      WITH removed AS (
        DELETE FROM clicks
         WHERE clicked_at >= ${start}::timestamptz
           AND clicked_at < ${start}::timestamptz + interval '1 day'
        RETURNING link_id, referrer_host, country, device_type, browser, os, visitor_hash
      ),
      stats AS (
        INSERT INTO link_daily_stats (link_id, day, clicks, unique_visitors)
        SELECT link_id, ${day}::date, count(*), count(DISTINCT visitor_hash)
          FROM removed
         GROUP BY link_id
        ON CONFLICT (link_id, day) DO UPDATE
          SET clicks = link_daily_stats.clicks + excluded.clicks,
              unique_visitors = link_daily_stats.unique_visitors + excluded.unique_visitors
      ),
      breakdowns AS (
        INSERT INTO link_daily_breakdowns (link_id, day, dimension, value, clicks)
        SELECT removed.link_id, ${day}::date, dimension.name, dimension.value, count(*)
          FROM removed
         CROSS JOIN LATERAL (VALUES
           ('referrer'::stat_dimension, coalesce(removed.referrer_host, '')),
           ('country'::stat_dimension, coalesce(removed.country, '')),
           ('device_type'::stat_dimension, removed.device_type::text),
           ('browser'::stat_dimension, coalesce(removed.browser, '')),
           ('os'::stat_dimension, coalesce(removed.os, ''))
         ) AS dimension (name, value)
         GROUP BY removed.link_id, dimension.name, dimension.value
        ON CONFLICT (link_id, day, dimension, value) DO UPDATE
          SET clicks = link_daily_breakdowns.clicks + excluded.clicks
      )
      SELECT count(*)::integer AS clicks FROM removed
    `);
    return counted.rows[0]?.clicks ?? 0;
  });
}
