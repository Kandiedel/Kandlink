import { InvalidEnvironmentError } from '@kandlink/site-config';
import { describe, expect, it } from 'vitest';

import {
  loadApiDatabaseUrl,
  loadClickAggregationEnv,
  loadDatabaseUrl,
  loadMigrationEnv,
  loadRedirectDatabaseUrl,
} from '../src/env.ts';

describe('database environment', () => {
  it('reads the app connection URL', () => {
    expect(loadDatabaseUrl({ DATABASE_URL: 'postgres://app:pw@localhost:5432/db' })).toBe(
      'postgres://app:pw@localhost:5432/db',
    );
  });

  it('reads the redirect connection URL', () => {
    expect(
      loadRedirectDatabaseUrl({ REDIRECT_DATABASE_URL: 'postgres://redirect:pw@localhost/db' }),
    ).toBe('postgres://redirect:pw@localhost/db');
    expect(() => loadRedirectDatabaseUrl({})).toThrow('REDIRECT_DATABASE_URL: is required');
  });

  it('reads the API connection URL', () => {
    expect(loadApiDatabaseUrl({ API_DATABASE_URL: 'postgres://api:pw@localhost/db' })).toBe(
      'postgres://api:pw@localhost/db',
    );
    expect(() => loadApiDatabaseUrl({})).toThrow('API_DATABASE_URL: is required');
  });

  it('reads the role and owner URLs for operational scripts', () => {
    expect(
      loadMigrationEnv({
        DATABASE_URL: 'postgresql://app:pw@db:5432/db',
        REDIRECT_DATABASE_URL: 'postgresql://redirect:pw@db:5432/db',
        API_DATABASE_URL: 'postgresql://api:pw@db:5432/db',
        DATABASE_MIGRATION_URL: 'postgresql://owner:pw@db:5432/db',
      }),
    ).toEqual({
      appUrl: 'postgresql://app:pw@db:5432/db',
      redirectUrl: 'postgresql://redirect:pw@db:5432/db',
      apiUrl: 'postgresql://api:pw@db:5432/db',
      ownerUrl: 'postgresql://owner:pw@db:5432/db',
    });
  });

  it('reads the settings of the click aggregation, with 90 days by default', () => {
    const url = 'postgres://app:pw@localhost:5432/db';
    expect(loadClickAggregationEnv({ DATABASE_URL: url })).toEqual({
      databaseUrl: url,
      retentionDays: 90,
    });
    expect(
      loadClickAggregationEnv({ DATABASE_URL: url, CLICK_RETENTION_DAYS: '30' }).retentionDays,
    ).toBe(30);
    expect(() => loadClickAggregationEnv({ DATABASE_URL: url, CLICK_RETENTION_DAYS: '1' })).toThrow(
      'CLICK_RETENTION_DAYS: must be 2 or more',
    );
  });

  it.each([
    [{}, 'DATABASE_URL: is required'],
    [
      { DATABASE_URL: 'mysql://app:pw@localhost/db' },
      'DATABASE_URL: must be a postgres:// connection URL',
    ],
    [{ DATABASE_URL: 'postgres://localhost/db' }, 'DATABASE_URL: must contain a user name'],
  ])('rejects %o', (env, issue) => {
    expect(() => loadDatabaseUrl(env)).toThrow(InvalidEnvironmentError);
    expect(() => loadDatabaseUrl(env)).toThrow(issue);
  });

  it('does not echo the password in errors', () => {
    expect(() => loadDatabaseUrl({ DATABASE_URL: 'mysql://app:s3cr3t@localhost/db' })).not.toThrow(
      /s3cr3t/,
    );
  });
});
