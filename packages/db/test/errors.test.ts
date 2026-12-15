import { describe, expect, it } from 'vitest';

import { connectionErrorHint } from '../src/errors.ts';

function rejectedPassword(): Error {
  return Object.assign(new Error('password authentication failed'), { code: '28P01' });
}

describe('connectionErrorHint', () => {
  it('explains a rejected owner password', () => {
    expect(connectionErrorHint(rejectedPassword())).toMatch(/volume/);
    expect(connectionErrorHint(rejectedPassword(), 'owner')).toMatch(/DATABASE_MIGRATION_URL/);
  });

  it('points to db:provision for a rejected app, redirect or API role password', () => {
    expect(connectionErrorHint(rejectedPassword(), 'app')).toMatch(/pnpm db:provision/);
    expect(connectionErrorHint(rejectedPassword(), 'app')).toMatch(/ DATABASE_URL/);
    expect(connectionErrorHint(rejectedPassword(), 'redirect')).toMatch(/REDIRECT_DATABASE_URL/);
    expect(connectionErrorHint(rejectedPassword(), 'api')).toMatch(/API_DATABASE_URL/);
  });

  it('finds the error code in the cause of a wrapping error', () => {
    const wrapped = new Error('Failed query: SELECT 1', { cause: rejectedPassword() });
    expect(connectionErrorHint(wrapped, 'app')).toMatch(/pnpm db:provision/);
  });

  it('returns nothing for other errors', () => {
    expect(connectionErrorHint(Object.assign(new Error('x'), { code: '42P01' }))).toBeUndefined();
    expect(connectionErrorHint(new Error('x', { cause: new Error('y') }))).toBeUndefined();
    expect(connectionErrorHint(new Error('x'))).toBeUndefined();
    expect(connectionErrorHint('x')).toBeUndefined();
    expect(connectionErrorHint(null)).toBeUndefined();
  });
});
