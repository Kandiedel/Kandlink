import { describe, expect, it } from 'vitest';

import { catalogs, getTranslator, locales, themes } from '../src/index.ts';
import { isPluralMessage } from '../src/plural.ts';
import { flattenCatalog, placeholderPattern } from '../src/translator.ts';

import type { PluralMessage } from '../src/index.ts';

const flat = Object.fromEntries(
  locales.map((locale) => [locale, flattenCatalog(catalogs[locale])]),
);

function textsOf(message: string | PluralMessage): string[] {
  return typeof message === 'string' ? [message] : Object.values(message.forms);
}

function placeholdersOf(message: string | PluralMessage): string[] {
  const names = textsOf(message).flatMap((text) =>
    [...text.matchAll(placeholderPattern)].map((match) => match[1] ?? ''),
  );
  return [...new Set(names)].sort();
}

const sourceEntries = [...(flat['en'] ?? new Map<string, string | PluralMessage>())];

describe('message catalogs', () => {
  it('every locale has exactly the keys of the English catalog', () => {
    const sourceKeys = sourceEntries.map(([key]) => key).sort();
    for (const locale of locales) {
      expect([...(flat[locale]?.keys() ?? [])].sort(), locale).toEqual(sourceKeys);
    }
  });

  it.each(locales)('%s uses the same placeholders as English', (locale) => {
    for (const [key, source] of sourceEntries) {
      const message = flat[locale]?.get(key);
      expect(message, key).toBeDefined();
      if (message !== undefined) {
        expect(placeholdersOf(message), key).toEqual(placeholdersOf(source));
        expect(isPluralMessage(message), key).toBe(isPluralMessage(source));
      }
    }
  });

  it.each(locales)('%s plural messages cover every plural category of the language', (locale) => {
    const categories = new Intl.PluralRules(locale).resolvedOptions().pluralCategories;
    for (const [key, message] of flat[locale] ?? []) {
      if (isPluralMessage(message)) {
        expect(Object.keys(message.forms).sort(), key).toEqual(expect.arrayContaining(categories));
      }
    }
  });

  it.each(locales)('%s uses braces only for placeholders', (locale) => {
    for (const [key, message] of flat[locale] ?? []) {
      for (const text of textsOf(message)) {
        expect(text.replace(placeholderPattern, ''), key).not.toMatch(/[{}]/);
        expect(text.trim(), key).not.toBe('');
      }
    }
  });

  it('offers every locale and theme in the preference switchers', () => {
    expect(Object.keys(catalogs.en.preferences.language.option)).toEqual([...locales]);
    expect(Object.keys(catalogs.en.preferences.theme.option)).toEqual([...themes]);
  });

  it('resolves real keys through the typed translator', () => {
    expect(getTranslator('en').t('preferences.theme.label')).toBe('Theme');
    expect(getTranslator('de').t('preferences.theme.option.light')).toBe('Hell');
  });
});
