import { describe, expect, it } from 'vitest';

import { safeReturnPath } from '../../src/http/return-path.ts';

const origin = 'https://app.example.test';

describe('safeReturnPath', () => {
  it('keeps paths of the app, with query and fragment', () => {
    expect(safeReturnPath('/links?page=2#top', origin)).toBe('/links?page=2#top');
    expect(safeReturnPath('/', origin)).toBe('/');
  });

  it('falls back to the start page for anything that could leave the app', () => {
    for (const value of [
      undefined,
      '',
      'links',
      '//evil.example/',
      '/\\evil.example',
      'https://evil.example/',
      'javascript:alert(1)',
      `/${'a'.repeat(2048)}`,
    ]) {
      expect(safeReturnPath(value, origin), String(value)).toBe('/');
    }
  });
});
