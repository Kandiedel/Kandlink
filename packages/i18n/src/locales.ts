/** Every supported UI language. The first entry is the default and the source of all texts. */
export const locales = ['en', 'de'] as const;

export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = 'en';

/**
 * Allowlist check for untrusted input (cookies, headers, form data). Deliberately without
 * Zod: this package also runs in the browser, where every kilobyte counts. Apps that parse
 * whole forms build Zod schemas from `locales`.
 */
export function isLocale(value: unknown): value is Locale {
  return locales.some((locale) => locale === value);
}
