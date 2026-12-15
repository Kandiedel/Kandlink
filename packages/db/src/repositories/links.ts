import { escapeLikePattern } from '@kandlink/core';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lte,
  not,
  or,
  sql,
} from 'drizzle-orm';

import { clicks, linkDailyStats, links, retiredCodes } from '../schema/index.ts';
import { targetBlockedSql } from './blocked-domains.ts';
import { lockCode } from './code-locks.ts';

import type { Database } from '../client.ts';
import type { LinkRepository, OwnedLinkPageQuery } from '@kandlink/core';
import type { SQL } from 'drizzle-orm';

/** The columns of a link, and whether its target is blocked (see `targetBlockedSql`). */
export function linkColumnsWith(configuredBlockedDomains: readonly string[]) {
  return {
    ...storedLinkColumns,
    targetBlocked: targetBlockedSql(configuredBlockedDomains),
  };
}

const storedLinkColumns = {
  id: links.id,
  userId: links.userId,
  code: links.code,
  isAlias: links.isAlias,
  targetUrl: links.targetUrl,
  title: links.title,
  status: links.status,
  expiresAt: links.expiresAt,
  blockedAt: links.blockedAt,
  blockReason: links.blockReason,
  createdAt: links.createdAt,
  updatedAt: links.updatedAt,
};

export interface LinkRepositoryOptions {
  /** `LINK_BLOCKED_DOMAINS`, for `targetBlocked`; the listed domains come from the table. */
  readonly configuredBlockedDomains?: readonly string[];
}

/** PostgreSQL implementation of the link services' storage (see `LinkRepository`). */
export function createLinkRepository(
  db: Database,
  { configuredBlockedDomains = [] }: LinkRepositoryOptions = {},
): LinkRepository {
  const linkColumns = linkColumnsWith(configuredBlockedDomains);
  const targetBlocked = linkColumns.targetBlocked;
  return {
    async create(link) {
      return db.transaction(async (tx) => {
        // Creating and deleting a link lock its code, so a code that is being retired by a
        // concurrent deletion cannot slip into a new link between the two checks below.
        await tx.execute(lockCode(link.code));
        const retired = await tx
          .select({ code: retiredCodes.code })
          .from(retiredCodes)
          .where(eq(retiredCodes.code, link.code));
        if (retired.length > 0) {
          return { created: false };
        }
        // A taken code is not an error here: the caller picks another one.
        const [row] = await tx
          .insert(links)
          .values(link)
          .onConflictDoNothing({ target: links.code })
          .returning(linkColumns);
        return row === undefined ? { created: false } : { created: true, link: row };
      });
    },

    async findOwned(userId, id) {
      const [row] = await db
        .select(linkColumns)
        .from(links)
        .where(and(eq(links.id, id), eq(links.userId, userId)));
      return row ?? null;
    },

    async pageOwned(userId, query) {
      const where = and(eq(links.userId, userId), ...listConditions(query, targetBlocked));
      // Raw clicks plus the daily aggregates of days whose raw clicks were removed.
      // Written out with table names: inside a subquery, drizzle leaves columns unqualified,
      // and a bare "id" would mean the clicks' own ID.
      const totalClicks = sql<number>`(
        (SELECT count(*) FROM clicks WHERE clicks.link_id = links.id)
        + (SELECT coalesce(sum(link_daily_stats.clicks), 0) FROM link_daily_stats
            WHERE link_daily_stats.link_id = links.id)
      )::integer`;
      const order: Record<OwnedLinkPageQuery['sort'], SQL[]> = {
        newest: [desc(links.createdAt), desc(links.id)],
        oldest: [asc(links.createdAt), asc(links.id)],
        clicks: [desc(totalClicks), desc(links.createdAt), desc(links.id)],
        // Case-insensitive A–Z with a stable tie-break between `Abc` and `abc`.
        code: [asc(sql`lower(${links.code})`), asc(sql`${links.code} COLLATE "C"`)],
      };
      const [counted, rows] = await Promise.all([
        db
          .select({ total: sql<number>`count(*)::integer` })
          .from(links)
          .where(where),
        db
          .select({ ...linkColumns, clicks: totalClicks })
          .from(links)
          .where(where)
          .orderBy(...order[query.sort])
          .limit(query.limit)
          .offset(query.offset),
      ]);
      const daily = await dailyClicksOf(
        db,
        rows.map((row) => row.id),
        query.trendSince,
      );
      return {
        total: counted[0]?.total ?? 0,
        links: rows.map((row) => ({ ...row, dailyClicks: daily.get(row.id) ?? [] })),
      };
    },

    async updateOwned(userId, id, changes) {
      const [row] = await db
        .update(links)
        .set({ ...changes, updatedAt: new Date() })
        // Only admins change a blocked link (see `createLinkModerationRepository`).
        .where(and(eq(links.id, id), eq(links.userId, userId), isNull(links.blockedAt)))
        .returning(linkColumns);
      return row ?? null;
    },

    async deleteOwned(userId, id) {
      return db.transaction(async (tx) => {
        const [owned] = await tx
          .select({ code: links.code })
          .from(links)
          .where(and(eq(links.id, id), eq(links.userId, userId)));
        if (owned === undefined) {
          return false;
        }
        await tx.execute(lockCode(owned.code));
        // Clicks and aggregates go with the link (ON DELETE CASCADE).
        const deleted = await tx
          .delete(links)
          .where(and(eq(links.id, id), eq(links.userId, userId)))
          .returning({ code: links.code });
        if (deleted.length === 0) {
          return false;
        }
        await tx.insert(retiredCodes).values({ code: owned.code }).onConflictDoNothing();
        return true;
      });
    },
  };
}

