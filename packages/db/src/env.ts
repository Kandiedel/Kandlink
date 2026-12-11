import { parseEnv, requiredString } from '@kandlink/site-config';
import { z } from 'zod';

import type { EnvSource } from '@kandlink/site-config';

const postgresUrl = requiredString.pipe(
  z
    .url({ protocol: /^postgres(ql)?$/, error: 'must be a postgres:// connection URL' })
    .refine((value) => new URL(value).username !== '', 'must contain a user name'),
);

const databaseEnvSchema = z.object({ DATABASE_URL: postgresUrl });
const migrationEnvSchema = z.object({
  DATABASE_URL: postgresUrl,
  DATABASE_MIGRATION_URL: postgresUrl,
});

/** Connection URL of the least-privilege role used by the running apps. */
export function loadDatabaseUrl(source: EnvSource): string {
  return parseEnv(databaseEnvSchema, source).DATABASE_URL;
}

/** URLs for operational scripts: the app role (to provision) and the owner role. */
export function loadMigrationEnv(source: EnvSource): { appUrl: string; ownerUrl: string } {
  const env = parseEnv(migrationEnvSchema, source);
  return { appUrl: env.DATABASE_URL, ownerUrl: env.DATABASE_MIGRATION_URL };
}
