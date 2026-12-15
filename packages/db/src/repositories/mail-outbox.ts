import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import { mailOutbox } from '../schema/index.ts';

import type { Database } from '../client.ts';
import type { MailOutboxRepository, QueuedMail } from '@kandlink/core';

const claimedRow = z.object({
  id: z.string(),
  kind: z.enum(mailOutbox.kind.enumValues),
  user_id: z.string().nullable(),
  locale: z.enum(['en', 'de']),
  recipient: z.string().nullable(),
  link_id: z.string().nullable(),
  abuse_report_id: z.string().nullable(),
  attempts: z.number().int(),
  admitted: z.boolean(),
});

/** PostgreSQL implementation of the mail outbox. */
export function createMailOutboxRepository(db: Database): MailOutboxRepository {
  return {
    async add(request, now) {
      await db.insert(mailOutbox).values({ ...request, nextAttemptAt: now });
    },

    async claimDue({ now, leaseUntil, limit }) {
      // SKIP LOCKED lets several workers claim at the same time without waiting for or
      // taking each other's rows; the lease hides claimed rows until it runs out.
      const result = await db.execute(sql`
        UPDATE ${mailOutbox}
           SET attempts = attempts + 1, next_attempt_at = ${leaseUntil}
         WHERE id IN (
           SELECT id FROM ${mailOutbox}
            WHERE next_attempt_at <= ${now}
            ORDER BY next_attempt_at
            LIMIT ${limit}
            FOR UPDATE SKIP LOCKED
         )
        RETURNING id, kind, user_id, locale, recipient, link_id, abuse_report_id, attempts,
                  admitted`);
      return result.rows.map((row) => toQueuedMail(claimedRow.parse(row)));
    },

    async remove(id) {
      await db.delete(mailOutbox).where(eq(mailOutbox.id, id));
    },

    async reschedule(id, nextAttemptAt) {
      await db.update(mailOutbox).set({ nextAttemptAt }).where(eq(mailOutbox.id, id));
    },

    async admit(id) {
      await db.update(mailOutbox).set({ admitted: true }).where(eq(mailOutbox.id, id));
    },
  };
}

function toQueuedMail(row: z.infer<typeof claimedRow>): QueuedMail {
  const state = { id: row.id, locale: row.locale, attempts: row.attempts, admitted: row.admitted };
  if (row.kind === 'account_deleted') {
    // The table's checks guarantee both; a row without them would be sent nowhere.
    if (row.user_id !== null || row.recipient === null) {
      throw new Error(`Outbox row ${row.id} of kind account_deleted is malformed`);
    }
    return { ...state, kind: row.kind, userId: null, recipient: row.recipient };
  }
  if (row.kind === 'abuse_report') {
    if (row.user_id !== null || row.abuse_report_id === null) {
      throw new Error(`Outbox row ${row.id} of kind abuse_report is malformed`);
    }
    return { ...state, kind: row.kind, userId: null, abuseReportId: row.abuse_report_id };
  }
  if (row.user_id === null) {
    throw new Error(`Outbox row ${row.id} has no account`);
  }
  return {
    ...state,
    kind: row.kind,
    userId: row.user_id,
    ...(row.recipient === null ? {} : { recipient: row.recipient }),
    ...(row.link_id === null ? {} : { linkId: row.link_id }),
  };
}
