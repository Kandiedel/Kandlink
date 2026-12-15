import { and, desc, eq, isNull, lt, or, sql } from 'drizzle-orm';

import { apiKeys, users } from '../schema/index.ts';

import type { Database } from '../client.ts';
import type { ApiKey, ApiKeyAuthRepository, ApiKeyRepository } from '@kandlink/core';

const UNIQUE_VIOLATION = '23505';

/** Every column but the digest: nothing outside this file ever reads it back. */
export const apiKeyColumns = {
  id: apiKeys.id,
  userId: apiKeys.userId,
  name: apiKeys.name,
  prefix: apiKeys.prefix,
  scopes: apiKeys.scopes,
  lastUsedAt: apiKeys.lastUsedAt,
  createdAt: apiKeys.createdAt,
  revokedAt: apiKeys.revokedAt,
};

/** PostgreSQL implementation of the API key storage (see `ApiKeyRepository`). */
export function createApiKeyRepository(db: Database): ApiKeyRepository {
  return {
    async create(key, maxActive) {
      try {
        return await db.transaction(async (tx) => {
          // Parallel creations of one account wait here, so the count below stays true.
          await tx
            .select({ id: users.id })
            .from(users)
            .where(eq(users.id, key.userId))
            .for('update');
          const [counted] = await tx
            .select({ active: sql<number>`count(*)::integer` })
            .from(apiKeys)
            .where(and(eq(apiKeys.userId, key.userId), isNull(apiKeys.revokedAt)));
          if ((counted?.active ?? 0) >= maxActive) {
            return { created: false, reason: 'limitReached' } as const;
          }
          const [row] = await tx
            .insert(apiKeys)
            .values({ ...key, scopes: [...key.scopes] })
            .returning(apiKeyColumns);
          if (row === undefined) {
            throw new Error('Inserting an API key returned no row');
          }
          return { created: true, key: row satisfies ApiKey } as const;
        });
      } catch (error) {
        if (violates(error, 'api_keys_prefix_unique')) {
          return { created: false, reason: 'prefixTaken' } as const;
        }
        throw error;
      }
    },

    async listActive(userId) {
      return db
        .select(apiKeyColumns)
        .from(apiKeys)
        .where(and(eq(apiKeys.userId, userId), isNull(apiKeys.revokedAt)))
        .orderBy(desc(apiKeys.createdAt), desc(apiKeys.id));
    },

    async revokeOwned(userId, id, now) {
      const revoked = await db
        .update(apiKeys)
        .set({ revokedAt: now })
        .where(and(eq(apiKeys.id, id), eq(apiKeys.userId, userId), isNull(apiKeys.revokedAt)))
        .returning({ id: apiKeys.id });
      return revoked.length > 0;
    },
  };
}

/** Finds the driver error (Drizzle wraps it) and checks its constraint. */
function violates(error: unknown, constraint: string): boolean {
  for (let current: unknown = error; current instanceof Error; current = current.cause) {
    if (
      'code' in current &&
      current.code === UNIQUE_VIOLATION &&
      'constraint' in current &&
      current.constraint === constraint
    ) {
      return true;
    }
  }
  return false;
}

/**
 * The API's view of the key table: a lookup by digest and the time of last use. Reads only
 * the columns the API role may read (see `provisionApiRole`).
 */
export function createApiKeyAuthRepository(db: Database): ApiKeyAuthRepository {
  return {
    async findActiveByDigest(digest) {
      const [row] = await db
        .select({
          id: apiKeys.id,
          scopes: apiKeys.scopes,
          lastUsedAt: apiKeys.lastUsedAt,
          userId: users.id,
          email: users.email,
          username: users.username,
          role: users.role,
          emailVerifiedAt: users.emailVerifiedAt,
        })
        .from(apiKeys)
        .innerJoin(users, eq(users.id, apiKeys.userId))
        .where(and(eq(apiKeys.keyHash, digest), isNull(apiKeys.revokedAt)));
      if (row === undefined) {
        return null;
      }
      const { id, scopes, lastUsedAt, userId, ...user } = row;
      return { id, scopes, lastUsedAt, user: { id: userId, ...user } };
    },

    async touch(id, now, notBefore) {
      await db
        .update(apiKeys)
        .set({ lastUsedAt: now })
        .where(
          and(
            eq(apiKeys.id, id),
            or(isNull(apiKeys.lastUsedAt), lt(apiKeys.lastUsedAt, notBefore)),
          ),
        );
    },
  };
}
