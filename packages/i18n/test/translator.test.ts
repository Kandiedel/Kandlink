import { describe, expect, expectTypeOf, it } from 'vitest';

import { createI18n, plural } from '../src/index.ts';

import type { MessageKey, TranslateArgs } from '../src/index.ts';

const source = {
  greeting: 'Hello',
  welcome: 'Welcome back, {name}',
  links: {
    count: plural({ one: '{count} link', other: '{count} links' }),
    owned: plural({ one: '{name} owns {count} link', other: '{name} owns {count} links' }),
  },
} as const;

const getTranslator = createI18n(source, {
  de: {
    greeting: 'Hallo',
    welcome: 'Willkommen zurück, {name}',
    links: {
      count: plural({ one: '{count} Link', other: '{count} Links' }),
      owned: plural({ one: '{name} hat {count} Link', other: '{name} hat {count} Links' }),
    },
  },
});

describe('createI18n', () => {
  it('returns texts for each locale', () => {
    expect(getTranslator('en').t('greeting')).toBe('Hello');
    expect(getTranslator('de').t('greeting')).toBe('Hallo');
    expect(getTranslator('de').locale).toBe('de');
  });

  it('reuses one translator per locale', () => {
    expect(getTranslator('en')).toBe(getTranslator('en'));
  });

  it('fills placeholders', () => {
    expect(getTranslator('en').t('welcome', { name: 'Ada' })).toBe('Welcome back, Ada');
  });

  it('picks the plural form and formats the count for the locale', () => {
    const en = getTranslator('en');
    const de = getTranslator('de');
    expect(en.t('links.count', { count: 1 })).toBe('1 link');
    expect(en.t('links.count', { count: 0 })).toBe('0 links');
    expect(en.t('links.count', { count: 12_500 })).toBe('12,500 links');
    expect(de.t('links.count', { count: 12_500 })).toBe('12.500 Links');
    expect(de.t('links.owned', { name: 'Ada', count: 1 })).toBe('Ada hat 1 Link');
  });

  it('formats numbers and dates for the locale', () => {
    const date = new Date(Date.UTC(2026, 11, 24, 12));
    const options = { dateStyle: 'medium', timeZone: 'UTC' } as const;
    expect(getTranslator('en').formatNumber(0.88, { style: 'percent' })).toBe('88%');
    expect(getTranslator('de').formatNumber(0.88, { style: 'percent' })).toBe('88\u00a0%');
    expect(getTranslator('en').formatDate(date, options)).toBe('Dec 24, 2026');
    expect(getTranslator('de').formatDate(date, options)).toBe('24.12.2026');
  });

  it('types keys and parameters from the source catalog', () => {
    type Source = typeof source;
    expectTypeOf<MessageKey<Source>>().toEqualTypeOf<
      'greeting' | 'welcome' | 'links.count' | 'links.owned'
    >();
    expectTypeOf<TranslateArgs<Source, 'greeting'>>().toEqualTypeOf<[]>();
    expectTypeOf<TranslateArgs<Source, 'welcome'>>().toEqualTypeOf<
      [params: { readonly name: string | number }]
    >();
    expectTypeOf<TranslateArgs<Source, 'links.owned'>>().toEqualTypeOf<
      [params: { readonly count: number } & { readonly name: string | number }]
    >();
  });

  it('rejects unknown keys, missing parameters and incomplete translations at compile time', () => {
    const en = getTranslator('en');
    // @ts-expect-error -- unknown keys do not compile.
    expect(() => en.t('missing')).toThrow('Unknown message key "missing"');
    // @ts-expect-error -- a message with placeholders requires its parameters.
    expect(() => en.t('welcome')).toThrow('Missing parameter "name"');
    // @ts-expect-error -- plural messages require a numeric count.
    expect(() => en.t('links.count', { count: 'many' })).toThrow('needs a numeric "count"');

    // @ts-expect-error -- a translation without every key of the source does not compile.
    createI18n({ a: 'A', b: 'B' }, { de: { a: 'A' } });
    // @ts-expect-error -- a translation with an unknown key does not compile.
    createI18n({ a: 'A' }, { de: { a: 'A', extra: 'X' } });
    // @ts-expect-error -- a plural message must stay a plural message.
    createI18n({ a: plural({ other: 'A' }) }, { de: { a: 'A' } });
  });
});
