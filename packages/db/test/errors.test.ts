import { describe, expect, it } from 'vitest';

import { connectionErrorHint } from '../src/errors.ts';

describe('connectionErrorHint', () => {
  it('explains a rejected password', () => {
    const error = Object.assign(new Error('password authentication failed'), { code: '28P01' });
    expect(connectionErrorHint(error)).toMatch(/volume/);
  });

  it('returns nothing for other errors', () => {
    expect(connectionErrorHint(Object.assign(new Error('x'), { code: '42P01' }))).toBeUndefined();
    expect(connectionErrorHint(new Error('x'))).toBeUndefined();
    expect(connectionErrorHint('x')).toBeUndefined();
    expect(connectionErrorHint(null)).toBeUndefined();
  });
});
