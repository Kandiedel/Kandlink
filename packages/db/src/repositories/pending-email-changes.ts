import { and, eq, gt, inArray, ne, sql } from 'drizzle-orm';
import { z } from 'zod';

import { pendingEmailChanges, userTokens, users } from '../schema/index.ts';

import type { Database } from '../client.ts';
import type { PendingEmailChangeRepository } from '@kandlink/core';

const UNIQUE_VIOLATION = '23505';

const changeTokenPurposes = ['email_change_old', 'email_change_new'] as const;

const stageRow = z.object({ stage: z.enum(['confirm_old', 'confirm_new']) });
const changeRow = z.object({ user_id: z.string(), new_email: z.string() });

/**
 * Which token purpose confirms which stage. A token only counts while its change is still
 * pending at that stage, for the same new address and before both expire, so a replaced or
 * cancelled change kills its links even if a token row survived.
 */
const matchesPendingChange = (purpose: (typeof changeTokenPurposes)[number], now: Date) => sql`
      t.purpose = ${purpose}
  AND t.used_at IS NULL
  AND t.expires_at > ${now}
  AND p.user_id = t.user_id
  AND p.stage = ${purpose === 'email_change_old' ? 'confirm_old' : 'confirm_new'}
  AND p.expires_at > ${now}
  AND p.new_email = t.new_email`;

/** PostgreSQL implementation of pending email changes (see `PendingEmailChangeRepository`). */
export function createPendingEmailChangeRepository(db: Database): PendingEmailChangeRepository {
  return {
    async start(change) {
      await db.transaction(async (tx) => {
        await tx
          .delete(userTokens)
          .where(
            and(
              eq(userTokens.userId, change.userId),
              inArray(userTokens.purpose, changeTokenPurposes),
            ),
          );
        await tx
          .insert(pendingEmailChanges)
          .values(change)
          .onConflictDoUpdate({
            target: pendingEmailChanges.userId,
            set: {
              newEmail: change.newEmail,
              stage: change.stage,
              expiresAt: change.expiresAt,
              createdAt: sql`now()`,
            },
          });
      });
    },

    async find(userId, now) {
      const [row] = await db
        .select({
          userId: pendingEmailChanges.userId,
          newEmail: pendingEmailChanges.newEmail,
          stage: pendingEmailChanges.stage,
          expiresAt: pendingEmailChanges.expiresAt,
        })
        .from(pendingEmailChanges)
        .where(and(eq(pendingEmailChanges.userId, userId), gt(pendingEmailChanges.expiresAt, now)));
      return row ?? null;
    },

    async cancel(userId) {
      await db.transaction(async (tx) => {
        await tx
          .delete(userTokens)
          .where(
            and(eq(userTokens.userId, userId), inArray(userTokens.purpose, changeTokenPurposes)),
          );
        await tx.delete(pendingEmailChanges).where(eq(pendingEmailChanges.userId, userId));
      });
    },

    async openStage(tokenHash, now) {
      // The same conditions as `confirmOld` and `complete`, without the update.
      const result = await db.execute(sql`
        SELECT p.stage
          FROM ${userTokens} AS t, ${pendingEmailChanges} AS p
         WHERE t.token_hash = ${tokenHash}
           AND ((${matchesPendingChange('email_change_old', now)})
             OR (${matchesPendingChange('email_change_new', now)}))
         LIMIT 1`);
      const [row] = result.rows;
      return row === undefined ? null : stageRow.parse(row).stage;
    },

    async confirmOld(tokenHash, now, expiresAt) {
      // One statement, like the other token uses: the row lock of the UPDATE makes a second,
      // concurrent use of the same token find it used.
      const result = await db.execute(sql`
        WITH consumed AS (
          UPDATE ${userTokens} AS t
             SET used_at = ${now}
            FROM ${pendingEmailChanges} AS p
           WHERE t.token_hash = ${tokenHash}
             AND ${matchesPendingChange('email_change_old', now)}
          RETURNING t.user_id
        ), others AS (
          DELETE FROM ${userTokens} AS other
           USING consumed
           WHERE other.user_id = consumed.user_id
             AND other.purpose = 'email_change_old'
             AND other.token_hash <> ${tokenHash}
        )
        UPDATE ${pendingEmailChanges} AS p
           SET stage = 'confirm_new', expires_at = ${expiresAt}
          FROM consumed
         WHERE p.user_id = consumed.user_id
        RETURNING p.user_id, p.new_email`);
      const [row] = result.rows;
      if (row === undefined) {
        return null;
      }
      const parsed = changeRow.parse(row);
      return { userId: parsed.user_id, newEmail: parsed.new_email };
    },

    async complete(tokenHash, now) {
      return db.transaction(async (tx) => {
        const consumed = await tx.execute(sql`
          UPDATE ${userTokens} AS t
             SET used_at = ${now}
            FROM ${pendingEmailChanges} AS p
           WHERE t.token_hash = ${tokenHash}
             AND ${matchesPendingChange('email_change_new', now)}
          RETURNING t.user_id, t.new_email`);
        const [row] = consumed.rows;
        if (row === undefined) {
          return null;
        }
        const { user_id: userId, new_email: newEmail } = changeRow.parse(row);
        const [previous] = await tx
          .select({ email: users.email })
          .from(users)
          .where(eq(users.id, userId))
          .for('update');
        if (previous === undefined) {
          return null;
        }
        const dropChange = async () => {
          await tx
            .delete(userTokens)
            .where(
              and(eq(userTokens.userId, userId), inArray(userTokens.purpose, changeTokenPurposes)),
            );
          await tx.delete(pendingEmailChanges).where(eq(pendingEmailChanges.userId, userId));
        };
        try {
          // A savepoint: a unique violation must not abort the whole transaction.
          await tx.transaction(async (savepoint) => {
            await savepoint
              .update(users)
              .set({ email: newEmail, emailVerifiedAt: now })
              .where(eq(users.id, userId));
          });
        } catch (error) {
          if (!isUniqueViolation(error)) {
            throw error;
          }
          await dropChange();
          return { outcome: 'taken', userId } as const;
        }
        // Confirmation, reset and change links went to the old address or belong to this
        // change: none of them may work any more.
        await tx
          .delete(userTokens)
          .where(and(eq(userTokens.userId, userId), ne(userTokens.tokenHash, tokenHash)));
        await tx.delete(pendingEmailChanges).where(eq(pendingEmailChanges.userId, userId));
        return { outcome: 'changed', userId, previousEmail: previous.email, newEmail } as const;
      });
    },
  };
}

function isUniqueViolation(error: unknown): boolean {
  for (let current: unknown = error; current instanceof Error; current = current.cause) {
    if ('code' in current && current.code === UNIQUE_VIOLATION) {
      return true;
    }
  }
  return false;
}
