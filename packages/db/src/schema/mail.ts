import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { createdAt, primaryId } from './types.ts';
import { users } from './users.ts';

export const mailKind = pgEnum('mail_kind', [
  'account_exists',
  'email_verification',
  'password_reset',
  'password_changed',
]);

/**
 * Account mails waiting for delivery (transactional outbox). Rows hold no address, content
 * or token: the worker reads the recipient from the account and creates links when it
 * sends. Delivered and abandoned mails are deleted.
 */
export const mailOutbox = pgTable(
  'mail_outbox',
  {
    id: primaryId(),
    kind: mailKind().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    locale: text().notNull(),
    attempts: integer().notNull().default(0),
    /** Set once the per-recipient limit has let the mail through, so retries do not count again. */
    admitted: boolean().notNull().default(false),
    createdAt: createdAt(),
    nextAttemptAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('mail_outbox_locale', sql`${table.locale} IN ('en', 'de')`),
    check('mail_outbox_attempts_not_negative', sql`${table.attempts} >= 0`),
    index('mail_outbox_next_attempt_at_idx').on(table.nextAttemptAt),
    index('mail_outbox_user_id_idx').on(table.userId),
  ],
);
