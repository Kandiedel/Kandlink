import { sql } from 'drizzle-orm';
import { check, pgEnum, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

import { citext, createdAt, primaryId, updatedAt } from './types.ts';

export const userRole = pgEnum('user_role', ['user', 'admin']);

export const users = pgTable(
  'users',
  {
    id: primaryId(),
    /** Unique regardless of case; stored as entered. */
    email: citext().notNull().unique(),
    emailVerifiedAt: timestamp({ withTimezone: true }),
    /** Stored in lower case; the pattern is enforced here and in the domain layer. */
    username: citext().notNull().unique(),
    /** Argon2id PHC string. */
    passwordHash: text().notNull(),
    role: userRole().notNull().default('user'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check(
      'users_email_format',
      sql`char_length(${table.email}) <= 254 AND ${table.email} LIKE '%_@_%'`,
    ),
    // Compare as text: a regular expression on citext would ignore case.
    check('users_username_format', sql`${table.username}::text ~ '^[a-z0-9_-]{3,30}$'`),
  ],
);
