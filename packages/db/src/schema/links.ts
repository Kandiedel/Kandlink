import { sql } from 'drizzle-orm';
import { boolean, check, index, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { createdAt, primaryId, updatedAt } from './types.ts';
import { users } from './users.ts';

export const linkStatus = pgEnum('link_status', ['active', 'disabled']);

/** Why an admin blocked a link; shown to its owner. */
export const linkBlockReason = pgEnum('link_block_reason', [
  'phishing',
  'malware',
  'spam',
  'illegal',
  'other',
]);

export const linkModerationAction = pgEnum('link_moderation_action', ['block', 'unblock']);

/**
 * Generated codes: 7 characters from an alphabet without the look-alikes 0/O and 1/l/I,
 * case-sensitive. Custom aliases: lower case only (no "MyBank" vs. "mybank" confusion).
 * Both rules are also enforced in the domain layer; these checks are the last line.
 */
const GENERATED_CODE_PATTERN = '^[2-9A-HJ-NP-Za-km-z]{7}$';
const ALIAS_PATTERN = '^[a-z0-9]([a-z0-9-]{1,48})[a-z0-9]$';

export const links = pgTable(
  'links',
  {
    id: primaryId(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Case-sensitive and unique across generated codes and aliases. */
    code: text().notNull().unique(),
    isAlias: boolean().notNull().default(false),
    targetUrl: text().notNull(),
    title: text(),
    status: linkStatus().notNull().default('active'),
    expiresAt: timestamp({ withTimezone: true }),
    /**
     * Set by an admin: a blocked link leads nowhere, whatever its status, and its owner can
     * only delete it. Only admins block and unblock (see `link_moderation_events`).
     */
    blockedAt: timestamp({ withTimezone: true }),
    blockReason: linkBlockReason(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check(
      'links_block_reason_with_blocked_at',
      sql`(${table.blockedAt} IS NULL) = (${table.blockReason} IS NULL)`,
    ),
    check(
      'links_code_format',
      sql`CASE WHEN ${table.isAlias} THEN ${table.code} ~ ${sql.raw(`'${ALIAS_PATTERN}'`)} ELSE ${table.code} ~ ${sql.raw(`'${GENERATED_CODE_PATTERN}'`)} END`,
    ),
    check(
      'links_target_url_format',
      sql`char_length(${table.targetUrl}) <= 2048 AND ${table.targetUrl} ~* '^https?://'`,
    ),
    check('links_title_length', sql`char_length(${table.title}) <= 200`),
    index('links_user_id_created_at_idx').on(table.userId, table.createdAt.desc()),
  ],
);

/**
 * Codes of deleted links. A short link may live on in old mails, posts and print, so its
 * code is never given to a new link: it would send those readers to someone else's target.
 * Only the code is kept, nothing about its owner or target.
 */
export const retiredCodes = pgTable('retired_codes', {
  code: text().primaryKey(),
  retiredAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

export const linkModerationNoteMaxLength = 1000;

/**
 * Every block and unblock, for the admins: who, when, why. The note is internal and never
 * shown to the owner. Rows outlive the link (`link_id` becomes `null`, the code stays) and
 * the admin's account; they hold nothing about the owner.
 */
export const linkModerationEvents = pgTable(
  'link_moderation_events',
  {
    id: primaryId(),
    linkId: uuid().references(() => links.id, { onDelete: 'set null' }),
    code: text().notNull(),
    adminId: uuid().references(() => users.id, { onDelete: 'set null' }),
    action: linkModerationAction().notNull(),
    /** Only for `block`. */
    reason: linkBlockReason(),
    note: text(),
    createdAt: createdAt(),
  },
  (table) => [
    check(
      'link_moderation_events_reason_only_for_block',
      sql`(${table.action} = 'block') = (${table.reason} IS NOT NULL)`,
    ),
    check(
      'link_moderation_events_note_length',
      sql`char_length(${table.note}) <= ${sql.raw(String(linkModerationNoteMaxLength))}`,
    ),
    index('link_moderation_events_link_id_created_at_idx').on(table.linkId, table.createdAt.desc()),
  ],
);

export const blockedDomainNoteMaxLength = 1000;

/**
 * Domains nobody may link to, listed by admins on top of `LINK_BLOCKED_DOMAINS`. An entry
 * covers the domain and its subdomains: new links there are refused and existing ones lead
 * nowhere. Stored as the `URL` parser writes hosts: lower case, punycode, no trailing dot.
 */
export const blockedDomains = pgTable(
  'blocked_domains',
  {
    id: primaryId(),
    domain: text().notNull().unique(),
    reason: linkBlockReason().notNull(),
    /** Internal; only admins see it. */
    note: text(),
    createdBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (table) => [
    check(
      'blocked_domains_domain_format',
      sql`char_length(${table.domain}) <= 253 AND ${table.domain} ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?[.])+([a-z]{2,63}|xn--[a-z0-9-]{1,59})$'`,
    ),
    check(
      'blocked_domains_note_length',
      sql`char_length(${table.note}) <= ${sql.raw(String(blockedDomainNoteMaxLength))}`,
    ),
  ],
);
