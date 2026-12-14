import { parseEnv, requiredString } from '@kandlink/site-config';
import { z } from 'zod';

import type { EnvSource } from '@kandlink/site-config';

const postgresUrl = requiredString.pipe(
  z
    .url({ protocol: /^postgres(ql)?$/, error: 'must be a postgres:// connection URL' })
    .refine((value) => new URL(value).username !== '', 'must contain a user name'),
);

const databaseEnvSchema = z.object({ DATABASE_URL: postgresUrl });
const redirectDatabaseEnvSchema = z.object({ REDIRECT_DATABASE_URL: postgresUrl });
const migrationEnvSchema = z.object({
  DATABASE_URL: postgresUrl,
  REDIRECT_DATABASE_URL: postgresUrl,
  DATABASE_MIGRATION_URL: postgresUrl,
});

/** Connection URL of the least-privilege role used by the running apps. */
export function loadDatabaseUrl(source: EnvSource): string {
  return parseEnv(databaseEnvSchema, source).DATABASE_URL;
}

/** Connection URL of the redirect service's role, which may only read links. */
export function loadRedirectDatabaseUrl(source: EnvSource): string {
  return parseEnv(redirectDatabaseEnvSchema, source).REDIRECT_DATABASE_URL;
}

export interface MigrationEnv {
  /** The web app's role, to provision. */
  readonly appUrl: string;
  /** The redirect service's role, to provision. */
  readonly redirectUrl: string;
  /** The owner role, which runs migrations and provisioning. */
  readonly ownerUrl: string;
}

/** URLs for operational scripts: the roles to provision and the owner role. */
export function loadMigrationEnv(source: EnvSource): MigrationEnv {
  const env = parseEnv(migrationEnvSchema, source);
  return {
    appUrl: env.DATABASE_URL,
    redirectUrl: env.REDIRECT_DATABASE_URL,
    ownerUrl: env.DATABASE_MIGRATION_URL,
  };
}
