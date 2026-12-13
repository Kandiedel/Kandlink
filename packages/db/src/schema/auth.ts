import { sql } from 'drizzle-orm';
import { check, index, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { bytea, citext, createdAt, isSha256, primaryId } from './types.ts';
import { users } from './users.ts';

/**
 * Server-side sessions. The cookie holds a random token; only its SHA-256 digest is stored
 * here, so a database leak does not allow taking over sessions.
 */
export const sessions = pgTable(
  'sessions',
  {
    id: bytea().primaryKey(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    /** Updated on use; the inactivity timeout is measured from here. */
    lastSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** Absolute lifetime, independent of activity. */
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    /** Coarse device description for the session list, e.g. "Firefox · Windows". */
    userAgentLabel: text(),
  },
  (table) => [
    check('sessions_id_sha256', isSha256('id')),
    check('sessions_user_agent_label_length', sql`char_length(${table.userAgentLabel}) <= 100`),
    index('sessions_user_id_idx').on(table.userId),
    index('sessions_expires_at_idx').on(table.expiresAt),
  ],
);

export const userTokenPurpose = pgEnum('user_token_purpose', [
  'email_verification',
  'password_reset',
  'email_change',
]);

/** Single-use tokens sent by email. Only the SHA-256 digest of the token is stored. */
export const userTokens = pgTable(
  'user_tokens',
  {
    id: primaryId(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    purpose: userTokenPurpose().notNull(),
    tokenHash: bytea().notNull().unique('user_tokens_token_hash_unique'),
    /** The requested new address; set only for `email_change`. */
    newEmail: citext(),
    /**
     * The outbox mail that carries the token. Retries of the same mail keep each other's
     * tokens valid; a newer mail removes them. No foreign key: sent mails leave the outbox.
     */
    mailId: uuid(),
    createdAt: createdAt(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    usedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    check('user_tokens_token_hash_sha256', isSha256('token_hash')),
    check(
      'user_tokens_new_email_only_for_email_change',
      sql`(${table.purpose} = 'email_change') = (${table.newEmail} IS NOT NULL)`,
    ),
    index('user_tokens_user_id_purpose_idx').on(table.userId, table.purpose),
    index('user_tokens_expires_at_idx').on(table.expiresAt),
  ],
);

export const apiKeyScope = pgEnum('api_key_scope', ['read', 'write']);

/** Personal API keys. The full key is shown once; only its SHA-256 digest is stored. */
export const apiKeys = pgTable(
  'api_keys',
  {
    id: primaryId(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    /** Public, recognizable part of the key (e.g. for display and secret scanning). */
    prefix: text().notNull().unique(),
    keyHash: bytea().notNull().unique('api_keys_key_hash_unique'),
    scopes: apiKeyScope().array().notNull(),
    lastUsedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    revokedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    check('api_keys_key_hash_sha256', isSha256('key_hash')),
    check('api_keys_name_length', sql`char_length(${table.name}) BETWEEN 1 AND 100`),
    check('api_keys_scopes_not_empty', sql`cardinality(${table.scopes}) > 0`),
    index('api_keys_user_id_idx').on(table.userId),
  ],
);
