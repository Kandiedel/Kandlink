import { escapeLikePattern, hostSuffixes } from '@kandlink/core';
import { asc, count, eq, ilike, inArray, or, sql } from 'drizzle-orm';

import { blockedDomains, users } from '../schema/index.ts';

import type { Database } from '../client.ts';
import type {
  BlockedDomainLookup,
  BlockedDomainRepository,
  BlockedDomainSource,
} from '@kandlink/core';
import type { SQL } from 'drizzle-orm';

/**
 * Whether the target of the link in the surrounding query (`links`) leads to a blocked
 * domain: one of `configured` (`LINK_BLOCKED_DOMAINS`) or one an admin listed, or a
 * subdomain of either. The host is cut from the stored address, which the `URL` parser
 * wrote (`https://host[:port]/…`, lower case); each domain above it is looked up in the
 * unique index of `blocked_domains`. Written with table names: inside a subquery, drizzle
 * leaves columns unqualified.
 */
export function targetBlockedSql(configured: readonly string[]): SQL<boolean> {
  const suffix = sql`array_to_string(host.labels[position:], '.')`;
  const inConfigured =
    configured.length === 0
      ? sql`false`
      : sql`${suffix} IN (${sql.join(
          configured.map((domain) => sql`${domain}`),
          sql`, `,
        )})`;
  return sql<boolean>`EXISTS (
    SELECT 1
    FROM (
      SELECT string_to_array(
        rtrim(substring(links.target_url FROM '^https?://([^/:?#]+)'), '.'),
        '.'
      ) AS labels
    ) AS host,
    generate_subscripts(host.labels, 1) AS position
    WHERE ${inConfigured}
      OR EXISTS (SELECT 1 FROM blocked_domains WHERE blocked_domains.domain = ${suffix})
  )`;
}

/** PostgreSQL implementation of the admins' list (see `BlockedDomainRepository`). */
export function createBlockedDomainRepository(db: Database): BlockedDomainRepository {
  function select() {
    return db
      .select({
        id: blockedDomains.id,
        domain: blockedDomains.domain,
        reason: blockedDomains.reason,
        note: blockedDomains.note,
        createdAt: blockedDomains.createdAt,
        createdByUsername: users.username,
      })
      .from(blockedDomains)
      .leftJoin(users, eq(users.id, blockedDomains.createdBy));
  }

  return {
    async list({ search, limit, offset }) {
      const where =
        search === null
          ? undefined
          : or(
              ilike(blockedDomains.domain, `%${escapeLikePattern(search)}%`),
              inArray(blockedDomains.domain, hostSuffixes(search)),
            );
      const [rows, [total]] = await Promise.all([
        select()
          .where(where)
          .orderBy(asc(sql`${blockedDomains.domain} COLLATE "C"`))
          .limit(limit)
          .offset(offset),
        db.select({ value: count() }).from(blockedDomains).where(where),
      ]);
      return { domains: rows, total: total?.value ?? 0 };
    },

    async add({ domain, reason, note, createdBy, at }, maxEntries) {
      return db.transaction(async (tx) => {
        // Two admins adding at once could both pass the count below otherwise.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('blocked_domains:add'))`);
        const [listed] = await tx
          .select({ id: blockedDomains.id })
          .from(blockedDomains)
          .where(eq(blockedDomains.domain, domain));
        if (listed !== undefined) {
          return 'exists';
        }
        const [entries] = await tx.select({ value: count() }).from(blockedDomains);
        if ((entries?.value ?? 0) >= maxEntries) {
          return 'full';
        }
        await tx.insert(blockedDomains).values({ domain, reason, note, createdBy, createdAt: at });
        return 'added';
      });
    },

    async find(id) {
      const [entry] = await select().where(eq(blockedDomains.id, id));
      return entry ?? null;
    },

    async remove(id) {
      const [removed] = await db
        .delete(blockedDomains)
        .where(eq(blockedDomains.id, id))
        .returning();
      if (removed === undefined) {
        return null;
      }
      const { createdBy, ...entry } = removed;
      const [creator] =
        createdBy === null
          ? []
          : await db
              .select({ username: users.username })
              .from(users)
              .where(eq(users.id, createdBy));
      return { ...entry, createdByUsername: creator?.username ?? null };
    },
  };
}

/**
 * Asks whether an admin listed a host name or a domain above it. Reads only the `domain`
 * column, the one the API role may read (see `provisionApiRole`).
 */
export function createBlockedDomainLookup(db: Database): BlockedDomainLookup {
  return {
    async isListed(hostname) {
      const [row] = await db
        .select({ domain: blockedDomains.domain })
        .from(blockedDomains)
        .where(inArray(blockedDomains.domain, hostSuffixes(hostname)))
        .limit(1);
      return row !== undefined;
    },
  };
}

/**
 * Every listed domain, for the redirect service, which keeps them in memory. Reads only the
 * `domain` column, the one the redirect role may read (see `provisionRedirectRole`).
 */
export function createBlockedDomainSource(db: Database): BlockedDomainSource {
  return {
    async domains() {
      const rows = await db.select({ domain: blockedDomains.domain }).from(blockedDomains);
      return rows.map((row) => row.domain);
    },
  };
}