/** Search and state filter of the dashboard list; the same rules as `linkState`. */
function listConditions(
  { search, state, now }: OwnedLinkPageQuery,
  targetBlocked: SQL<boolean>,
): SQL[] {
  const conditions: SQL[] = [];
  if (search !== null) {
    const pattern = `%${escapeLikePattern(search)}%`;
    const matches = or(
      ilike(links.code, pattern),
      ilike(links.targetUrl, pattern),
      ilike(links.title, pattern),
    );
    if (matches !== undefined) {
      conditions.push(matches);
    }
  }
  const notExpired = or(isNull(links.expiresAt), gt(links.expiresAt, now));
  const notBlocked = and(isNull(links.blockedAt), not(targetBlocked));
  const filters: Record<OwnedLinkPageQuery['state'], SQL | undefined> = {
    all: undefined,
    active: and(notBlocked, eq(links.status, 'active'), notExpired),
    expired: and(notBlocked, eq(links.status, 'active'), lte(links.expiresAt, now)),
    disabled: and(notBlocked, eq(links.status, 'disabled')),
    blocked: or(isNotNull(links.blockedAt), targetBlocked),
  };
  const filter = filters[state];
  if (filter !== undefined) {
    conditions.push(filter);
  }
  return conditions;
}

/** Clicks per link and UTC day since `since`, from raw clicks and daily aggregates. */
async function dailyClicksOf(
  db: Database,
  linkIds: readonly string[],
  since: Date,
): Promise<Map<string, { day: string; clicks: number }[]>> {
  const result = new Map<string, { day: string; clicks: number }[]>();
  if (linkIds.length === 0) {
    return result;
  }
  const sinceDay = since.toISOString().slice(0, 10);
  const day = sql<string>`to_char(${clicks.clickedAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`;
  const [raw, aggregated] = await Promise.all([
    db
      .select({ linkId: clicks.linkId, day, clicks: sql<number>`count(*)::integer` })
      .from(clicks)
      .where(and(inArray(clicks.linkId, [...linkIds]), gte(clicks.clickedAt, since)))
      .groupBy(clicks.linkId, day),
    db
      .select({
        linkId: linkDailyStats.linkId,
        day: linkDailyStats.day,
        clicks: linkDailyStats.clicks,
      })
      .from(linkDailyStats)
      .where(and(inArray(linkDailyStats.linkId, [...linkIds]), gte(linkDailyStats.day, sinceDay))),
  ]);
  for (const row of [...raw, ...aggregated]) {
    const days = result.get(row.linkId) ?? [];
    const existing = days.find((entry) => entry.day === row.day);
    if (existing === undefined) {
      days.push({ day: row.day, clicks: row.clicks });
    } else {
      existing.clicks += row.clicks;
    }
    result.set(row.linkId, days);
  }
  return result;
}
