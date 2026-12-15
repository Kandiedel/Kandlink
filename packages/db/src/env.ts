import { clickRetentionDaysSchema } from '@kandlink/core';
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
const apiDatabaseEnvSchema = z.object({ API_DATABASE_URL: postgresUrl });
const clickAggregationEnvSchema = z.object({
  DATABASE_URL: postgresUrl,
  CLICK_RETENTION_DAYS: clickRetentionDaysSchema,
});
const migrationEnvSchema = z.object({
  DATABASE_URL: postgresUrl,
  REDIRECT_DATABASE_URL: postgresUrl,
  API_DATABASE_URL: postgresUrl,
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

/** Connection URL of the API's role, which may only read and write what the API serves. */
export function loadApiDatabaseUrl(source: EnvSource): string {
  return parseEnv(apiDatabaseEnvSchema, source).API_DATABASE_URL;
}

export interface MigrationEnv {
  /** The web app's role, to provision. */
  readonly appUrl: string;
  /** The redirect service's role, to provision. */
  readonly redirectUrl: string;
  /** The API's role, to provision. */
  readonly apiUrl: string;
  /** The owner role, which runs migrations and provisioning. */
  readonly ownerUrl: string;
}

/** URLs for operational scripts: the roles to provision and the owner role. */
export function loadMigrationEnv(source: EnvSource): MigrationEnv {
  const env = parseEnv(migrationEnvSchema, source);
  return {
    appUrl: env.DATABASE_URL,
    redirectUrl: env.REDIRECT_DATABASE_URL,
    apiUrl: env.API_DATABASE_URL,
    ownerUrl: env.DATABASE_MIGRATION_URL,
  };
}

export interface ClickAggregationEnv {
  /** The app role, which may read, write and delete clicks and aggregates. */
  readonly databaseUrl: string;
  /** Full UTC days of raw clicks to keep before today. */
  readonly retentionDays: number;
}

/** Settings of the job that turns old raw clicks into daily aggregates. */
export function loadClickAggregationEnv(source: EnvSource): ClickAggregationEnv {
  const env = parseEnv(clickAggregationEnvSchema, source);
  return { databaseUrl: env.DATABASE_URL, retentionDays: env.CLICK_RETENTION_DAYS };
}
