import { and, desc, eq, gt, ne } from 'drizzle-orm';

import { sessions, users } from '../schema/index.ts';

import type { Database } from '../client.ts';
import type { SessionRepository } from '@kandlink/core';

/** PostgreSQL implementation of the session service's storage. */
export function createSessionRepository(db: Database): SessionRepository {
  return {
    async create(session) {
      await db.insert(sessions).values(session);
    },

    async findWithUser(id) {
      const [row] = await db
        .select({
          session: {
            id: sessions.id,
            userId: sessions.userId,
            createdAt: sessions.createdAt,
            lastSeenAt: sessions.lastSeenAt,
            expiresAt: sessions.expiresAt,
            userAgentLabel: sessions.userAgentLabel,
          },
          user: {
            id: users.id,
            email: users.email,
            username: users.username,
            role: users.role,
            emailVerifiedAt: users.emailVerifiedAt,
          },
        })
        .from(sessions)
        .innerJoin(users, eq(users.id, sessions.userId))
        .where(eq(sessions.id, id));
      return row ?? null;
    },

    async listForUser(userId, now) {
      return db
        .select({
          id: sessions.id,
          userId: sessions.userId,
          createdAt: sessions.createdAt,
          lastSeenAt: sessions.lastSeenAt,
          expiresAt: sessions.expiresAt,
          userAgentLabel: sessions.userAgentLabel,
        })
        .from(sessions)
        .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, now)))
        .orderBy(desc(sessions.lastSeenAt));
    },

    async touch(id, lastSeenAt) {
      await db.update(sessions).set({ lastSeenAt }).where(eq(sessions.id, id));
    },

    async delete(id) {
      await db.delete(sessions).where(eq(sessions.id, id));
    },

    async deleteAllForUser(userId, except) {
      await db
        .delete(sessions)
        .where(
          except === undefined
            ? eq(sessions.userId, userId)
            : and(eq(sessions.userId, userId), ne(sessions.id, except)),
        );
    },
  };
}
