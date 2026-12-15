/**
 * Test helpers for integration tests against a real PostgreSQL (Testcontainers).
 * Requires a running Docker daemon. Never import this from application code.
 */
import { randomBytes } from 'node:crypto';

import { PostgreSqlContainer } from '@testcontainers/postgresql';

import { runMigrations } from './migrate.ts';
import { provisionApiRole, provisionAppRole, provisionRedirectRole } from './provision.ts';

/** Must match the postgres image in docker-compose.yml (checked by a unit test). */
export const POSTGRES_TEST_IMAGE =
  'postgres:18.7-alpine3.25@sha256:160c9d77c84f677c94b26bd4756374f9e5a482a2d225b727776e4d8ad864bf58';

export interface TestDatabase {
  /** Owner role: may run DDL. Use only for setup and assertions about privileges. */
  readonly ownerUrl: string;
  /** Least-privilege app role, exactly like the web app uses it. */
  readonly appUrl: string;
  /** The redirect service's role: reads the redirect columns of links only. */
  readonly redirectUrl: string;
  /** The API's role: checks keys and reads links with their statistics. */
  readonly apiUrl: string;
  stop(): Promise<void>;
}

/** Starts PostgreSQL, applies all migrations and provisions the app, redirect and API roles. */
export async function startTestDatabase(): Promise<TestDatabase> {
  const container = await new PostgreSqlContainer(POSTGRES_TEST_IMAGE)
    .withDatabase('kandlink_test')
    .withUsername('kandlink_owner')
    .withPassword(randomBytes(16).toString('hex'))
    .start();

  const ownerUrl = container.getConnectionUri();
  const appUrl = new URL(ownerUrl);
  appUrl.username = 'kandlink_app';
  appUrl.password = randomBytes(16).toString('hex');

  const redirectUrl = new URL(ownerUrl);
  redirectUrl.username = 'kandlink_redirect';
  redirectUrl.password = randomBytes(16).toString('hex');

  const apiUrl = new URL(ownerUrl);
  apiUrl.username = 'kandlink_api';
  apiUrl.password = randomBytes(16).toString('hex');

  await provisionAppRole(ownerUrl, appUrl.href);
  await runMigrations(ownerUrl);
  await provisionRedirectRole(ownerUrl, redirectUrl.href);
  await provisionApiRole(ownerUrl, apiUrl.href);

  return {
    ownerUrl,
    appUrl: appUrl.href,
    redirectUrl: redirectUrl.href,
    apiUrl: apiUrl.href,
    stop: async () => {
      await container.stop();
    },
  };
}
