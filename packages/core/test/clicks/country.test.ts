import { describe, expect, it } from 'vitest';

import { isCountryCode } from '../../src/clicks/index.ts';

describe('isCountryCode', () => {
  it('accepts two upper-case letters only, as the database does', () => {
    expect(isCountryCode('DE')).toBe(true);
    for (const value of ['de', 'DEU', 'D', '', 'D1', null, 49]) {
      expect(isCountryCode(value), String(value)).toBe(false);
    }
  });
});
