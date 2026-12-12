import { locales } from './locales.ts';
import { isPluralMessage } from './plural.ts';

import type { Locale } from './locales.ts';
import type { PluralMessage } from './plural.ts';
import type { CatalogShape, MessageKey, MessageTree, ParamValue, TranslateArgs } from './types.ts';

/** The locale whose catalog defines all keys and parameters. */
export const sourceLocale = 'en' satisfies Locale;

export type TranslatedLocale = Exclude<Locale, typeof sourceLocale>;

/** Functions are properties (not methods), so they can be destructured: `const { t } = …`. */
export interface Translator<Tree> {
  readonly locale: Locale;
  /** Returns the text for `key`. Keys and their parameters are checked at compile time. */
  readonly t: <Key extends MessageKey<Tree>>(key: Key, ...args: TranslateArgs<Tree, Key>) => string;
  readonly formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  readonly formatDate: (value: Date, options?: Intl.DateTimeFormatOptions) => string;
}

export type FlatCatalog = ReadonlyMap<string, string | PluralMessage>;

type Params = Readonly<Record<string, ParamValue>>;

/** Placeholders are `{name}`; braces have no other meaning in messages. */
export const placeholderPattern = /\{([A-Za-z][A-Za-z0-9]*)\}/g;

/**
 * Binds the source catalog and its translations. The source fixes every key and parameter;
 * each translation must have exactly its shape. Returns the translator for a locale.
 */
export function createI18n<const Source extends MessageTree>(
  source: Source,
  translations: Readonly<Record<TranslatedLocale, CatalogShape<Source>>>,
): (locale: Locale) => Translator<Source> {
  const translators = new Map(
    locales.map((locale) => {
      const catalog = flattenCatalog(locale === sourceLocale ? source : translations[locale]);
      return [locale, createTranslator<Source>(locale, catalog)] as const;
    }),
  );
  return (locale) => {
    const translator = translators.get(locale);
    if (translator === undefined) {
      throw new Error(`No catalog for locale "${locale}"`);
    }
    return translator;
  };
}

/** Turns a nested catalog into `dot.separated.key → message` entries. */
export function flattenCatalog(tree: unknown, prefix = ''): FlatCatalog {
  const flat = new Map<string, string | PluralMessage>();
  if (typeof tree !== 'object' || tree === null) {
    throw new TypeError(`Catalog node "${prefix}" must be an object`);
  }
  const entries: [string, unknown][] = Object.entries(tree);
  for (const [name, value] of entries) {
    const key = prefix === '' ? name : `${prefix}.${name}`;
    if (typeof value === 'string' || isPluralMessage(value)) {
      flat.set(key, value);
    } else {
      for (const [nestedKey, message] of flattenCatalog(value, key)) {
        flat.set(nestedKey, message);
      }
    }
  }
  return flat;
}

function createTranslator<Tree>(locale: Locale, catalog: FlatCatalog): Translator<Tree> {
  const numberFormat = new Intl.NumberFormat(locale);
  const pluralRules = new Intl.PluralRules(locale);

  function translate(key: string, params: Params = {}): string {
    const message = catalog.get(key);
    if (message === undefined) {
      throw new Error(`Unknown message key "${key}"`);
    }
    if (typeof message === 'string') {
      return interpolate(message, params, numberFormat);
    }
    const count = params['count'];
    if (typeof count !== 'number') {
      throw new TypeError(`Message "${key}" needs a numeric "count"`);
    }
    const text = message.forms[pluralRules.select(count)] ?? message.forms.other;
    return interpolate(text, params, numberFormat);
  }

  return {
    locale,
    t: (key, ...args) => translate(key, args[0]),
    formatNumber: (value, options) => new Intl.NumberFormat(locale, options).format(value),
    formatDate: (value, options) => new Intl.DateTimeFormat(locale, options).format(value),
  };
}

function interpolate(text: string, params: Params, numberFormat: Intl.NumberFormat): string {
  return text.replace(placeholderPattern, (_match, name: string) => {
    const value = params[name];
    if (value === undefined) {
      throw new TypeError(`Missing parameter "${name}"`);
    }
    return typeof value === 'number' ? numberFormat.format(value) : value;
  });
}
