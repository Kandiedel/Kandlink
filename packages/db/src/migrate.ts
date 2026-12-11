import { fileURLToPath } from 'node:url';

import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';

export const migrationsFolder = fileURLToPath(new URL('../migrations', import.meta.url));

/** Arbitrary, fixed key for `pg_advisory_lock`; identifies "kandlink migrations". */
const MIGRATION_LOCK_KEY = 4_270_011;

/**
 * Applies all pending migrations as the owner role. An advisory lock makes concurrent
 * runs (e.g. two deploys) wait for each other instead of applying migrations twice.
 */
export async function runMigrations(ownerUrl: string): Promise<void> {
  const client = new Client({ connectionString: ownerUrl, application_name: 'migrate' });
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    await migrate(drizzle(client), { migrationsFolder });
  } finally {
    // Closing the session releases the advisory lock as well, even if this unlock fails.
    await client
      .query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY])
      .catch(() => undefined);
    await client.end();
  }
}
