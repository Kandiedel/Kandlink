import { sql } from 'drizzle-orm';

import type { Database } from '../client.ts';
import type {
  ClickStatisticsRepository,
  StatisticsDimension,
  StatisticsWindow,
} from '@kandlink/core';
import type { SQL } from 'drizzle-orm';

const dayPattern = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Statistics of one link from raw clicks and, for whole days, from the daily aggregates of
 * days whose raw clicks were removed. All reads share one snapshot (`REPEATABLE READ`), so a
 * day that the aggregation job moves in the meantime is counted exactly once.
 */
export function createClickStatisticsRepository(db: Database): ClickStatisticsRepository {
  return {
    async read(linkId, window) {
      if (window.unit === 'day' && window.sinceDay !== null && !dayPattern.test(window.sinceDay)) {
        throw new RangeError(`sinceDay must be YYYY-MM-DD, got ${window.sinceDay}`);
      }
      const raw = rawCondition(linkId, window);
      const withAggregates = window.unit === 'day';
      const aggregated = aggregateCondition(linkId, window);
      const period =
        window.unit === 'hour'
          ? sql`to_char(clicked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24')`
          : sql`to_char(clicked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD')`;

      return db.transaction(
        async (tx) => {
          const periods = await tx.execute<{ period: string; clicks: number }>(sql`
            SELECT period, sum(clicks)::integer AS clicks FROM (
              SELECT ${period} AS period, count(*) AS clicks
                FROM clicks WHERE ${raw} GROUP BY 1
              ${
                withAggregates
                  ? sql`UNION ALL
              SELECT to_char(day, 'YYYY-MM-DD'), clicks
                FROM link_daily_stats WHERE ${aggregated}`
                  : sql``
              }
            ) AS counted
            GROUP BY period
            ORDER BY period
          `);
          const visitors = await tx.execute<{ visitors: number }>(sql`
            SELECT (
              (SELECT count(*) FROM (
                SELECT DISTINCT (clicked_at AT TIME ZONE 'UTC')::date, visitor_hash
                  FROM clicks WHERE ${raw}
              ) AS daily)
              ${
                withAggregates
                  ? sql`+ (SELECT coalesce(sum(unique_visitors), 0)
                       FROM link_daily_stats WHERE ${aggregated})`
                  : sql``
              }
            )::integer AS visitors
          `);
          const breakdowns = await tx.execute<{
            dimension: StatisticsDimension;
            value: string;
            clicks: number;
          }>(sql`
            SELECT dimension, value, sum(clicks)::integer AS clicks FROM (
              SELECT dimension.name AS dimension, dimension.value, count(*) AS clicks
                FROM clicks
               CROSS JOIN LATERAL (VALUES
                 ('referrer', coalesce(clicks.referrer_host, '')),
                 ('country', coalesce(clicks.country, '')),
                 ('device_type', clicks.device_type::text),
                 ('browser', coalesce(clicks.browser, '')),
                 ('os', coalesce(clicks.os, ''))
               ) AS dimension (name, value)
               WHERE ${raw}
               GROUP BY 1, 2
              ${
                withAggregates
                  ? sql`UNION ALL
              SELECT dimension::text, value, clicks
                FROM link_daily_breakdowns WHERE ${aggregated}`
                  : sql``
              }
            ) AS counted
            GROUP BY dimension, value
          `);
          const periodRows = periods.rows;
          return {
            clicks: periodRows.reduce((sum, row) => sum + row.clicks, 0),
            uniqueVisitors: visitors.rows[0]?.visitors ?? 0,
            periods: periodRows,
            breakdowns: breakdowns.rows,
          };
        },
        { isolationLevel: 'repeatable read', accessMode: 'read only' },
      );
    },
  };
}

function rawCondition(linkId: string, window: StatisticsWindow): SQL {
  if (window.unit === 'hour') {
    return sql`link_id = ${linkId} AND clicked_at >= ${window.since.toISOString()}::timestamptz`;
  }
  return window.sinceDay === null
    ? sql`link_id = ${linkId}`
    : sql`link_id = ${linkId} AND clicked_at >= ${`${window.sinceDay}T00:00:00Z`}::timestamptz`;
}

function aggregateCondition(linkId: string, window: StatisticsWindow): SQL {
  return window.unit === 'day' && window.sinceDay !== null
    ? sql`link_id = ${linkId} AND day >= ${window.sinceDay}::date`
    : sql`link_id = ${linkId}`;
}
