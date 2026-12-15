import { and, desc, eq, isNotNull, isNull } from 'drizzle-orm';

import { abuseReports, linkModerationEvents, links, users } from '../schema/index.ts';

import type { Database } from '../client.ts';
import type {
  Link,
  LinkBlockReason,
  LinkModerationChange,
  LinkModerationRepository,
  ModerationResult,
} from '@kandlink/core';

const linkColumns = {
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

/** PostgreSQL implementation of link moderation (see `LinkModerationRepository`). */
export function createLinkModerationRepository(db: Database): LinkModerationRepository {
  /**
   * Sets or lifts the block and records the event in one transaction; a block also resolves
   * the open reports of the link. The condition on `blocked_at` makes a second, concurrent
   * block (or unblock) change nothing.
   */
  async function setBlock(
    { linkId, adminId, note, at }: LinkModerationChange,
    reason: LinkBlockReason | null,
  ): Promise<ModerationResult> {
    const block = reason !== null;
    return db.transaction(async (tx) => {
      const [updated] = await tx
        .update(links)
        .set({ blockedAt: block ? at : null, blockReason: reason, updatedAt: at })
        .where(
          and(eq(links.id, linkId), block ? isNull(links.blockedAt) : isNotNull(links.blockedAt)),
        )
        .returning(linkColumns);
      if (updated === undefined) {
        const [exists] = await tx.select({ id: links.id }).from(links).where(eq(links.id, linkId));
        return exists === undefined ? 'notFound' : 'unchanged';
      }
      await tx.insert(linkModerationEvents).values({
        linkId,
        code: updated.code,
        adminId,
        action: block ? 'block' : 'unblock',
        reason,
        note,
        createdAt: at,
      });
      if (block) {
        await tx
          .update(abuseReports)
          .set({ status: 'resolved', resolvedAt: at, resolvedBy: adminId })
          .where(and(eq(abuseReports.linkId, linkId), eq(abuseReports.status, 'open')));
      }
      return updated satisfies Link;
    });
  }

  return {
    async findByCode(code) {
      const [row] = await db
        .select({ ...linkColumns, ownerUsername: users.username })
        .from(links)
        .innerJoin(users, eq(users.id, links.userId))
        .where(eq(links.code, code));
      if (row === undefined) {
        return null;
      }
      const { ownerUsername, ...link } = row;
      return { ...link, owner: { id: link.userId, username: ownerUsername } };
    },

    async history(linkId) {
      return db
        .select({
          id: linkModerationEvents.id,
          action: linkModerationEvents.action,
          reason: linkModerationEvents.reason,
          note: linkModerationEvents.note,
          adminUsername: users.username,
          createdAt: linkModerationEvents.createdAt,
        })
        .from(linkModerationEvents)
        .leftJoin(users, eq(users.id, linkModerationEvents.adminId))
        .where(eq(linkModerationEvents.linkId, linkId))
        .orderBy(desc(linkModerationEvents.createdAt), desc(linkModerationEvents.id));
    },

    block(blocking) {
      return setBlock(blocking, blocking.reason);
    },

    unblock(unblocking) {
      return setBlock(unblocking, null);
    },
  };
}
