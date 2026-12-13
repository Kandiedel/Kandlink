import { and, eq, gt, isNull, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';

import { sessions, userTokens, users } from '../schema/index.ts';

import type { Database } from '../client.ts';
import type { UserTokenRepository } from '@kandlink/core';

const userIdRow = z.object({ id: z.string() });

/** PostgreSQL implementation of the email tokens (see `UserTokenRepository`). */
export function createUserTokenRepository(db: Database): UserTokenRepository {
  return {
    async issue(token) {
      await db.transaction(async (tx) => {
        // Open tokens from other mails of the same purpose stop working.
        await tx
          .delete(userTokens)
          .where(
            and(
              eq(userTokens.userId, token.userId),
              eq(userTokens.purpose, token.purpose),
              isNull(userTokens.usedAt),
              or(isNull(userTokens.mailId), ne(userTokens.mailId, token.mailId)),
            ),
          );
        await tx.insert(userTokens).values(token);
      });
    },

    async isTokenOpen(tokenHash, purpose, now) {
      // The same conditions as `verifyEmail` and `resetPassword`, without the update.
      const rows = await db
        .select({ userId: userTokens.userId })
        .from(userTokens)
        .where(
          and(
            eq(userTokens.tokenHash, tokenHash),
            eq(userTokens.purpose, purpose),
            isNull(userTokens.usedAt),
            gt(userTokens.expiresAt, now),
          ),
        )
        .limit(1);
      return rows.length > 0;
    },

    async verifyEmail(tokenHash, now) {
      // One statement, so the token is used, the others are removed and the address is
      // confirmed together or not at all. The row lock of the UPDATE makes a second,
      // concurrent use of the same token find it used.
      const result = await db.execute(sql`
        WITH consumed AS (
          UPDATE ${userTokens}
             SET used_at = ${now}
           WHERE token_hash = ${tokenHash}
             AND purpose = 'email_verification'
             AND used_at IS NULL
             AND expires_at > ${now}
          RETURNING user_id
        ), others AS (
          DELETE FROM ${userTokens} AS other
           USING consumed
           WHERE other.user_id = consumed.user_id
             AND other.purpose = 'email_verification'
             AND other.token_hash <> ${tokenHash}
        )
        UPDATE ${users}
           SET email_verified_at = COALESCE(${users.emailVerifiedAt}, ${now})
          FROM consumed
         WHERE ${users.id} = consumed.user_id
        RETURNING ${users.id} AS id`);
      const [row] = result.rows;
      return row === undefined ? null : userIdRow.parse(row).id;
    },

    async resetPassword(tokenHash, passwordHash, now) {
      // One statement, like `verifyEmail`: the token is used, the password replaced, the
      // address confirmed and every session ended together or not at all. Confirmation
      // links are removed too, since the address is confirmed now.
      const result = await db.execute(sql`
        WITH consumed AS (
          UPDATE ${userTokens}
             SET used_at = ${now}
           WHERE token_hash = ${tokenHash}
             AND purpose = 'password_reset'
             AND used_at IS NULL
             AND expires_at > ${now}
          RETURNING user_id
        ), others AS (
          DELETE FROM ${userTokens} AS other
           USING consumed
           WHERE other.user_id = consumed.user_id
             AND other.purpose IN ('password_reset', 'email_verification')
             AND other.token_hash <> ${tokenHash}
        ), ended AS (
          DELETE FROM ${sessions}
           USING consumed
           WHERE ${sessions.userId} = consumed.user_id
        )
        UPDATE ${users}
           SET password_hash = ${passwordHash},
               email_verified_at = COALESCE(${users.emailVerifiedAt}, ${now}),
               updated_at = ${now}
          FROM consumed
         WHERE ${users.id} = consumed.user_id
        RETURNING ${users.id} AS id`);
      const [row] = result.rows;
      return row === undefined ? null : userIdRow.parse(row).id;
    },
  };
}
