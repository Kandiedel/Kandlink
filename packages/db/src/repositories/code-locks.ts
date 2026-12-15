import { sql } from 'drizzle-orm';

import type { SQL } from 'drizzle-orm';

/**
 * Key space of the advisory locks on short codes (the first argument of the two-key
 * `pg_advisory_xact_lock`), so they never meet other locks of the application.
 */
export const CODE_LOCK_SPACE = 1_131_311_701;

/**
 * Codes share 256 locks by their hash. Creating and deleting a link lock its code's bucket;
 * deleting an account locks the buckets of all its codes at once, which stays a small,
 * bounded number of locks however many links the account has. Two codes in one bucket only
 * wait for each other for the few milliseconds of an insert or delete.
 */
export function codeLockBucket(code: SQL | string): SQL {
  return sql`(hashtext(${code}) & 255)`;
}

/** Takes the transaction lock of one code's bucket. */
export function lockCode(code: string): SQL {
  return sql`SELECT pg_advisory_xact_lock(${CODE_LOCK_SPACE}, ${codeLockBucket(code)})`;
}
