import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import { mailOutbox } from '../schema/index.ts';

import type { Database } from '../client.ts';
import type { MailOutboxRepository, QueuedMail } from '@kandlink/core';

const claimedRow = z.object({
  id: z.string(),
  kind: z.enum(mailOutbox.kind.enumValues),
  user_id: z.string(),
  locale: z.enum(['en', 'de']),
  recipient: z.string().nullable(),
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
        RETURNING id, kind, user_id, locale, recipient, attempts, admitted`);
      return result.rows.map((row): QueuedMail => {
        const parsed = claimedRow.parse(row);
        return {
          id: parsed.id,
          kind: parsed.kind,
          userId: parsed.user_id,
          locale: parsed.locale,
          ...(parsed.recipient === null ? {} : { recipient: parsed.recipient }),
          attempts: parsed.attempts,
          admitted: parsed.admitted,
        };
      });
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
