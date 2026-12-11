import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

import * as schema from './schema/index.ts';

import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

export type Database = NodePgDatabase<typeof schema>;

export interface DatabaseOptions {
  readonly url: string;
  /** Shown in `pg_stat_activity`, e.g. `web` or `redirect`. */
  readonly applicationName: string;
  readonly maxConnections?: number;
}

export interface DatabaseConnection {
  readonly db: Database;
  readonly pool: Pool;
  /** Waits for running queries and closes all connections (graceful shutdown). */
  close(): Promise<void>;
}

export function createDatabase(options: DatabaseOptions): DatabaseConnection {
  const pool = new Pool({
    connectionString: options.url,
    application_name: options.applicationName,
    max: options.maxConnections ?? 10,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    // A runaway query must not hold a connection forever.
    statement_timeout: 10_000,
  });
  return {
    db: drizzle(pool, { schema, casing: 'snake_case' }),
    pool,
    close: () => pool.end(),
  };
}
