import { sql } from 'drizzle-orm';

import type { Database } from '../client.ts';
import type { Cleanup } from '@kandlink/core';
import type { SQL } from 'drizzle-orm';

/** Rows per statement: small enough that no table is locked for long. */
const defaultBatchSize = 1000;

export interface CleanupOptions {
  readonly batchSize?: number;
}

/**
 * PostgreSQL implementation of the cleanup (see `Cleanup`). Every statement picks its rows
 * with `FOR UPDATE SKIP LOCKED`, so a row in use by a request, or by another run of the job,
 * is left for later instead of waited for; and it checks the condition again when it
 * deletes, so a row that became valid in the meantime (a restarted email change) stays.
 */
export function createCleanup(
  db: Database,
  { batchSize = defaultBatchSize }: CleanupOptions = {},
): Cleanup {
  /**
   * Runs a batch statement until it deletes fewer rows than a batch. Answers the sum of
   * `deleted` and of `alsoDeleted`, rows that went with them (0 when the statement has none).
   */
  async function inBatches(batch: () => SQL): Promise<{ deleted: number; alsoDeleted: number }> {
    const total = { deleted: 0, alsoDeleted: 0 };
    for (;;) {
      const result = await db.execute<{ deleted: number; also_deleted?: number }>(batch());
      const deleted = result.rows[0]?.deleted ?? 0;
      total.deleted += deleted;
      total.alsoDeleted += result.rows[0]?.also_deleted ?? 0;
      if (deleted < batchSize) {
        return total;
      }
    }
  }

  return {
    async run({ now, sessionsIdleSince, reportsResolvedBefore }) {
      // Email changes that were not confirmed in time, with the links that belong to them.
      const changes = await inBatches(
        () => sql`
          WITH gone AS (
            DELETE FROM pending_email_changes
            WHERE user_id IN (
              SELECT user_id FROM pending_email_changes
              WHERE expires_at <= ${now}
              LIMIT ${batchSize}
              FOR UPDATE SKIP LOCKED
            )
            AND expires_at <= ${now}
            RETURNING user_id
          ),
          tokens AS (
            DELETE FROM user_tokens
            WHERE user_id IN (SELECT user_id FROM gone)
              AND purpose IN ('email_change_old', 'email_change_new')
            RETURNING 1
          )
          SELECT (SELECT count(*) FROM gone)::integer AS deleted,
                 (SELECT count(*) FROM tokens)::integer AS also_deleted`,
      );
      const tokens = await inBatches(() =>
        deleteWhere('user_tokens', 'id', sql`expires_at <= ${now} OR used_at <= ${now}`),
      );
      const sessions = await inBatches(() =>
        deleteWhere(
          'sessions',
          'id',
          sql`expires_at <= ${now} OR last_seen_at <= ${sessionsIdleSince}`,
        ),
      );
      const reports = await inBatches(() =>
        deleteWhere(
          'abuse_reports',
          'id',
          sql`status = 'resolved' AND resolved_at <= ${reportsResolvedBefore}`,
        ),
      );
      return {
        pendingEmailChanges: changes.deleted,
        userTokens: changes.alsoDeleted + tokens.deleted,
        sessions: sessions.deleted,
        abuseReports: reports.deleted,
      };
    },
  };

  /** One batch of rows of `table` that meet `condition`, deleted by their key. */
  function deleteWhere(table: string, key: string, condition: SQL): SQL {
    const name = sql.identifier(table);
    const column = sql.identifier(key);
    return sql`
      WITH gone AS (
        DELETE FROM ${name}
        WHERE ${column} IN (
          SELECT ${column} FROM ${name}
          WHERE ${condition}
          LIMIT ${batchSize}
          FOR UPDATE SKIP LOCKED
        )
        AND (${condition})
        RETURNING 1
      )
      SELECT count(*)::integer AS deleted FROM gone`;
  }
}
