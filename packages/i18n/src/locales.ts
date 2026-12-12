import { z } from 'zod';

/** Every supported UI language. The first entry is the default and the source of all texts. */
export const locales = ['en', 'de'] as const;

export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = 'en';

export const localeSchema = z.enum(locales);

export function isLocale(value: unknown): value is Locale {
  return localeSchema.safeParse(value).success;
}
