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

import { links } from './links.ts';
import { abuseReports } from './reports.ts';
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
  'api_key_created',
  'account_deleted',
  'link_blocked',
  'link_unblocked',
  'abuse_report',
]);

/**
 * Account mails waiting for delivery (transactional outbox). Rows hold no content or token,
 * and no address except where the account no longer has it (`recipient`): the worker reads
 * the recipient from the account (or the pending email change) and creates links when it
 * sends. Delivered and abandoned mails are deleted. Deleting an account deletes its mails;
 * only the notice about the deletion (`account_deleted`) and the notice about a new abuse
 * report to the operators (`abuse_report`) belong to no account.
 */
export const mailOutbox = pgTable(
  'mail_outbox',
  {
    id: primaryId(),
    kind: mailKind().notNull(),
    /**
     * `null` only for `account_deleted`, which is queued after the account is gone, and for
     * `abuse_report`, which goes to the operators' address from the configuration.
     */
    userId: uuid().references(() => users.id, { onDelete: 'cascade' }),
    locale: text().notNull(),
    /**
     * Only for mails to an address the account no longer has: the previous one after an
     * email change (`email_changed`), the last one after a deletion (`account_deleted`).
     */
    recipient: citext(),
    /**
     * Only for mails about a link (`link_blocked`, `link_unblocked`). Deleting the link drops
     * the mail: there is nothing left to tell about.
     */
    linkId: uuid().references(() => links.id, { onDelete: 'cascade' }),
    /** Only for `abuse_report`. Deleting the report drops the mail. */
    abuseReportId: uuid().references(() => abuseReports.id, { onDelete: 'cascade' }),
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
      'mail_outbox_recipient_only_without_account_address',
      // As text: a value added to the enum in the same migration cannot be used as one yet.
      sql`(${table.kind}::text IN ('email_changed', 'account_deleted')) = (${table.recipient} IS NOT NULL)`,
    ),
    check(
      'mail_outbox_no_account_only_for_accountless_mails',
      sql`(${table.kind}::text IN ('account_deleted', 'abuse_report')) = (${table.userId} IS NULL)`,
    ),
    check(
      'mail_outbox_link_only_for_link_mails',
      sql`(${table.kind}::text IN ('link_blocked', 'link_unblocked')) = (${table.linkId} IS NOT NULL)`,
    ),
    check(
      'mail_outbox_abuse_report_only_for_abuse_report_mails',
      sql`(${table.kind}::text = 'abuse_report') = (${table.abuseReportId} IS NOT NULL)`,
    ),
    index('mail_outbox_next_attempt_at_idx').on(table.nextAttemptAt),
    index('mail_outbox_user_id_idx').on(table.userId),
    index('mail_outbox_link_id_idx').on(table.linkId),
    index('mail_outbox_abuse_report_id_idx').on(table.abuseReportId),
  ],
);
