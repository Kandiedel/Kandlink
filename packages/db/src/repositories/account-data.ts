import { asc, eq, sql } from 'drizzle-orm';

import { apiKeys, links, mailOutbox, retiredCodes, users } from '../schema/index.ts';
import { apiKeyColumns } from './api-keys.ts';
import { CODE_LOCK_SPACE, codeLockBucket } from './code-locks.ts';

import type { Database } from '../client.ts';
import type {
  AccountDataRepository,
  EmailChangeStage,
  ExportedLinkDay,
  StatisticsDimension,
} from '@kandlink/core';

/** Deleting a large account removes many clicks; the pool's default timeout is for requests. */
const DELETE_STATEMENT_TIMEOUT = '2min';

/** A day while its breakdowns are collected. */
interface CollectedDay extends ExportedLinkDay {
  readonly breakdowns: ExportedLinkDay['breakdowns'][number][];
}

/** PostgreSQL implementation of export and deletion of a whole account. */
export function createAccountDataRepository(db: Database): AccountDataRepository {
  return {
    async readExport(userId) {
      // One snapshot for all reads, so a day the aggregation job moves in the meantime is
      // counted exactly once (see `createClickStatisticsRepository`).
      return db.transaction(
        async (tx) => {
          const [account] = await tx
            .select({
              username: users.username,
              email: users.email,
              emailVerifiedAt: users.emailVerifiedAt,
              createdAt: users.createdAt,
            })
            .from(users)
            .where(eq(users.id, userId));
          if (account === undefined) {
            return null;
          }
          const pending = await tx.execute<{
            new_email: string;
            stage: EmailChangeStage;
            expires_at: Date | string;
          }>(sql`
            SELECT new_email, stage, expires_at FROM pending_email_changes
             WHERE user_id = ${userId} AND expires_at > now()
          `);
          const owned = await tx
            .select()
            .from(links)
            .where(eq(links.userId, userId))
            .orderBy(asc(links.createdAt), asc(links.id));
          const ownedLinks = sql`link_id IN (SELECT id FROM links WHERE user_id = ${userId})`;
          const days = await tx.execute<{
            link_id: string;
            day: string;
            clicks: number;
            unique_visitors: number;
          }>(sql`
            SELECT link_id, day, sum(clicks)::integer AS clicks,
                   sum(unique_visitors)::integer AS unique_visitors
              FROM (
                SELECT link_id, to_char(clicked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
                       count(*) AS clicks, count(DISTINCT visitor_hash) AS unique_visitors
                  FROM clicks WHERE ${ownedLinks} GROUP BY 1, 2
                UNION ALL
                SELECT link_id, to_char(day, 'YYYY-MM-DD'), clicks, unique_visitors
                  FROM link_daily_stats WHERE ${ownedLinks}
              ) AS counted
             GROUP BY link_id, day
             ORDER BY link_id, day
          `);
          const breakdowns = await tx.execute<{
            link_id: string;
            day: string;
            dimension: StatisticsDimension;
            value: string;
            clicks: number;
          }>(sql`
            SELECT link_id, day, dimension, value, sum(clicks)::integer AS clicks
              FROM (
                SELECT clicks.link_id,
                       to_char(clicks.clicked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
                       dimension.name AS dimension, dimension.value, count(*) AS clicks
                  FROM clicks
                 CROSS JOIN LATERAL (VALUES
                   ('referrer', coalesce(clicks.referrer_host, '')),
                   ('country', coalesce(clicks.country, '')),
                   ('device_type', clicks.device_type::text),
                   ('browser', coalesce(clicks.browser, '')),
                   ('os', coalesce(clicks.os, ''))
                 ) AS dimension (name, value)
                 WHERE ${ownedLinks}
                 GROUP BY 1, 2, 3, 4
                UNION ALL
                SELECT link_id, to_char(day, 'YYYY-MM-DD'), dimension::text, value, clicks
                  FROM link_daily_breakdowns WHERE ${ownedLinks}
              ) AS counted
             GROUP BY link_id, day, dimension, value
          `);

          const daysByLink = new Map<string, Map<string, CollectedDay>>();
          for (const row of days.rows) {
            const ofLink = daysByLink.get(row.link_id) ?? new Map<string, CollectedDay>();
            ofLink.set(row.day, {
              day: row.day,
              clicks: row.clicks,
              uniqueVisitors: row.unique_visitors,
              breakdowns: [],
            });
            daysByLink.set(row.link_id, ofLink);
          }
          for (const row of breakdowns.rows) {
            const day = daysByLink.get(row.link_id)?.get(row.day);
            if (day !== undefined) {
              day.breakdowns.push({
                dimension: row.dimension,
                value: row.value,
                clicks: row.clicks,
              });
            }
          }
          const keys = await tx
            .select(apiKeyColumns)
            .from(apiKeys)
            .where(eq(apiKeys.userId, userId))
            .orderBy(asc(apiKeys.createdAt), asc(apiKeys.id));
          const change = pending.rows[0];
          return {
            account,
            pendingEmailChange:
              change === undefined
                ? null
                : {
                    newEmail: change.new_email,
                    stage: change.stage,
                    expiresAt: new Date(change.expires_at),
                  },
            links: owned.map((link) => ({
              ...link,
              days: [...(daysByLink.get(link.id)?.values() ?? [])],
            })),
            apiKeys: keys,
          };
        },
        { isolationLevel: 'repeatable read', accessMode: 'read only' },
      );
    },

    async deleteAccount(userId, { locale }) {
      return db.transaction(async (tx) => {
        await tx.execute(sql.raw(`SET LOCAL statement_timeout = '${DELETE_STATEMENT_TIMEOUT}'`));
        // Locks the account first: a link created for it from now on waits, then fails on
        // the missing account, so every link the account ends up with is seen below.
        const [account] = await tx
          .select({ email: users.email })
          .from(users)
          .where(eq(users.id, userId))
          .for('update');
        if (account === undefined) {
          return null;
        }
        // The same bucket locks as creating and deleting a single link, in a fixed order:
        // no other account can take one of these codes between retiring and deleting.
        await tx.execute(sql`
          SELECT pg_advisory_xact_lock(${CODE_LOCK_SPACE}, bucket)
            FROM (
              SELECT DISTINCT ${codeLockBucket(sql`code`)} AS bucket
                FROM links WHERE user_id = ${userId}
               ORDER BY bucket
            ) AS buckets
        `);
        const owned = await tx
          .select({ code: links.code })
          .from(links)
          .where(eq(links.userId, userId));
        await tx.execute(sql`
          INSERT INTO ${retiredCodes} (code)
          SELECT code FROM links WHERE user_id = ${userId}
          ON CONFLICT DO NOTHING
        `);
        // Links, clicks, statistics, sessions, tokens, keys, a pending email change and
        // queued mails go with the account (ON DELETE CASCADE).
        await tx.delete(users).where(eq(users.id, userId));
        await tx.insert(mailOutbox).values({
          kind: 'account_deleted',
          userId: null,
          locale,
          recipient: account.email,
        });
        return { codes: owned.map(({ code }) => code) };
      });
    },
  };
}
