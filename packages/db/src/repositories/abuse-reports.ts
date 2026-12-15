import { and, count, desc, eq, getTableColumns, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import { abuseReports, links, users } from '../schema/index.ts';

import type { Database } from '../client.ts';
import type { AbuseReport, AbuseReportRepository } from '@kandlink/core';

/** PostgreSQL implementation of abuse reports (see `AbuseReportRepository`). */
export function createAbuseReportRepository(db: Database): AbuseReportRepository {
  const resolver = alias(users, 'resolver');
  const { resolvedBy: _resolvedBy, ...reportColumns } = getTableColumns(abuseReports);

  function select() {
    return db
      .select({
        ...reportColumns,
        resolvedByUsername: resolver.username,
        linkBlockedAt: links.blockedAt,
        linkExists: sql<boolean>`${links.id} IS NOT NULL`,
      })
      .from(abuseReports)
      .leftJoin(links, eq(links.id, abuseReports.linkId))
      .leftJoin(resolver, eq(resolver.id, abuseReports.resolvedBy));
  }

  function toReport({
    linkBlockedAt,
    linkExists,
    ...row
  }: Awaited<ReturnType<typeof select>>[number]): AbuseReport {
    return { ...row, linkBlocked: linkExists ? linkBlockedAt !== null : null };
  }

  return {
    async add({ code, category, description, at }) {
      return db.transaction(async (tx) => {
        // The key share lock keeps the link from being deleted until the report is stored.
        const [link] = await tx
          .select({ id: links.id })
          .from(links)
          .where(eq(links.code, code))
          .for('key share');
        if (link === undefined) {
          return null;
        }
        const [row] = await tx
          .insert(abuseReports)
          .values({ linkId: link.id, code, category, description, createdAt: at })
          .returning({ id: abuseReports.id });
        return row ?? null;
      });
    },

    async find(id) {
      const [row] = await select().where(eq(abuseReports.id, id));
      return row === undefined ? null : toReport(row);
    },

    async list({ status, limit, offset }) {
      const [rows, [total]] = await Promise.all([
        select()
          .where(eq(abuseReports.status, status))
          .orderBy(desc(abuseReports.createdAt), desc(abuseReports.id))
          .limit(limit)
          .offset(offset),
        db.select({ value: count() }).from(abuseReports).where(eq(abuseReports.status, status)),
      ]);
      return { reports: rows.map(toReport), total: total?.value ?? 0 };
    },

    async resolve({ id, adminId, at }) {
      const [updated] = await db
        .update(abuseReports)
        .set({ status: 'resolved', resolvedAt: at, resolvedBy: adminId })
        .where(and(eq(abuseReports.id, id), eq(abuseReports.status, 'open')))
        .returning({ id: abuseReports.id });
      if (updated !== undefined) {
        return 'resolved';
      }
      const [exists] = await db
        .select({ id: abuseReports.id })
        .from(abuseReports)
        .where(eq(abuseReports.id, id));
      return exists === undefined ? 'notFound' : 'unchanged';
    },
  };
}
