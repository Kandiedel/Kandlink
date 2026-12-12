import { describe, expect, it } from 'vitest';

import { negotiateLocale } from '../src/index.ts';

describe('negotiateLocale', () => {
  it.each([
    [null, 'en'],
    [undefined, 'en'],
    ['', 'en'],
    ['de', 'de'],
    ['de-AT', 'de'],
    ['DE-de', 'de'],
    ['fr-FR, fr;q=0.9, de;q=0.8, en;q=0.7', 'de'],
    ['en-US,en;q=0.9,de;q=0.8', 'en'],
    ['de;q=0.5, en;q=0.6', 'en'],
    ['de;q=0, en;q=0.1', 'en'],
    ['de;q=0', 'en'],
    ['*', 'en'],
    ['fr, *;q=0.5', 'en'],
    ['de;q=2', 'en'],
    ['de;q=abc, fr', 'en'],
    ['de;level=1', 'de'],
  ] as const)('%j → %s', (header, expected) => {
    expect(negotiateLocale(header)).toBe(expected);
  });

  it('keeps the header order for equal quality', () => {
    expect(negotiateLocale('de, en')).toBe('de');
    expect(negotiateLocale('en, de')).toBe('en');
  });

  it('only looks at the start of oversized headers', () => {
    expect(negotiateLocale(`${'xx, '.repeat(40)}de`)).toBe('en');
    expect(negotiateLocale(`de;q=0.1, ${'x'.repeat(5000)}`)).toBe('de');
  });
});
