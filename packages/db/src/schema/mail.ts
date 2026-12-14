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

import { citext, createdAt, primaryId } from './types.ts';
import { users } from './users.ts';

export const mailKind = pgEnum('mail_kind', [
  'account_exists',
  'email_verification',
  'password_reset',
  'password_changed',
  'email_change_old',
  'email_change_new',
  'email_change_taken',
  'email_changed',
]);

/**
 * Account mails waiting for delivery (transactional outbox). Rows hold no content or token,
 * and no address except where the account no longer has it (`recipient`): the worker reads
 * the recipient from the account (or the pending email change) and creates links when it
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
    /** Only for `email_changed`: the previous address, which the account no longer has. */
    recipient: citext(),
    attempts: integer().notNull().default(0),
    /** Set once the per-recipient limit has let the mail through, so retries do not count again. */
    admitted: boolean().notNull().default(false),
    createdAt: createdAt(),
    nextAttemptAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('mail_outbox_locale', sql`${table.locale} IN ('en', 'de')`),
    check('mail_outbox_attempts_not_negative', sql`${table.attempts} >= 0`),
    check(
      'mail_outbox_recipient_only_for_email_changed',
      // As text: a value added to the enum in the same migration cannot be used as one yet.
      sql`(${table.kind}::text = 'email_changed') = (${table.recipient} IS NOT NULL)`,
    ),
    index('mail_outbox_next_attempt_at_idx').on(table.nextAttemptAt),
    index('mail_outbox_user_id_idx').on(table.userId),
  ],
);
