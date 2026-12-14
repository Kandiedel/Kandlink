import { sql } from 'drizzle-orm';
import { boolean, check, index, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { createdAt, primaryId, updatedAt } from './types.ts';
import { users } from './users.ts';

export const linkStatus = pgEnum('link_status', ['active', 'disabled']);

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
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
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
