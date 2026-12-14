import { and, desc, eq, sql } from 'drizzle-orm';

import { links, retiredCodes } from '../schema/index.ts';

import type { Database } from '../client.ts';
import type { LinkRepository } from '@kandlink/core';

/**
 * Key space of the advisory locks on short codes (the first argument of the two-key
 * `pg_advisory_xact_lock`), so they never meet other locks of the application.
 */
const CODE_LOCK_SPACE = 1_131_311_701;

const linkColumns = {
  id: links.id,
  userId: links.userId,
  code: links.code,
  isAlias: links.isAlias,
  targetUrl: links.targetUrl,
  title: links.title,
  status: links.status,
  expiresAt: links.expiresAt,
  createdAt: links.createdAt,
  updatedAt: links.updatedAt,
};

/** PostgreSQL implementation of the link services' storage (see `LinkRepository`). */
export function createLinkRepository(db: Database): LinkRepository {
  return {
    async create(link) {
      return db.transaction(async (tx) => {
        // Creating and deleting a link lock its code, so a code that is being retired by a
        // concurrent deletion cannot slip into a new link between the two checks below.
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(${CODE_LOCK_SPACE}, hashtext(${link.code}))`,
        );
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

    listOwned(userId, { limit }) {
      return db
        .select(linkColumns)
        .from(links)
        .where(eq(links.userId, userId))
        .orderBy(desc(links.createdAt), desc(links.id))
        .limit(limit);
    },

    async updateOwned(userId, id, changes) {
      const [row] = await db
        .update(links)
        .set({ ...changes, updatedAt: new Date() })
        .where(and(eq(links.id, id), eq(links.userId, userId)))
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
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(${CODE_LOCK_SPACE}, hashtext(${owned.code}))`,
        );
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
