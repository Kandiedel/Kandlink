import { sql } from 'drizzle-orm';

import type { Database } from '../client.ts';
import type {
  ClickStatisticsRepository,
  StatisticsDimension,
  StatisticsScope,
  StatisticsWindow,
  TopLink,
} from '@kandlink/core';
import type { SQL } from 'drizzle-orm';

const dayPattern = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Statistics of one link, or of all links of a user, from raw clicks and, for whole days,
 * from the daily aggregates of days whose raw clicks were removed. All reads of a call share
 * one snapshot (`REPEATABLE READ`), so a day that the aggregation job moves in the meantime
 * is counted exactly once.
 */
export function createClickStatisticsRepository(db: Database): ClickStatisticsRepository {
  return {
    async topLinks(userId, window, limit) {
      checkWindow(window);
      const raw = rawCondition({ userId }, window);
      const withAggregates = window.unit === 'day';
      const aggregated = aggregateCondition({ userId }, window);
      return db.transaction(
        async (tx) => {
          const rows = await tx.execute<{
            id: string;
            code: string;
            title: string | null;
            clicks: number;
          }>(sql`
            SELECT links.id, links.code, links.title, counted.clicks
              FROM (
                SELECT link_id, sum(clicks)::integer AS clicks FROM (
                  SELECT link_id, count(*) AS clicks FROM clicks WHERE ${raw} GROUP BY link_id
                  ${
                    withAggregates
                      ? sql`UNION ALL
                  SELECT link_id, clicks FROM link_daily_stats WHERE ${aggregated}`
                      : sql``
                  }
                ) AS parts
                GROUP BY link_id
              ) AS counted
              JOIN links ON links.id = counted.link_id AND links.user_id = ${userId}
             WHERE counted.clicks > 0
             ORDER BY counted.clicks DESC, links.code
             LIMIT ${limit}
          `);
          return rows.rows satisfies readonly TopLink[];
        },
        { isolationLevel: 'repeatable read', accessMode: 'read only' },
      );
    },

    async read(scope, window) {
      checkWindow(window);
      const raw = rawCondition(scope, window);
      const withAggregates = window.unit === 'day';
      const aggregated = aggregateCondition(scope, window);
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

function checkWindow(window: StatisticsWindow): void {
  if (window.unit === 'day' && window.sinceDay !== null && !dayPattern.test(window.sinceDay)) {
    throw new RangeError(`sinceDay must be YYYY-MM-DD, got ${window.sinceDay}`);
  }
}

/** The links of the scope; a user scope covers exactly the user's own links. */
function scopeCondition(scope: StatisticsScope): SQL {
  return 'linkId' in scope
    ? sql`link_id = ${scope.linkId}`
    : sql`link_id IN (SELECT id FROM links WHERE user_id = ${scope.userId})`;
}

function rawCondition(scope: StatisticsScope, window: StatisticsWindow): SQL {
  const owned = scopeCondition(scope);
  if (window.unit === 'hour') {
    return sql`${owned} AND clicked_at >= ${window.since.toISOString()}::timestamptz`;
  }
  return window.sinceDay === null
    ? owned
    : sql`${owned} AND clicked_at >= ${`${window.sinceDay}T00:00:00Z`}::timestamptz`;
}

function aggregateCondition(scope: StatisticsScope, window: StatisticsWindow): SQL {
  const owned = scopeCondition(scope);
  return window.unit === 'day' && window.sinceDay !== null
    ? sql`${owned} AND day >= ${window.sinceDay}::date`
    : owned;
}
