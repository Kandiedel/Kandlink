export { catalogs, getTranslator } from './messages/index.ts';
export { defaultLocale, isLocale, locales, localeSchema } from './locales.ts';
export { negotiateLocale } from './negotiate.ts';
export { plural } from './plural.ts';
export {
  defaultTheme,
  preferenceCookieMaxAge,
  preferenceCookieNames,
  readCookie,
  resolvePreferences,
  serializePreferenceCookie,
  themes,
  themeSchema,
} from './preferences.ts';
export { createI18n } from './translator.ts';

export type { Locale } from './locales.ts';
export type { AppMessageKey, AppTranslator, Messages } from './messages/index.ts';
export type { PluralForms, PluralMessage } from './plural.ts';
export type { PreferenceCookieOptions, Preferences, Theme } from './preferences.ts';
export type { CatalogShape, MessageKey, MessageTree, ParamValue, TranslateArgs } from './types.ts';
export type { Translator } from './translator.ts';
